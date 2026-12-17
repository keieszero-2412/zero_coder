import test from 'node:test';
import assert from 'node:assert/strict';
import { splitTsqlBatches, tokenizeTsql } from '../../src/utils/sql/tsqlTokenizer.js';
import { splitSqlStatements, transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';
import { resolveSqlDatabaseAlias } from '../../src/utils/sql/sqlDatabaseAliases.js';

test('tokenizer preserves keywords inside strings, comments, and bracketed identifiers', () => {
  const sql = [
    "-- SELECT TOP 5 FROM fake GO",
    "/* multi-line",
    "   GO inside block comment EXEC proc */",
    "SELECT TOP 3 [Product Name], N'SELECT GO ''quoted'' [x]' AS Label",
    "FROM [SalesLT].[Order Details]]];",
    "GO",
    "SELECT 1 AS NextBatch;",
  ].join('\n');

  const tokens = tokenizeTsql(sql);
  const batches = splitTsqlBatches(tokens);
  assert.equal(batches.length, 2, 'Only standalone GO line should split batches');

  const res = transpileTsql(sql, {
    manifestEntry: { tables: [{ schema: 'SalesLT', name: 'Order Details]' }] },
  });
  assert.equal(res.error, null);
  assert.equal(res.batches.length, 2);
  const b1 = res.batches[0].translatedSql;
  assert.match(b1, /-- SELECT TOP 5 FROM fake GO/);
  assert.match(b1, /"Product Name"/);
  assert.match(b1, /'SELECT GO ''quoted'' \[x\]'/);
  assert.match(b1, /"Order Details\]"/);
  assert.match(b1, /LIMIT 3\s*;?$/);
  assert.equal(res.batches[1].translatedSql, 'SELECT 1 AS NextBatch;');
});

test('transpiler handles USE, schema stripping, TOP (n) in subqueries, and T-SQL scalar functions', () => {
  const sql = [
    'USE adventureworks;',
    'GO',
    'SELECT TOP (5) p.ProductID, ISNULL(p.Color, N\'None\') AS ColorName,',
    '  LEN(p.Name) AS NameLen, CHARINDEX(\'-\', p.ProductNumber) AS DashPos,',
    '  SUBSTRING(p.ProductNumber, 1, 2) AS Prefix,',
    '  CONCAT(p.Name, \':\', CAST(p.ProductID AS VARCHAR(10))) AS Tag,',
    '  DATEPART(year, p.SellStartDate) AS StartYear,',
    '  DATEDIFF(day, p.SellStartDate, GETDATE()) AS DaysOnSale,',
    '  CONVERT(varchar(10), DATEADD(day, 7, p.SellStartDate), 23) AS Plus7',
    'FROM SalesLT.Product p',
    'WHERE p.ProductID IN (SELECT TOP 20 ProductID FROM dbo.Product ORDER BY ListPrice DESC)',
    'ORDER BY p.ProductID ASC;',
  ].join('\n');

  const res = transpileTsql(sql);
  assert.equal(res.error, null);
  assert.equal(res.batches.length, 2);
  assert.equal(res.batches[0].useDatabase, 'adventureworks');
  assert.equal(res.batches[0].translatedSql, '');

  const q = res.batches[1].translatedSql;
  assert.match(q, /IFNULL\(p\.Color, 'None'\)/);
  assert.match(q, /LENGTH\(p\.Name\)/);
  assert.match(q, /INSTR\(p\.ProductNumber, '-'\)/);
  assert.match(q, /SUBSTR\(p\.ProductNumber, 1, 2\)/);
  assert.match(q, /zc_concat\(p\.Name, ':', CAST\(p\.ProductID AS TEXT\)\)/);
  assert.match(q, /zc_datepart\('year', p\.SellStartDate\)/);
  assert.match(q, /zc_datediff\('day', p\.SellStartDate, DATETIME\('now', 'localtime'\)\)/);
  assert.match(q, /zc_convert\('varchar', zc_dateadd\('day', 7, p\.SellStartDate\), 23\)/);
  assert.doesNotMatch(q, /\bSalesLT\./);
  assert.doesNotMatch(q, /\bdbo\./);
  assert.match(q, /ORDER BY ListPrice DESC\s+LIMIT 20\)/);
  assert.match(q, /ORDER BY p\.ProductID ASC\s+LIMIT 5\s*;$/);
});

