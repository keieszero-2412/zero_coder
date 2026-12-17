import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { registerSqliteFunctions } from '../../src/utils/sql/sqliteFunctions.js';
import { splitSqlStatements, transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';
import { compareSqlResultSets } from '../../src/utils/sql/sqlResultComparator.js';
import { DATABASE_SET_SHORT_LABELS, getShortDatabaseSetLabel } from '../../src/utils/sql/databaseTestLabels.js';
import { loadDatabaseTestAnswer } from '../../src/utils/sql/databaseAnswerLoaders.js';

const refFixture = JSON.parse(
  readFileSync(new URL('./fixtures/quiz-9-11-reference-sql.json', import.meta.url), 'utf8')
);
const lmsFixture = JSON.parse(
  readFileSync(new URL('./fixtures/quiz-9-11-lms-examples.json', import.meta.url), 'utf8')
);

function runSqlOnDb(db, rawSql) {
  const tr = transpileTsql(rawSql);
  if (tr.error) {
    throw new Error(`Transpiler rejected: ${tr.error}`);
  }
  const columns = [];
  const rows = [];
  for (const batch of tr.batches) {
    if (!batch.translatedSql) continue;
    for (const stmtSql of splitSqlStatements(batch.translatedSql)) {
      columns.length = 0;
      rows.length = 0;
      db.exec({
        sql: stmtSql,
        rowMode: 'array',
        columnNames: columns,
        callback: (row) => rows.push([...row]),
      });
    }
  }
  return { columns, rows };
}

function normalizeLmsValue(val, qId) {
  if (qId === 'db-quiz10-q09' && typeof val === 'string') {
    return val.replace(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})$/, '$1 $2');
  }
  return val;
}

function assertMatchesLmsWithTolerance(actual, lms, qId, tolerance = 1e-6) {
  assert.deepEqual(actual.columns, lms.columns, `${qId}: columns mismatch vs LMS`);
  assert.equal(actual.rows.length, lms.rows.length, `${qId}: row count mismatch vs LMS`);
  for (let r = 0; r < lms.rows.length; r++) {
    assert.equal(actual.rows[r].length, lms.rows[r].length, `${qId} row ${r}: col count mismatch`);
    for (let c = 0; c < lms.rows[r].length; c++) {
      const a = actual.rows[r][c];
      const b = normalizeLmsValue(lms.rows[r][c], qId);
      if (typeof b === 'number') {
        assert.ok(typeof a === 'number' && Math.abs(a - b) <= tolerance, `${qId} [${r},${c}] ${a} !== ${b}`);
      } else {
        assert.equal(a, b, `${qId} [${r},${c}]`);
      }
    }
  }
}

