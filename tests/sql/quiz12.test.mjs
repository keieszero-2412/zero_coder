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

test('Phase C: Quiz 12 JSON, no reconstruction notice, 5 Bonus flags, lazy answers, labels, and anti-leak', async () => {
  const rawText = readFileSync(new URL('../../src/data/database/quiz12.json', import.meta.url), 'utf8');
  assert.equal(rawText.includes('"referenceSql"'), false, 'quiz12.json must not expose referenceSql');
  assert.equal(/SalesLT_[A-Za-z]+/.test(rawText), false, 'quiz12.json must use SalesLT.X, never SalesLT_X');

  const json = JSON.parse(rawText);
  assert.equal(json.id, 'database-quiz-12');
  assert.equal(json.title, 'Quiz 12 - Window Functions (soạn lại từ Lecture 12)');
  assert.equal(json.term, 'final');
  assert.equal(json.databaseId, 'adventureworks');
  assert.equal(json.sourceFile, 'reconstructed-lecture-12');
  assert.equal(json.sourceQuestionCount, 15);
  assert.equal('reconstructedNote' in json, false);
  assert.equal(json.questions.length, 15);
  assert.equal(DATABASE_SET_SHORT_LABELS['database-quiz-12'], 'Quiz 12');
  assert.equal(getShortDatabaseSetLabel('database-quiz-12', json.title), 'Quiz 12');

  for (let i = 0; i < 15; i++) {
    const q = json.questions[i];
    const expectedId = `db-quiz12-q${String(i + 1).padStart(2, '0')}${i === 0 ? '' : '-r2'}`;
    assert.equal(q.id, expectedId);
    assert.equal(q.summary, q.promptVn);
    assert.deepEqual(q.examples[0].rows, q.expectedResultSet.rows.slice(0, 5));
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
    assert.equal(rawText.includes(JSON.stringify(loaded.sql)), false, `Answer leaked for ${q.id}`);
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
    'db-quiz12-q02-r2': [
      "SELECT SalesOrderID, Freight, RANK() OVER (ORDER BY Freight ASC) AS FreightRank\nFROM SalesOrderHeader\nORDER BY FreightRank, SalesOrderID\nLIMIT 5;",
      "SELECT SalesOrderID, Freight, RANK() OVER (ORDER BY Freight DESC) AS FreightRank\nFROM SalesOrderHeader\nORDER BY FreightRank DESC, SalesOrderID\nLIMIT 5;",
    ],
    'db-quiz12-q03-r2': [
      "SELECT ProductID, Weight, DENSE_RANK() OVER (ORDER BY Weight ASC) AS WeightRank\nFROM Product\nWHERE Weight IS NOT NULL\nORDER BY WeightRank, ProductID\nLIMIT 10;",
      "SELECT ProductID, Weight, DENSE_RANK() OVER (ORDER BY Weight DESC) AS WeightRank\nFROM Product\nWHERE Weight IS NOT NULL\nORDER BY WeightRank DESC, ProductID\nLIMIT 10;",
    ],
    'db-quiz12-q04-r2': [
      "SELECT AddressID, City, CountryRegion, ROW_NUMBER() OVER (PARTITION BY CountryRegion ORDER BY City DESC, AddressID) AS CityRow\nFROM Address\nORDER BY CountryRegion, CityRow\nLIMIT 5;",
      "SELECT AddressID, City, CountryRegion, ROW_NUMBER() OVER (PARTITION BY CountryRegion ORDER BY City, AddressID) AS CityRow\nFROM Address\nORDER BY CountryRegion DESC, CityRow\nLIMIT 5;",
    ],
    'db-quiz12-q05-r2': [
      "SELECT ProductID, Size, COUNT(*) OVER () AS SizeCount\nFROM Product\nWHERE Size IS NOT NULL\nORDER BY ProductID DESC\nLIMIT 5;",
      "SELECT ProductID, Size, COUNT(*) OVER (PARTITION BY Size) AS SizeCount\nFROM Product\nWHERE Size IS NOT NULL\nORDER BY ProductID\nLIMIT 5;",
    ],
    'db-quiz12-q06-r2': [
      "SELECT SalesOrderID, SalesOrderDetailID, OrderQty, MAX(OrderQty) OVER (PARTITION BY SalesOrderID) AS OrderUnits\nFROM SalesOrderDetail\nORDER BY SalesOrderID, SalesOrderDetailID\nLIMIT 5;",
      "SELECT SalesOrderID, SalesOrderDetailID, OrderQty, SUM(OrderQty) OVER (PARTITION BY SalesOrderID) AS OrderUnits\nFROM SalesOrderDetail\nORDER BY SalesOrderID DESC, SalesOrderDetailID\nLIMIT 5;",
    ],
    'db-quiz12-q07-r2': [
      "SELECT ProductID, Color, StandardCost, ROUND(AVG(StandardCost) OVER (), 2) AS MeanCost\nFROM Product\nWHERE Color IS NOT NULL\nORDER BY StandardCost, ProductID\nLIMIT 5;",
      "SELECT ProductID, Color, StandardCost, ROUND(AVG(StandardCost) OVER (PARTITION BY Color), 2) AS MeanCost\nFROM Product\nWHERE Color IS NOT NULL\nORDER BY StandardCost DESC, ProductID\nLIMIT 5;",
    ],
    'db-quiz12-q08-r2': [
      "SELECT ProductID, ProductCategoryID, Weight, MAX(Weight) OVER (PARTITION BY ProductCategoryID) AS Lightest\nFROM Product\nWHERE Weight IS NOT NULL\nORDER BY Weight, ProductID\nLIMIT 5;",
      "SELECT ProductID, ProductCategoryID, Weight, MIN(Weight) OVER (PARTITION BY ProductCategoryID) AS Lightest\nFROM Product\nWHERE Weight IS NOT NULL\nORDER BY Weight DESC, ProductID\nLIMIT 5;",
    ],
    'db-quiz12-q09-r2': [
      "SELECT SalesOrderDetailID, ProductID, OrderQty, SUM(OrderQty) OVER (PARTITION BY ProductID) AS LargestQty\nFROM SalesOrderDetail\nORDER BY SalesOrderDetailID\nLIMIT 5;",
      "SELECT SalesOrderDetailID, ProductID, OrderQty, MAX(OrderQty) OVER (PARTITION BY ProductID) AS LargestQty\nFROM SalesOrderDetail\nORDER BY SalesOrderDetailID DESC\nLIMIT 5;",
    ],
    'db-quiz12-q10-r2': [
      "SELECT ProductID, ProductModelID, ListPrice, LEAD(ListPrice) OVER (PARTITION BY ProductModelID ORDER BY ProductID) AS PrevPrice\nFROM Product\nWHERE ProductModelID IS NOT NULL\nORDER BY ProductModelID, ProductID\nLIMIT 10;",
      "SELECT ProductID, ProductModelID, ListPrice, LAG(ListPrice) OVER (PARTITION BY ProductModelID ORDER BY ProductID) AS PrevPrice\nFROM Product\nWHERE ProductModelID IS NOT NULL\nORDER BY ProductModelID DESC, ProductID\nLIMIT 10;",
    ],
    'db-quiz12-q11-r2': [
      "SELECT m.Name AS ModelName, p.ProductID, p.StandardCost,\n       LAG(p.StandardCost, 1, 0) OVER (PARTITION BY m.ProductModelID ORDER BY p.ProductID) AS NextCost\nFROM Product p JOIN ProductModel m ON m.ProductModelID = p.ProductModelID\nORDER BY m.ProductModelID, p.ProductID\nLIMIT 10;",
      "SELECT m.Name AS ModelName, p.ProductID, p.StandardCost,\n       LEAD(p.StandardCost, 1, 0) OVER (PARTITION BY m.ProductModelID ORDER BY p.ProductID) AS NextCost\nFROM Product p JOIN ProductModel m ON m.ProductModelID = p.ProductModelID\nORDER BY m.ProductModelID DESC, p.ProductID\nLIMIT 10;",
    ],
    'db-quiz12-q12-r2': [
      "SELECT ProductID, SUM(OrderQty) AS Units,\n       RANK() OVER (ORDER BY SUM(OrderQty) ASC) AS UnitRank\nFROM SalesOrderDetail GROUP BY ProductID\nORDER BY UnitRank, ProductID\nLIMIT 5;",
      "SELECT ProductID, SUM(OrderQty) AS Units,\n       RANK() OVER (ORDER BY SUM(OrderQty) DESC) AS UnitRank\nFROM SalesOrderDetail GROUP BY ProductID\nORDER BY UnitRank DESC, ProductID\nLIMIT 5;",
    ],
    'db-quiz12-q13-r2': [
      "WITH Ranked AS (\n SELECT a.StateProvince, h.SalesOrderID, h.Freight,\n        ROW_NUMBER() OVER (PARTITION BY a.StateProvince ORDER BY h.Freight DESC, h.SalesOrderID) AS rn\n FROM SalesOrderHeader h JOIN Address a ON a.AddressID = h.ShipToAddressID\n)\nSELECT StateProvince, SalesOrderID, Freight FROM Ranked WHERE rn = 1\nORDER BY StateProvince\nLIMIT 5;",
      "WITH Ranked AS (\n SELECT a.StateProvince, h.SalesOrderID, h.Freight,\n        ROW_NUMBER() OVER (PARTITION BY a.StateProvince ORDER BY h.Freight, h.SalesOrderID) AS rn\n FROM SalesOrderHeader h JOIN Address a ON a.AddressID = h.ShipToAddressID\n)\nSELECT StateProvince, SalesOrderID, Freight FROM Ranked WHERE rn = 1\nORDER BY StateProvince DESC\nLIMIT 5;",
    ],
    'db-quiz12-q14-r2': [
      "SELECT c.Name AS CategoryName, MIN(p.Weight) AS MaxWeight,\n       DENSE_RANK() OVER (ORDER BY MAX(p.Weight) DESC) AS WeightRank\nFROM Product p JOIN ProductCategory c ON c.ProductCategoryID = p.ProductCategoryID\nWHERE p.Weight IS NOT NULL GROUP BY c.Name\nORDER BY WeightRank, CategoryName\nLIMIT 5;",
      "SELECT c.Name AS CategoryName, MAX(p.Weight) AS MaxWeight,\n       DENSE_RANK() OVER (ORDER BY MAX(p.Weight) DESC) AS WeightRank\nFROM Product p JOIN ProductCategory c ON c.ProductCategoryID = p.ProductCategoryID\nWHERE p.Weight IS NOT NULL GROUP BY c.Name\nORDER BY WeightRank DESC, CategoryName\nLIMIT 5;",
    ],
    'db-quiz12-q15-r2': [
      "WITH Totals AS (\n SELECT SalesOrderID, SUM(OrderQty) AS Units FROM SalesOrderDetail GROUP BY SalesOrderID\n)\nSELECT SalesOrderID, Units, Units - LEAD(Units, 1, 0) OVER (ORDER BY SalesOrderID) AS UnitChange\nFROM Totals\nORDER BY SalesOrderID\nLIMIT 5;",
      "WITH Totals AS (\n SELECT SalesOrderID, SUM(OrderQty) AS Units FROM SalesOrderDetail GROUP BY SalesOrderID\n)\nSELECT SalesOrderID, Units, Units - LAG(Units, 1, 0) OVER (ORDER BY SalesOrderID) AS UnitChange\nFROM Totals\nORDER BY SalesOrderID DESC\nLIMIT 5;",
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
    const rows = number => resultsById[`db-quiz12-q${String(number).padStart(2, '0')}-r2`].rows;
    assert.deepEqual(rows(2).map(r => r[2]), [1, 2, 3, 4, 5]);
    assert.equal(rows(3)[0][1], rows(3)[1][1]);
    assert.deepEqual(rows(3).slice(0, 2).map(r => r[2]), [1, 1]);
    assert.deepEqual(rows(4).map(r => r[3]), [1, 2, 3, 4, 5]);
    assert.equal(rows(5)[0][2], 16);
    assert.equal(rows(6)[0][3], rows(6)[0][2] + rows(6)[1][2]);
    assert.equal(rows(7)[0][3], 3.38);
    assert.ok(rows(8).every(r => r[3] <= r[2]));
    assert.ok(rows(9).every(r => r[3] >= r[2]));
    assert.equal(rows(10)[0][3], null);
    assert.equal(rows(10)[1][3], rows(10)[0][2]);
    assert.equal(rows(11)[0][3], rows(11)[1][2]);
    assert.deepEqual(rows(12)[0], [864, 87, 1]);
    assert.equal(new Set(rows(13).map(r => r[0])).size, 5);
    assert.equal(rows(14)[0][2], 1);
    assert.equal(rows(15)[0][2], rows(15)[0][1]);
    assert.equal(rows(15)[1][2], rows(15)[1][1] - rows(15)[0][1]);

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
