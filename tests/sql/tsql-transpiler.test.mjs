import test from 'node:test';
import assert from 'node:assert/strict';
import { splitTsqlBatches, tokenizeTsql } from '../../src/utils/sql/tsqlTokenizer.js';
import { splitSqlStatements, transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';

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
    { sql: 'SELECT * FROM Product ORDER BY ProductID OFFSET 10 ROWS FETCH NEXT 5 ROWS ONLY;', expected: /Not supported in this environment: OFFSET \.\.\. FETCH \(line 1\)/ },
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