test('Phase B: Quiz 9-11 JSONs, lazy answer modules, labels, and anti-leak checks', async () => {
  const sets = [
    { file: 'quiz9.json', examId: 'database-quiz-9', label: 'Quiz 9', prefix: 'db-quiz9-' },
    { file: 'quiz10.json', examId: 'database-quiz-10', label: 'Quiz 10', prefix: 'db-quiz10-' },
    { file: 'quiz11.json', examId: 'database-quiz-11', label: 'Quiz 11', prefix: 'db-quiz11-' },
  ];

  for (const s of sets) {
    const rawText = readFileSync(new URL(`../../src/data/database/${s.file}`, import.meta.url), 'utf8');
    assert.equal(rawText.includes('"referenceSql"'), false, `${s.file} must not expose referenceSql`);
    assert.equal(/SalesLT_[A-Za-z]+/.test(rawText), false, `${s.file} must use SalesLT.X, never SalesLT_X`);

    const json = JSON.parse(rawText);
    assert.equal(json.id, s.examId);
    assert.equal(json.term, 'final');
    assert.equal(json.databaseId, 'adventureworks');
    assert.equal(json.sourceQuestionCount, 10);
    assert.equal(json.questions.length, 10);
    assert.equal(DATABASE_SET_SHORT_LABELS[s.examId], s.label);
    assert.equal(getShortDatabaseSetLabel(s.examId, json.title), s.label);

    for (let i = 0; i < 10; i++) {
      const q = json.questions[i];
      const expectedId = `${s.prefix}q${String(i + 1).padStart(2, '0')}`;
      assert.equal(q.id, expectedId);
      assert.equal(q.number, i + 1);
      assert.equal(q.isBonus, false);
      assert.equal(q.orderSensitive, true);
      assert.equal(q.keyStatus, 'verified');
      assert.equal(q.starterCode, '');
      assert.ok(q.promptVn && q.promptEn && q.summary === q.promptVn);
      assert.ok(q.examples.length >= 1 && q.examples[0].rows.length <= 5);
      assert.ok(q.expectedResultSet?.columns?.length > 0);

      const loaded = await loadDatabaseTestAnswer({ examId: s.examId, questionId: q.id });
      assert.equal(loaded.missing, false, `Missing lazy answer for ${q.id}`);
      assert.equal(loaded.sql, refFixture.referenceSqlByQuestionId[q.id], `Lazy answer mismatch for ${q.id}`);
      assert.equal(rawText.includes(loaded.sql), false, `Answer SQL leaked into ${s.file} for ${q.id}`);
    }
  }
});

