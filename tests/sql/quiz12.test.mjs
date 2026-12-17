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
  readFileSync(new URL('./fixtures/quiz-12-reference-sql.json', import.meta.url), 'utf8')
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

function addRandomTiePerturbation(sql) {
  let out = sql.replace(
    /ROW_NUMBER\(\)\s+OVER\s*\(([^)]*ORDER BY[^)]*)\)/gi,
    (_m, inside) => `ROW_NUMBER() OVER (${inside}, random())`
  );
  out = out.replace(/LIMIT\s+(\d+)\s*;?$/i, ', random() LIMIT $1;');
  return out;
}

test('Phase C: Quiz 12 JSON, D7 reconstructedNote, 5 Bonus flags, lazy answers, labels, and anti-leak', async () => {
  const rawText = readFileSync(new URL('../../src/data/database/quiz12.json', import.meta.url), 'utf8');
  assert.equal(rawText.includes('"referenceSql"'), false, 'quiz12.json must not expose referenceSql');
  assert.equal(/SalesLT_[A-Za-z]+/.test(rawText), false, 'quiz12.json must use SalesLT.X, never SalesLT_X');

  const json = JSON.parse(rawText);
  assert.equal(json.id, 'database-quiz-12');
  assert.equal(json.title, 'Quiz 12 — Window Functions (soạn lại từ Lecture 12)');
  assert.equal(json.term, 'final');
  assert.equal(json.databaseId, 'adventureworks');
  assert.equal(json.sourceFile, 'reconstructed-lecture-12');
  assert.equal(json.sourceQuestionCount, 15);
  assert.equal(json.reconstructedNote, 'Đề soạn lại từ Lecture 12, chỉ Câu 1 là câu gốc');
  assert.equal(json.questions.length, 15);
  assert.equal(DATABASE_SET_SHORT_LABELS['database-quiz-12'], 'Quiz 12');
  assert.equal(getShortDatabaseSetLabel('database-quiz-12', json.title), 'Quiz 12');

  for (let i = 0; i < 15; i++) {
    const q = json.questions[i];
    const expectedId = `db-quiz12-q${String(i + 1).padStart(2, '0')}`;
    assert.equal(q.id, expectedId);
    assert.equal(q.number, i + 1);
    assert.equal(q.isBonus, i >= 10, `${expectedId} isBonus mismatch`);
    assert.equal(q.orderSensitive, true);
    assert.equal(q.keyStatus, 'verified');
    assert.equal(q.starterCode, '');
    assert.ok(q.examples.length >= 1 && q.examples[0].rows.length <= 5);
    assert.ok(q.expectedResultSet?.columns?.length > 0);

    const loaded = await loadDatabaseTestAnswer({ examId: 'database-quiz-12', questionId: q.id });
    assert.equal(loaded.missing, false);
    assert.equal(loaded.sql, refFixture.referenceSqlByQuestionId[q.id]);
    assert.equal(rawText.includes(loaded.sql), false, `Answer leaked for ${q.id}`);
  }
});