test('transpiler emits clear line-numbered diagnostics for unsupported T-SQL constructs', () => {
  const unsupportedCases = [
    { sql: 'SELECT 1;\nEXEC dbo.uspGetBillOfMaterials;', expected: /Not supported in this environment: EXEC \(line 2\)/ },
    { sql: 'CREATE PROCEDURE p1 AS SELECT 1;', expected: /Not supported in this environment: CREATE PROCEDURE \(line 1\)/ },
    { sql: 'CREATE TRIGGER tr1 ON Product AFTER INSERT AS SELECT 1;', expected: /Not supported in this environment: CREATE TRIGGER \(line 1\)/ },
    { sql: 'CREATE FUNCTION fn1() RETURNS INT AS BEGIN RETURN 1 END;', expected: /Not supported in this environment: CREATE FUNCTION \(line 1\)/ },
    { sql: 'SELECT * FROM Sales PIVOT (SUM(Amt) FOR Yr IN ([2020])) p;', expected: /Not supported in this environment: PIVOT \(line 1\)/ },
    { sql: 'SELECT * FROM A CROSS APPLY fn(A.id);', expected: /Not supported in this environment: CROSS APPLY \(line 1\)/ },
    { sql: 'SELECT FORMAT(OrderDate, \'yyyy-MM\') FROM Sales;', expected: /Not supported in this environment: FORMAT\(\) \(line 1\)/ },
    { sql: 'SELECT STRING_AGG(Name, \',\') FROM Product;', expected: /Not supported in this environment: STRING_AGG\(\) \(line 1\)/ },
    { sql: 'SELECT TOP 5 WITH TIES ProductID FROM Product ORDER BY ListPrice;', expected: /Not supported in this environment: TOP \.\.\. WITH TIES \(line 1\)/ },
  ];

  for (const c of unsupportedCases) {
    const res = transpileTsql(c.sql);
    assert.ok(res.error, `Expected error for: ${c.sql}`);
    assert.match(res.error, c.expected);
  }
});

test('splitSqlStatements ignores semicolons inside quotes and comments', () => {
  const stmts = splitSqlStatements("SELECT 'a;b' AS x; -- c;d\nSELECT \"col;2\" FROM t;");
  assert.equal(stmts.length, 2);
  assert.equal(stmts[0], "SELECT 'a;b' AS x");
  assert.match(stmts[1], /SELECT "col;2" FROM t/);
});

test('P1: resolveSqlDatabaseAlias handles case-insensitivity, brackets, and unknown DB errors', () => {
  assert.equal(resolveSqlDatabaseAlias('AdventureWorks').dbId, 'adventureworks');
  assert.equal(resolveSqlDatabaseAlias('[AdventureWorksLT2019]').dbId, 'adventureworks');
  assert.equal(resolveSqlDatabaseAlias('  "AdventureWorksDW2019"  ').dbId, 'adventureworksdw2019');
  assert.equal(resolveSqlDatabaseAlias('adventureworksdw2020').dbId, 'adventureworksdw2020');

  const bad = resolveSqlDatabaseAlias('UnknownDB');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Unknown database "UnknownDB"/);
  assert.match(bad.error, /adventureworks/);
  assert.match(bad.error, /adventureworksdw2019/);
});

test('P1: GO inside strings/identifiers/comments never splits, GO <n> validates bounds, and USE [db] strips cleanly', () => {
  const safeSql = [
    "SELECT 'line1\nGO\nline3' AS s, [GO] AS g1, \"GO\" AS g2;",
    '-- GO',
    '/* block',
    'GO',
    '*/',
    'GO 3',
  ].join('\n');
  const res = transpileTsql(safeSql);
  assert.equal(res.error, null);
  assert.equal(res.batches.length, 1);
  assert.equal(res.batches[0].repeatCount, 3);

  const zeroGo = transpileTsql('SELECT 1;\nGO 0');
  assert.match(zeroGo.error, /GO repeat count must be an integer between 1 and 50/);

  const overGo = transpileTsql('SELECT 1;\nGO 51');
  assert.match(overGo.error, /GO repeat count must be an integer between 1 and 50/);

  const useBracketed = transpileTsql('USE [AdventureWorksDW2019]\nGO\nSELECT TOP 2 ProductKey FROM dbo.DimProduct;');
  assert.equal(useBracketed.error, null);
  assert.equal(useBracketed.batches.length, 2);
  assert.equal(useBracketed.batches[0].useDatabase, 'AdventureWorksDW2019');
  assert.equal(useBracketed.batches[0].sqlAfterUse, '');
  assert.match(useBracketed.batches[1].translatedSql, /LIMIT 2/);
});

test('C.1 Error 1: transpiler rewrites binary + to zc_plus while preserving unary +/- and *,/,% precedence', () => {
  const res = transpileTsql(
    "SELECT 'a' + 'b', N'Xin ' + N'chào', [FirstName] + ' ' + [LastName], CAST(123 AS VARCHAR(10)) + ' items', 1 + 2 * 3, +5, 1 + -2 FROM SalesLT.Customer;"
  );
  assert.equal(res.error, null);
  const q = res.batches[0].translatedSql;
  assert.match(q, /zc_plus\('a', 'b'\)/);
  assert.match(q, /zc_plus\('Xin ', 'chào'\)/);
  assert.match(q, /zc_plus\(zc_plus\("FirstName", ' '\), "LastName"\)/);
  assert.match(q, /zc_plus\(CAST\(123 AS TEXT\), ' items'\)/);
  assert.match(q, /zc_plus\(1, 2 \* 3\)/);
  assert.match(q, /\+5/);
  assert.match(q, /zc_plus\(1, -2\)/);
});