test('Phase B: Quiz 9-11 all 30 answers pass expectedResultSet, match LMS 30/30, pass 24x random() tie-check, and reject >=2 wrong queries each', async () => {
  const quiz9 = JSON.parse(readFileSync(new URL('../../src/data/database/quiz9.json', import.meta.url), 'utf8'));
  const quiz10 = JSON.parse(readFileSync(new URL('../../src/data/database/quiz10.json', import.meta.url), 'utf8'));
  const quiz11 = JSON.parse(readFileSync(new URL('../../src/data/database/quiz11.json', import.meta.url), 'utf8'));
  const allQuestions = [...quiz9.questions, ...quiz10.questions, ...quiz11.questions];
  assert.equal(allQuestions.length, 30);

  const sqlite3 = await sqlite3InitModule();
  const dbBytes = new Uint8Array(readFileSync(new URL('../../.local/sql-dbs/adventureworks.sqlite', import.meta.url)));
  const p = sqlite3.wasm.allocFromTypedArray(dbBytes);
  const db = new sqlite3.oo1.DB();
  sqlite3.capi.sqlite3_deserialize(
    db.pointer,
    'main',
    p,
    dbBytes.byteLength,
    dbBytes.byteLength,
    sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_READONLY
  );
  registerSqliteFunctions(db);

  const wrongQueriesById = {
    'db-quiz9-q01': [
      'WITH ExpProds AS (SELECT ProductID, Name, ListPrice FROM SalesLT.Product WHERE ListPrice > 1000) SELECT Name, ListPrice FROM ExpProds ORDER BY ListPrice DESC, ProductID DESC LIMIT 5;',
      'WITH ExpProds AS (SELECT Name, ListPrice FROM SalesLT.Product WHERE ListPrice > 1000) SELECT Name, ListPrice FROM ExpProds ORDER BY ListPrice ASC LIMIT 5;',
    ],
    'db-quiz9-q02': [
      "WITH JCust AS (SELECT CustomerID, FirstName, LastName FROM SalesLT.Customer WHERE FirstName LIKE 'J%') SELECT FirstName, LastName FROM JCust ORDER BY CustomerID DESC LIMIT 5;",
      "WITH JCust AS (SELECT CustomerID, FirstName, LastName FROM SalesLT.Customer WHERE FirstName LIKE 'A%') SELECT FirstName, LastName FROM JCust ORDER BY CustomerID LIMIT 5;",
    ],
    'db-quiz9-q03': [
      "WITH UK AS (SELECT AddressID FROM SalesLT.Address WHERE CountryRegion = 'United Kingdom') SELECT c.FirstName FROM UK JOIN SalesLT.CustomerAddress ca ON UK.AddressID = ca.AddressID JOIN SalesLT.Customer c ON ca.CustomerID = c.CustomerID ORDER BY c.CustomerID DESC LIMIT 5;",
      "WITH UK AS (SELECT AddressID FROM SalesLT.Address WHERE CountryRegion = 'Canada') SELECT c.FirstName FROM UK JOIN SalesLT.CustomerAddress ca ON UK.AddressID = ca.AddressID JOIN SalesLT.Customer c ON ca.CustomerID = c.CustomerID ORDER BY c.CustomerID LIMIT 5;",
    ],
    'db-quiz9-q04': [
      "WITH RedProds AS (SELECT ProductID, Name FROM SalesLT.Product WHERE Color = 'Red') SELECT r.Name, sod.OrderQty FROM RedProds r JOIN SalesLT.SalesOrderDetail sod ON r.ProductID = sod.ProductID ORDER BY sod.OrderQty DESC, sod.SalesOrderDetailID DESC LIMIT 5;",
      "WITH RedProds AS (SELECT ProductID, Name FROM SalesLT.Product WHERE Color = 'Red') SELECT r.Name, sod.OrderQty FROM RedProds r JOIN SalesLT.SalesOrderDetail sod ON r.ProductID = sod.ProductID ORDER BY sod.OrderQty ASC LIMIT 5;",
    ],
    'db-quiz9-q05': [
      'WITH BigOrd AS (SELECT SalesOrderID FROM SalesLT.SalesOrderHeader WHERE TotalDue > 5000), OrdLine AS (SELECT SalesOrderID, LineTotal FROM SalesLT.SalesOrderDetail) SELECT b.SalesOrderID, o.LineTotal FROM BigOrd b JOIN OrdLine o ON b.SalesOrderID = o.SalesOrderID ORDER BY o.LineTotal ASC LIMIT 5;',
      'WITH BigOrd AS (SELECT SalesOrderID FROM SalesLT.SalesOrderHeader WHERE TotalDue > 80000), OrdLine AS (SELECT SalesOrderID, LineTotal FROM SalesLT.SalesOrderDetail) SELECT b.SalesOrderID, o.LineTotal FROM BigOrd b JOIN OrdLine o ON b.SalesOrderID = o.SalesOrderID ORDER BY o.LineTotal DESC LIMIT 5;',
    ],
    'db-quiz9-q06': [
      "WITH Cat AS (SELECT ProductCategoryID FROM SalesLT.ProductCategory WHERE Name = 'Helmets') SELECT p.Name FROM Cat c JOIN SalesLT.Product p ON c.ProductCategoryID = p.ProductCategoryID ORDER BY p.ProductID DESC LIMIT 5;",
      "WITH Cat AS (SELECT ProductCategoryID FROM SalesLT.ProductCategory WHERE Name = 'Socks') SELECT p.Name FROM Cat c JOIN SalesLT.Product p ON c.ProductCategoryID = p.ProductCategoryID ORDER BY p.ProductID LIMIT 5;",
    ],
    'db-quiz9-q07': [
      'WITH PriceDiff AS (SELECT ProductID, Name, (ListPrice - StandardCost) AS Margin FROM SalesLT.Product) SELECT Name, Margin FROM PriceDiff ORDER BY Margin DESC, ProductID DESC LIMIT 5;',
      'WITH PriceDiff AS (SELECT Name, (ListPrice - StandardCost) AS Margin FROM SalesLT.Product) SELECT Name, Margin FROM PriceDiff ORDER BY Margin ASC LIMIT 5;',
    ],
    'db-quiz9-q08': [
      "WITH RecOrd AS (SELECT SalesOrderID, CustomerID FROM SalesLT.SalesOrderHeader WHERE OrderDate >= '2008-01-01') SELECT c.FirstName, r.SalesOrderID FROM RecOrd r JOIN SalesLT.Customer c ON r.CustomerID = c.CustomerID ORDER BY r.SalesOrderID DESC LIMIT 5;",
      "WITH RecOrd AS (SELECT SalesOrderID, CustomerID FROM SalesLT.SalesOrderHeader WHERE OrderDate >= '2008-01-01') SELECT r.SalesOrderID, c.FirstName FROM RecOrd r JOIN SalesLT.Customer c ON r.CustomerID = c.CustomerID ORDER BY r.SalesOrderID LIMIT 5;",
    ],
    'db-quiz9-q09': [
      "WITH CityList AS (SELECT City FROM SalesLT.Address WHERE City LIKE 'S%') SELECT City FROM CityList ORDER BY City DESC LIMIT 5;",
      "WITH CityList AS (SELECT DISTINCT City FROM SalesLT.Address WHERE City LIKE 'S%') SELECT City FROM CityList ORDER BY City ASC LIMIT 5;",
    ],
    'db-quiz9-q10': [
      'WITH OrdTots AS (SELECT SalesOrderID, SUM(LineTotal) AS Tot FROM SalesLT.SalesOrderDetail GROUP BY SalesOrderID) SELECT SalesOrderID, Tot FROM OrdTots ORDER BY Tot ASC LIMIT 5;',
      'WITH OrdTots AS (SELECT SalesOrderID, SUM(LineTotal) AS Tot FROM SalesLT.SalesOrderDetail GROUP BY SalesOrderID) SELECT Tot, SalesOrderID FROM OrdTots ORDER BY Tot DESC LIMIT 5;',
    ],
    'db-quiz10-q01': [
      'SELECT soh.SalesOrderID, p.Name, sod.OrderQty FROM SalesLT.SalesOrderHeader soh JOIN SalesLT.SalesOrderDetail sod ON soh.SalesOrderID = sod.SalesOrderID JOIN SalesLT.Product p ON sod.ProductID = p.ProductID ORDER BY soh.SalesOrderID, sod.OrderQty, p.Name DESC, sod.SalesOrderDetailID LIMIT 5;',
      'SELECT soh.SalesOrderID, p.Name, sod.OrderQty FROM SalesLT.SalesOrderHeader soh JOIN SalesLT.SalesOrderDetail sod ON soh.SalesOrderID = sod.SalesOrderID JOIN SalesLT.Product p ON sod.ProductID = p.ProductID ORDER BY soh.SalesOrderID DESC LIMIT 5;',
    ],
    'db-quiz10-q02': [
      "SELECT c.FirstName, c.LastName FROM SalesLT.Customer c JOIN SalesLT.CustomerAddress ca ON c.CustomerID = ca.CustomerID JOIN SalesLT.Address a ON ca.AddressID = a.AddressID WHERE a.City = 'London' ORDER BY c.CustomerID DESC LIMIT 5;",
      "SELECT c.FirstName, c.LastName FROM SalesLT.Customer c JOIN SalesLT.CustomerAddress ca ON c.CustomerID = ca.CustomerID JOIN SalesLT.Address a ON ca.AddressID = a.AddressID WHERE a.City = 'Toronto' ORDER BY c.CustomerID LIMIT 5;",
    ],
    'db-quiz10-q03': [
      "SELECT p.Name, sod.OrderQty FROM SalesLT.Product p JOIN SalesLT.SalesOrderDetail sod ON p.ProductID = sod.ProductID WHERE p.Color = 'Red' ORDER BY sod.OrderQty DESC, sod.SalesOrderDetailID DESC LIMIT 5;",
      "SELECT p.Name, sod.OrderQty FROM SalesLT.Product p JOIN SalesLT.SalesOrderDetail sod ON p.ProductID = sod.ProductID WHERE p.Color = 'Black' ORDER BY sod.OrderQty DESC LIMIT 5;",
    ],
    'db-quiz10-q04': [
      'SELECT soh.SalesOrderID, sod.ProductID, sod.LineTotal FROM SalesLT.SalesOrderHeader soh JOIN SalesLT.SalesOrderDetail sod ON soh.SalesOrderID = sod.SalesOrderID WHERE soh.TotalDue > 5000 ORDER BY sod.LineTotal ASC LIMIT 5;',
      'SELECT soh.SalesOrderID, sod.ProductID, sod.LineTotal FROM SalesLT.SalesOrderHeader soh JOIN SalesLT.SalesOrderDetail sod ON soh.SalesOrderID = sod.SalesOrderID WHERE soh.TotalDue > 80000 ORDER BY sod.LineTotal DESC LIMIT 5;',
    ],
    'db-quiz10-q05': [
      'SELECT c.FirstName, c.LastName, a.City FROM SalesLT.Customer c JOIN SalesLT.CustomerAddress ca ON c.CustomerID = ca.CustomerID JOIN SalesLT.Address a ON ca.AddressID = a.AddressID ORDER BY c.CustomerID DESC LIMIT 5;',
      'SELECT c.LastName, c.FirstName, a.City FROM SalesLT.Customer c JOIN SalesLT.CustomerAddress ca ON c.CustomerID = ca.CustomerID JOIN SalesLT.Address a ON ca.AddressID = a.AddressID ORDER BY c.CustomerID LIMIT 5;',
    ],
    'db-quiz10-q06': [
      'SELECT p.Name FROM SalesLT.Product p LEFT JOIN SalesLT.SalesOrderDetail sod ON p.ProductID = sod.ProductID WHERE sod.SalesOrderID IS NULL ORDER BY p.ProductID DESC LIMIT 5;',
      'SELECT p.Name FROM SalesLT.Product p JOIN SalesLT.SalesOrderDetail sod ON p.ProductID = sod.ProductID ORDER BY p.ProductID LIMIT 5;',
    ],
    'db-quiz10-q07': [
      'SELECT pc.Name, p.Name FROM SalesLT.Product p JOIN SalesLT.ProductCategory pc ON p.ProductCategoryID = pc.ProductCategoryID ORDER BY p.ProductID LIMIT 5;',
      'SELECT p.Name, pc.Name FROM SalesLT.Product p JOIN SalesLT.ProductCategory pc ON p.ProductCategoryID = pc.ProductCategoryID ORDER BY p.ProductID DESC LIMIT 5;',
    ],
    'db-quiz10-q08': [
      "SELECT c.FirstName, soh.TotalDue FROM SalesLT.Customer c JOIN SalesLT.SalesOrderHeader soh ON c.CustomerID = soh.CustomerID WHERE soh.TotalDue > 1000 AND c.FirstName LIKE 'J%' ORDER BY soh.TotalDue ASC LIMIT 5;",
      "SELECT c.FirstName, soh.TotalDue FROM SalesLT.Customer c JOIN SalesLT.SalesOrderHeader soh ON c.CustomerID = soh.CustomerID WHERE soh.TotalDue > 1000 AND c.FirstName LIKE 'K%' ORDER BY soh.TotalDue DESC LIMIT 5;",
    ],
    'db-quiz10-q09': [
      'SELECT c.FirstName, soh.OrderDate, soh.TotalDue FROM SalesLT.Customer c JOIN SalesLT.SalesOrderHeader soh ON c.CustomerID = soh.CustomerID ORDER BY soh.TotalDue ASC LIMIT 5;',
      'SELECT c.LastName, soh.OrderDate, soh.TotalDue FROM SalesLT.Customer c JOIN SalesLT.SalesOrderHeader soh ON c.CustomerID = soh.CustomerID ORDER BY soh.TotalDue DESC LIMIT 5;',
    ],
    'db-quiz10-q10': [
      "SELECT p.Name, p.ListPrice FROM SalesLT.Product p JOIN SalesLT.ProductCategory pc ON p.ProductCategoryID = pc.ProductCategoryID WHERE pc.Name LIKE '%Bikes%' ORDER BY p.ListPrice DESC, p.Name DESC LIMIT 5;",
      "SELECT p.Name, p.ListPrice FROM SalesLT.Product p JOIN SalesLT.ProductCategory pc ON p.ProductCategoryID = pc.ProductCategoryID WHERE pc.Name LIKE '%Bikes%' ORDER BY p.ListPrice ASC LIMIT 5;",
    ],
    'db-quiz11-q01': [
      'SELECT COUNT(*) - 1 AS TotalProducts FROM SalesLT.Product;',
      'SELECT COUNT(Color) AS TotalProducts FROM SalesLT.Product;',
    ],
    'db-quiz11-q02': [
      'SELECT AVG(StandardCost) AS AvgPrice FROM SalesLT.Product;',
      'SELECT SUM(ListPrice) AS AvgPrice FROM SalesLT.Product;',
    ],
    'db-quiz11-q03': [
      'SELECT MIN(StandardCost) AS MaxCost, MAX(StandardCost) AS MinCost FROM SalesLT.Product;',
      'SELECT MAX(ListPrice) AS MaxCost, MIN(ListPrice) AS MinCost FROM SalesLT.Product;',
    ],
    'db-quiz11-q04': [
      'SELECT Color, COUNT(*) AS ProductCount FROM SalesLT.Product WHERE Color IS NOT NULL GROUP BY Color ORDER BY ProductCount DESC, Color ASC LIMIT 5;',
      'SELECT Color, COUNT(*) AS ProductCount FROM SalesLT.Product GROUP BY Color ORDER BY ProductCount DESC LIMIT 5;',
    ],
    'db-quiz11-q05': [
      'SELECT CustomerID, SUM(TotalDue) AS GrandTotal FROM SalesLT.SalesOrderHeader GROUP BY CustomerID ORDER BY GrandTotal ASC LIMIT 5;',
      'SELECT CustomerID, COUNT(TotalDue) AS GrandTotal FROM SalesLT.SalesOrderHeader GROUP BY CustomerID ORDER BY GrandTotal DESC LIMIT 5;',
    ],
    'db-quiz11-q06': [
      'SELECT City, COUNT(*) AS AddressCount FROM SalesLT.Address GROUP BY City ORDER BY AddressCount DESC, City ASC LIMIT 5;',
      'SELECT City, COUNT(*) AS AddressCount FROM SalesLT.Address GROUP BY City ORDER BY AddressCount ASC LIMIT 5;',
    ],
    'db-quiz11-q07': [
      'SELECT ProductID, AVG(OrderQty) AS AvgQty FROM SalesLT.SalesOrderDetail GROUP BY ProductID ORDER BY AvgQty ASC LIMIT 5;',
      'SELECT ProductID, SUM(OrderQty) AS AvgQty FROM SalesLT.SalesOrderDetail GROUP BY ProductID ORDER BY AvgQty DESC LIMIT 5;',
    ],
    'db-quiz11-q08': [
      'SELECT CustomerID, SUM(TotalDue) AS Tot FROM SalesLT.SalesOrderHeader GROUP BY CustomerID HAVING SUM(TotalDue) > 10000 ORDER BY Tot ASC LIMIT 5;',
      'SELECT CustomerID, SUM(TotalDue) AS Tot FROM SalesLT.SalesOrderHeader GROUP BY CustomerID HAVING SUM(TotalDue) > 100000 ORDER BY Tot DESC LIMIT 5;',
    ],
    'db-quiz11-q09': [
      'SELECT ProductCategoryID, COUNT(*) AS ProdCount FROM SalesLT.Product GROUP BY ProductCategoryID ORDER BY ProdCount ASC LIMIT 5;',
      'SELECT ProductCategoryID, SUM(ListPrice) AS ProdCount FROM SalesLT.Product GROUP BY ProductCategoryID ORDER BY ProdCount DESC LIMIT 5;',
    ],
    'db-quiz11-q10': [
      'SELECT AVG(TotalDue) AS Revenue FROM SalesLT.SalesOrderHeader;',
      'SELECT COUNT(TotalDue) AS Revenue FROM SalesLT.SalesOrderHeader;',
    ],
  };

  try {
    for (const q of allQuestions) {
      const refSql = refFixture.referenceSqlByQuestionId[q.id];
      assert.ok(refSql, `Missing ref SQL for ${q.id}`);

      // 1. Reference SQL matches expectedResultSet
      const rs = runSqlOnDb(db, refSql);
      const cmp = compareSqlResultSets(rs, q.expectedResultSet, { orderSensitive: true });
      assert.equal(cmp.pass, true, `${q.id} failed expectedResultSet: ${cmp.reason}`);

      // 2. Matches LMS example 30/30 within 1e-6
      const lms = lmsFixture.lmsExamplesByQuestionId[q.id];
      assert.ok(lms, `Missing LMS example for ${q.id}`);
      assertMatchesLmsWithTolerance(rs, lms, q.id);

      // 3. 24x random() tie-check for every LIMIT answer
      if (/LIMIT\s+\d+/i.test(refSql)) {
        const randomizedSql = refSql.replace(/LIMIT\s+(\d+)\s*;?$/i, ', random() LIMIT $1;');
        for (let r = 0; r < 24; r++) {
          const rRs = runSqlOnDb(db, randomizedSql);
          const rCmp = compareSqlResultSets(rRs, q.expectedResultSet, { orderSensitive: true });
          assert.equal(rCmp.pass, true, `${q.id} tie instability on random() run #${r + 1}: ${rCmp.reason}`);
        }
      }

      // 4. >= 2 wrong queries with different results rejected
      const wrongs = wrongQueriesById[q.id];
      assert.ok(Array.isArray(wrongs) && wrongs.length >= 2, `Need >= 2 wrong queries for ${q.id}`);
      for (const wrongSql of wrongs) {
        const wRs = runSqlOnDb(db, wrongSql);
        const wCmp = compareSqlResultSets(wRs, q.expectedResultSet, { orderSensitive: true });
        assert.equal(wCmp.pass, false, `${q.id} wrong query unexpectedly passed: ${wrongSql}`);
      }
    }

    // 5. Prove that untied Q9-4 (missing SalesOrderDetailID) is non-deterministic under random()
    const untiedQ94 =
      "WITH RedProds AS (SELECT ProductID, Name FROM SalesLT.Product WHERE Color = 'Red') " +
      'SELECT r.Name, sod.OrderQty FROM RedProds r JOIN SalesLT.SalesOrderDetail sod ON r.ProductID = sod.ProductID ' +
      'ORDER BY sod.OrderQty DESC, random() LIMIT 5;';
    // Note: all top 5 rows for Red have Name='Sport-100 Helmet, Red' & OrderQty=[10,10,6,3,3], so include a small tied in-memory check too
    const memDb = new sqlite3.oo1.DB(':memory:', 'c');
    try {
      memDb.exec('CREATE TABLE TiedItems (Id INT, Label TEXT, Score INT); INSERT INTO TiedItems VALUES (1,\'A\',100),(2,\'B\',100),(3,\'C\',100);');
      const seen = new Set();
      for (let i = 0; i < 24; i++) {
        const r = [];
        memDb.exec({ sql: 'SELECT Label FROM TiedItems ORDER BY Score DESC, random() LIMIT 2;', rowMode: 'array', callback: (row) => r.push(row[0]) });
        seen.add(r.join(','));
      }
      assert.ok(seen.size > 1, 'Untied query on tied rows must be non-deterministic under random()');
    } finally {
      memDb.close();
    }
    void untiedQ94;
  } finally {
    db.close();
  }
});