test('Phase C: Quiz 12 all 15 SQLs pass, meaning assertions hold, 24x random() tie-check passes, and >=2 wrong queries fail', async () => {
  const quiz12 = JSON.parse(readFileSync(new URL('../../src/data/database/quiz12.json', import.meta.url), 'utf8'));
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
    // GĐ6 §2: Q1 has >=2 wrong queries producing DIFFERENT result sets rejected by compareSqlResultSets;
    // missing ProductID is tested separately on an in-memory tied ListPrice table below.
    'db-quiz12-q01': [
      'SELECT Name, ListPrice, ROW_NUMBER() OVER (ORDER BY ListPrice DESC, ProductID ASC) AS RowNum FROM SalesLT.Product ORDER BY RowNum DESC LIMIT 5;',
      'SELECT Name, ListPrice, ROW_NUMBER() OVER (ORDER BY ListPrice ASC, ProductID ASC) AS RowNum FROM SalesLT.Product ORDER BY RowNum LIMIT 5;',
    ],
    'db-quiz12-q02': [
      'SELECT Name, StandardCost, DENSE_RANK() OVER (ORDER BY StandardCost DESC) AS CostRank FROM SalesLT.Product WHERE ProductCategoryID = 5 ORDER BY CostRank, ProductID LIMIT 5;',
      'SELECT Name, StandardCost, RANK() OVER (ORDER BY StandardCost ASC) AS CostRank FROM SalesLT.Product WHERE ProductCategoryID = 5 ORDER BY CostRank, ProductID LIMIT 5;',
    ],
    'db-quiz12-q03': [
      'SELECT Name, ListPrice, RANK() OVER (ORDER BY ListPrice DESC) AS PriceRank FROM SalesLT.Product WHERE ProductCategoryID = 5 ORDER BY PriceRank, ProductID LIMIT 5;',
      'SELECT Name, ListPrice, DENSE_RANK() OVER (ORDER BY ListPrice ASC) AS PriceRank FROM SalesLT.Product WHERE ProductCategoryID = 5 ORDER BY PriceRank, ProductID LIMIT 5;',
    ],
    'db-quiz12-q04': [
      'WITH Ranked AS (SELECT ProductCategoryID, Name, ListPrice, ROW_NUMBER() OVER (PARTITION BY ProductCategoryID ORDER BY ListPrice ASC, ProductID) AS rn FROM SalesLT.Product) SELECT ProductCategoryID, Name, ListPrice FROM Ranked WHERE rn = 1 ORDER BY ProductCategoryID LIMIT 5;',
      'WITH Ranked AS (SELECT ProductCategoryID, Name, ListPrice, ROW_NUMBER() OVER (PARTITION BY ProductCategoryID ORDER BY ListPrice DESC, ProductID DESC) AS rn FROM SalesLT.Product) SELECT ProductCategoryID, Name, ListPrice FROM Ranked WHERE rn = 1 ORDER BY ProductCategoryID LIMIT 5;',
    ],
    'db-quiz12-q05': [
      'SELECT Name, ProductCategoryID, COUNT(*) OVER () AS CatCount FROM SalesLT.Product ORDER BY ProductID LIMIT 5;',
      'SELECT Name, ProductCategoryID, COUNT(*) OVER (PARTITION BY ProductCategoryID) AS CatCount FROM SalesLT.Product ORDER BY ProductID DESC LIMIT 5;',
    ],
    'db-quiz12-q06': [
      'SELECT Name, ListPrice, ROUND(AVG(ListPrice) OVER (), 2) AS AvgCatPrice FROM SalesLT.Product ORDER BY ProductID LIMIT 5;',
      'SELECT Name, ListPrice, ROUND(AVG(ListPrice) OVER (PARTITION BY ProductCategoryID), 2) AS AvgCatPrice FROM SalesLT.Product ORDER BY ProductID DESC LIMIT 5;',
    ],
    'db-quiz12-q07': [
      'SELECT SalesOrderID, TotalDue, SUM(TotalDue) OVER () AS RunningTotal FROM SalesLT.SalesOrderHeader ORDER BY SalesOrderID LIMIT 5;',
      'SELECT SalesOrderID, TotalDue, SUM(TotalDue) OVER (ORDER BY SalesOrderID DESC) AS RunningTotal FROM SalesLT.SalesOrderHeader ORDER BY SalesOrderID LIMIT 5;',
    ],
    'db-quiz12-q08': [
      'SELECT SalesOrderID, TotalDue, LEAD(TotalDue) OVER (ORDER BY SalesOrderID) AS PrevTotal FROM SalesLT.SalesOrderHeader ORDER BY SalesOrderID LIMIT 5;',
      'SELECT SalesOrderID, TotalDue, LAG(TotalDue, 1, 0) OVER (ORDER BY SalesOrderID) AS PrevTotal FROM SalesLT.SalesOrderHeader ORDER BY SalesOrderID LIMIT 5;',
    ],
    'db-quiz12-q09': [
      'SELECT SalesOrderID, TotalDue, LEAD(TotalDue) OVER (ORDER BY SalesOrderID) AS NextTotal, TotalDue - LEAD(TotalDue) OVER (ORDER BY SalesOrderID) AS Diff FROM SalesLT.SalesOrderHeader ORDER BY SalesOrderID DESC LIMIT 5;',
      'SELECT SalesOrderID, TotalDue, LAG(TotalDue, 1, 0) OVER (ORDER BY SalesOrderID) AS NextTotal, TotalDue - LAG(TotalDue, 1, 0) OVER (ORDER BY SalesOrderID) AS Diff FROM SalesLT.SalesOrderHeader ORDER BY SalesOrderID DESC LIMIT 5;',
    ],
    'db-quiz12-q10': [
      'SELECT CustomerID, SUM(TotalDue) AS Total, RANK() OVER (ORDER BY SUM(TotalDue) ASC) AS SalesRank FROM SalesLT.SalesOrderHeader GROUP BY CustomerID ORDER BY SalesRank LIMIT 5;',
      'SELECT CustomerID, AVG(TotalDue) AS Total, RANK() OVER (ORDER BY AVG(TotalDue) DESC) AS SalesRank FROM SalesLT.SalesOrderHeader GROUP BY CustomerID ORDER BY SalesRank DESC LIMIT 5;',
    ],
    'db-quiz12-q11': [
      'WITH Ranked AS (SELECT pc.Name AS CategoryName, p.Name AS ProductName, p.ListPrice, p.ProductID, ROW_NUMBER() OVER (PARTITION BY pc.ProductCategoryID ORDER BY p.ListPrice DESC, p.ProductID) AS PriceRank FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID) SELECT CategoryName, ProductName, ListPrice, PriceRank FROM Ranked WHERE PriceRank <= 2 ORDER BY CategoryName, PriceRank, ProductID LIMIT 5;',
      'WITH Ranked AS (SELECT pc.Name AS CategoryName, p.Name AS ProductName, p.ListPrice, p.ProductID, DENSE_RANK() OVER (PARTITION BY pc.ProductCategoryID ORDER BY p.ListPrice DESC) AS PriceRank FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID) SELECT CategoryName, ProductName, ListPrice, PriceRank FROM Ranked WHERE PriceRank <= 2 ORDER BY CategoryName DESC, PriceRank, ProductID LIMIT 5;',
    ],
    'db-quiz12-q12': [
      'SELECT c.FirstName, soh.SalesOrderID, soh.TotalDue, ROUND(100.0 * soh.TotalDue / SUM(soh.TotalDue) OVER (), 2) AS PctOfRevenue FROM SalesLT.SalesOrderHeader AS soh JOIN SalesLT.Customer AS c ON soh.CustomerID = c.CustomerID ORDER BY PctOfRevenue ASC LIMIT 5;',
      'SELECT c.FirstName, soh.SalesOrderID, soh.TotalDue, ROUND(soh.TotalDue / SUM(soh.TotalDue) OVER (), 2) AS PctOfRevenue FROM SalesLT.SalesOrderHeader AS soh JOIN SalesLT.Customer AS c ON soh.CustomerID = c.CustomerID ORDER BY PctOfRevenue DESC LIMIT 5;',
    ],
    'db-quiz12-q13': [
      'WITH Lines AS (SELECT sod.SalesOrderID, p.Name AS ProductName, sod.LineTotal, ROW_NUMBER() OVER (PARTITION BY sod.SalesOrderID ORDER BY sod.LineTotal ASC, sod.SalesOrderDetailID) AS LineRank FROM SalesLT.SalesOrderDetail AS sod JOIN SalesLT.Product AS p ON sod.ProductID = p.ProductID) SELECT SalesOrderID, ProductName, LineTotal FROM Lines WHERE LineRank = 1 ORDER BY LineTotal DESC LIMIT 5;',
      'WITH Lines AS (SELECT sod.SalesOrderID, p.Name AS ProductName, sod.LineTotal, ROW_NUMBER() OVER (PARTITION BY sod.SalesOrderID ORDER BY sod.LineTotal DESC, sod.SalesOrderDetailID) AS LineRank FROM SalesLT.SalesOrderDetail AS sod JOIN SalesLT.Product AS p ON sod.ProductID = p.ProductID) SELECT SalesOrderID, ProductName, LineTotal FROM Lines WHERE LineRank = 1 ORDER BY LineTotal ASC LIMIT 5;',
    ],
    'db-quiz12-q14': [
      'SELECT soh.SalesOrderID, c.CompanyName, soh.TotalDue, LEAD(soh.TotalDue) OVER (ORDER BY soh.TotalDue DESC) - soh.TotalDue AS GapToPrev FROM SalesLT.SalesOrderHeader AS soh JOIN SalesLT.Customer AS c ON soh.CustomerID = c.CustomerID ORDER BY soh.TotalDue DESC LIMIT 5;',
      'SELECT soh.SalesOrderID, c.CompanyName, soh.TotalDue, LAG(soh.TotalDue, 1, 0) OVER (ORDER BY soh.TotalDue DESC) - soh.TotalDue AS GapToPrev FROM SalesLT.SalesOrderHeader AS soh JOIN SalesLT.Customer AS c ON soh.CustomerID = c.CustomerID ORDER BY soh.TotalDue DESC LIMIT 5;',
    ],
    'db-quiz12-q15': [
      'WITH CatStats AS (SELECT pc.Name AS CategoryName, COUNT(*) AS ProdCount, ROUND(AVG(p.ListPrice), 2) AS AvgPrice FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID GROUP BY pc.Name) SELECT CategoryName, ProdCount, AvgPrice, RANK() OVER (ORDER BY AvgPrice ASC) AS AvgPriceRank FROM CatStats ORDER BY AvgPriceRank LIMIT 5;',
      'WITH CatStats AS (SELECT pc.Name AS CategoryName, COUNT(*) AS ProdCount, ROUND(AVG(p.ListPrice), 2) AS AvgPrice FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID GROUP BY pc.Name) SELECT CategoryName, ProdCount, AvgPrice, DENSE_RANK() OVER (ORDER BY AvgPrice DESC) AS AvgPriceRank FROM CatStats ORDER BY AvgPriceRank DESC LIMIT 5;',
    ],
  };

  try {
    const resultsById = {};
    for (const q of quiz12.questions) {
      const refSql = refFixture.referenceSqlByQuestionId[q.id];
      const rs = runSqlOnDb(db, refSql);
      resultsById[q.id] = rs;
      const cmp = compareSqlResultSets(rs, q.expectedResultSet, { orderSensitive: true });
      assert.equal(cmp.pass, true, `${q.id} failed expectedResultSet: ${cmp.reason}`);

      const perturbedSql = addRandomTiePerturbation(refSql);
      for (let r = 0; r < 24; r++) {
        const rRs = runSqlOnDb(db, perturbedSql);
        const rCmp = compareSqlResultSets(rRs, q.expectedResultSet, { orderSensitive: true });
        assert.equal(rCmp.pass, true, `${q.id} tie instability on random() run #${r + 1}: ${rCmp.reason}`);
      }

      for (const wrongSql of wrongQueriesById[q.id]) {
        const wRs = runSqlOnDb(db, wrongSql);
        const wCmp = compareSqlResultSets(wRs, q.expectedResultSet, { orderSensitive: true });
        assert.equal(wCmp.pass, false, `${q.id} wrong query unexpectedly passed: ${wrongSql}`);
      }
    }

    // Meaning assertions (independent of answer SQL)
    assert.deepEqual(resultsById['db-quiz12-q01'].rows.map((r) => r[2]), [1, 2, 3, 4, 5]);
    assert.deepEqual(resultsById['db-quiz12-q02'].rows.map((r) => r[2]), [1, 1, 1, 1, 5]);
    assert.deepEqual(resultsById['db-quiz12-q03'].rows.map((r) => r[2]), [1, 1, 1, 1, 2]);
    assert.equal(resultsById['db-quiz12-q08'].rows[0][2], null);
    assert.equal(resultsById['db-quiz12-q09'].rows[0][2], 0);
    assert.equal(resultsById['db-quiz12-q09'].rows[0][3], resultsById['db-quiz12-q09'].rows[0][1]);
    assert.equal(resultsById['db-quiz12-q14'].rows[0][3], null);

    // GĐ6 §2: Prove missing ProductID in Q1 ROW_NUMBER() is non-deterministic on tied ListPrice rows
    const memDb = new sqlite3.oo1.DB(':memory:', 'c');
    try {
      memDb.exec("CREATE TABLE Prod (ProductID INT, Name TEXT, ListPrice REAL); INSERT INTO Prod VALUES (1,'P1',3578.27),(2,'P2',3578.27),(3,'P3',3578.27),(4,'P4',3578.27),(5,'P5',3578.27);");
      const seenUntied = new Set();
      for (let i = 0; i < 24; i++) {
        const names = [];
        memDb.exec({
          sql: 'SELECT Name FROM (SELECT Name, ROW_NUMBER() OVER (ORDER BY ListPrice DESC, random()) AS RowNum FROM Prod) ORDER BY RowNum LIMIT 5;',
          rowMode: 'array',
          callback: (row) => names.push(row[0]),
        });
        seenUntied.add(names.join(','));
      }
      assert.ok(seenUntied.size > 1, 'Missing ProductID tie-break in ROW_NUMBER must be non-deterministic on tied rows');
    } finally {
      memDb.close();
    }
  } finally {
    db.close();
  }
});