test('C.1 Error 4: transpiler supports OFFSET ... FETCH and OFFSET without FETCH', () => {
  const res1 = transpileTsql('SELECT ProductID FROM SalesLT.Product ORDER BY ProductID OFFSET 10 ROWS FETCH NEXT 5 ROWS ONLY;', { strictUnsupported: true });
  assert.equal(res1.error, null);
  assert.equal(res1.batches[0].translatedSql, 'SELECT ProductID FROM Product ORDER BY ProductID LIMIT 5 OFFSET 10;');

  const res2 = transpileTsql('SELECT ProductID FROM SalesLT.Product ORDER BY ProductID OFFSET 0 ROW FETCH FIRST 3 ROWS ONLY;', { strictUnsupported: true });
  assert.equal(res2.error, null);
  assert.equal(res2.batches[0].translatedSql, 'SELECT ProductID FROM Product ORDER BY ProductID LIMIT 3 OFFSET 0;');

  const res3 = transpileTsql('SELECT ProductID FROM SalesLT.Product ORDER BY ProductID OFFSET 10 ROWS;', { strictUnsupported: true });
  assert.equal(res3.error, null);
  assert.equal(res3.batches[0].translatedSql, 'SELECT ProductID FROM Product ORDER BY ProductID LIMIT -1 OFFSET 10;');
});

test('CURRENT_TIMESTAMP rewrites to DATETIME(now, localtime) only in expression positions and parenthesizes DEFAULT', () => {
  const res = transpileTsql(
    [
      'SELECT GETDATE() AS g,',
      '       CURRENT_TIMESTAMP AS c,',
      '       current_timestamp,',
      "       'CURRENT_TIMESTAMP' AS lit,",
      '       [CURRENT_TIMESTAMP] AS col1,',
      '       "CURRENT_TIMESTAMP" AS col2,',
      '       t.CURRENT_TIMESTAMP AS col3,',
      '       1 AS CURRENT_TIMESTAMP',
      '-- CURRENT_TIMESTAMP in line comment',
      '/* CURRENT_TIMESTAMP in block comment */',
      'FROM tbl AS t;',
    ].join('\n'),
    { strictUnsupported: true }
  );
  assert.equal(res.error, null);
  const out = res.batches[0].translatedSql;
  assert.match(out, /DATETIME\('now', 'localtime'\) AS g,/);
  assert.match(out, /DATETIME\('now', 'localtime'\) AS c,/);
  assert.match(out, /,\s*DATETIME\('now', 'localtime'\),/);
  assert.match(out, /'CURRENT_TIMESTAMP' AS lit/);
  assert.match(out, /"CURRENT_TIMESTAMP" AS col1/);
  assert.match(out, /"CURRENT_TIMESTAMP" AS col2/);
  assert.match(out, /t\.CURRENT_TIMESTAMP AS col3/);
  assert.match(out, /1 AS CURRENT_TIMESTAMP/);
  assert.match(out, /-- CURRENT_TIMESTAMP in line comment/);
  assert.match(out, /\/\* CURRENT_TIMESTAMP in block comment \*\//);

  const ddl = transpileTsql('CREATE TABLE audit_log (id INT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);', {
    strictUnsupported: true,
  });
  assert.equal(ddl.error, null);
  assert.equal(
    ddl.batches[0].translatedSql,
    "CREATE TABLE audit_log (id INT, created_at TEXT DEFAULT (DATETIME('now', 'localtime')));"
  );
});

test('GD-SQL: DATEADD and CONVERT mark string literals with literal flag', () => {
  const res = transpileTsql([
    "SELECT DATEADD(MONTH, 6, '2017-08-31') AS LitAdd,",
    "       DATEADD(YEAR, 1, CAST('2018-03-10' AS date)) AS CastAdd,",
    "       CONVERT(NVARCHAR(30), '2008-06-01 00:00:00', 102) AS Lit102,",
    '       CONVERT(NVARCHAR(30), soh.OrderDate, 102) AS Col102',
    'FROM SalesLT.SalesOrderHeader soh;',
  ].join('\n'));
  assert.equal(res.error, null);
  const out = res.batches[0].translatedSql;
  assert.match(out, /zc_dateadd\('month', 6, '2017-08-31', 1\)/);
  assert.match(out, /zc_dateadd\('year', 1, CAST\('2018-03-10' AS TEXT\)\)/);
  assert.match(out, /zc_convert\('nvarchar', '2008-06-01 00:00:00', 102, 1\)/);
  assert.match(out, /zc_convert\('nvarchar', soh\.OrderDate, 102\)/);
});
