import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { registerSqliteFunctions } from '../../src/utils/sql/sqliteFunctions.js';
import { splitSqlStatements, transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';
import { compareSqlResultSets } from '../../src/utils/sql/sqlResultComparator.js';
import { DATABASE_SET_SHORT_LABELS, getShortDatabaseSetLabel } from '../../src/utils/sql/databaseTestLabels.js';
import { loadDatabaseTestAnswer } from '../../src/utils/sql/databaseAnswerLoaders.js';
import { createSqlMockTestStateManager, createSqlMockTestStorage } from '../../src/utils/sql/sqlMockTestStore.js';

const refFixture = JSON.parse(
  readFileSync(new URL('./fixtures/gen-quiz-9-12-reference-sql.json', import.meta.url), 'utf8')
);
const quiz12RefFixture = JSON.parse(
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

const BONUS_PAIR_MAP = [
  { genId: 'db-gen912-q04', quiz12Id: 'db-quiz12-q12' },
  { genId: 'db-gen912-q05', quiz12Id: 'db-quiz12-q14' },
  { genId: 'db-gen912-q08', quiz12Id: 'db-quiz12-q11' },
  { genId: 'db-gen912-q09', quiz12Id: 'db-quiz12-q13' },
  { genId: 'db-gen912-q10', quiz12Id: 'db-quiz12-q15' },
];

test('Phase D: Gen Quiz 9-12 JSON, 5 Bonus copies matching Quiz 12 with distinct IDs, labels, and anti-leak', async () => {
  const rawText = readFileSync(new URL('../../src/data/database/genQuiz9to12.json', import.meta.url), 'utf8');
  assert.equal(rawText.includes('"referenceSql"'), false, 'genQuiz9to12.json must not expose referenceSql');
  assert.equal(/SalesLT_[A-Za-z]+/.test(rawText), false, 'genQuiz9to12.json must use SalesLT.X');

  const json = JSON.parse(rawText);
  const quiz12 = JSON.parse(readFileSync(new URL('../../src/data/database/quiz12.json', import.meta.url), 'utf8'));

  assert.equal(json.id, 'database-gen-quiz-9-12');
  assert.equal(json.title, 'Gen 1 — Tổng hợp CTE, JOIN, Aggregate, Window');
  assert.equal(json.term, 'final');
  assert.equal(json.databaseId, 'adventureworks');
  assert.equal(json.sourceFile, 'generated-quiz-9-12');
  assert.equal(json.sourceQuestionCount, 10);
  assert.equal(json.questions.length, 10);
  assert.equal(DATABASE_SET_SHORT_LABELS['database-gen-quiz-9-12'], 'Gen 1');
  assert.equal(getShortDatabaseSetLabel('database-gen-quiz-9-12', json.title), 'Gen 1');

  const bonusSet = new Set([4, 5, 8, 9, 10]);
  for (let i = 0; i < 10; i++) {
    const q = json.questions[i];
    const expectedId = `db-gen912-q${String(i + 1).padStart(2, '0')}`;
    assert.equal(q.id, expectedId);
    assert.equal(q.number, i + 1);
    assert.equal(q.isBonus, bonusSet.has(i + 1), `${expectedId} isBonus mismatch`);
    assert.equal(q.orderSensitive, true);
    assert.equal(q.keyStatus, 'verified');
    assert.equal(q.starterCode, '');
    assert.ok(q.examples.length >= 1 && q.examples[0].rows.length <= 5);
    assert.ok(q.expectedResultSet?.columns?.length > 0);

    const loaded = await loadDatabaseTestAnswer({ examId: 'database-gen-quiz-9-12', questionId: q.id });
    assert.equal(loaded.missing, false);
    assert.equal(loaded.sql, refFixture.referenceSqlByQuestionId[q.id]);
    assert.equal(rawText.includes(loaded.sql), false, `Answer leaked for ${q.id}`);
  }

  for (const pair of BONUS_PAIR_MAP) {
    const genQ = json.questions.find((q) => q.id === pair.genId);
    const q12Q = quiz12.questions.find((q) => q.id === pair.quiz12Id);
    assert.ok(genQ && q12Q);
    assert.notEqual(genQ.id, q12Q.id);
    assert.equal(genQ.isBonus, true);
    assert.equal(q12Q.isBonus, true);
    assert.equal(genQ.promptVn, q12Q.promptVn);
    assert.equal(genQ.promptEn, q12Q.promptEn);
    assert.deepEqual(genQ.metadataBullets, q12Q.metadataBullets);
    assert.deepEqual(genQ.examples, q12Q.examples);
    assert.deepEqual(genQ.expectedResultSet, q12Q.expectedResultSet);
    assert.equal(refFixture.referenceSqlByQuestionId[pair.genId], quiz12RefFixture.referenceSqlByQuestionId[pair.quiz12Id]);
  }
});

async function openAdventureWorks() {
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

  return db;
}

test('Phase D: Gen Quiz 9-12 all 10 SQLs pass, meaning assertions hold, 24x random() tie-check passes, >=2 wrong queries fail, and Bonus state is independent', async () => {
  const gen = JSON.parse(readFileSync(new URL('../../src/data/database/genQuiz9to12.json', import.meta.url), 'utf8'));
  const db = await openAdventureWorks();
  const wrongQueriesById = {
    'db-gen912-q01': [
      'SELECT pc.Name AS CategoryName, COUNT(p.ProductID) AS UnsoldCount FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID LEFT JOIN SalesLT.SalesOrderDetail AS sod ON p.ProductID = sod.ProductID WHERE sod.SalesOrderID IS NULL GROUP BY pc.Name ORDER BY UnsoldCount ASC, CategoryName LIMIT 5;',
      'SELECT pc.Name AS CategoryName, COUNT(p.ProductID) AS UnsoldCount FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID LEFT JOIN SalesLT.SalesOrderDetail AS sod ON p.ProductID = sod.ProductID GROUP BY pc.Name ORDER BY UnsoldCount DESC, CategoryName LIMIT 5;',
    ],
    'db-gen912-q02': [
      'SELECT pc.Name AS CategoryName, SUM(sod.OrderQty) AS TotalQty FROM SalesLT.SalesOrderDetail AS sod JOIN SalesLT.Product AS p ON sod.ProductID = p.ProductID JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID GROUP BY pc.Name HAVING SUM(sod.OrderQty) > 100 ORDER BY TotalQty ASC, CategoryName LIMIT 5;',
      'SELECT pc.Name AS CategoryName, COUNT(sod.OrderQty) AS TotalQty FROM SalesLT.SalesOrderDetail AS sod JOIN SalesLT.Product AS p ON sod.ProductID = p.ProductID JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID GROUP BY pc.Name HAVING COUNT(sod.OrderQty) > 100 ORDER BY TotalQty DESC, CategoryName LIMIT 5;',
    ],
    'db-gen912-q03': [
      "WITH BigOrders AS (SELECT soh.SalesOrderID, soh.CustomerID, soh.TotalDue FROM SalesLT.SalesOrderHeader AS soh WHERE soh.TotalDue > 50000) SELECT c.CompanyName, a.City, bo.TotalDue FROM BigOrders AS bo JOIN SalesLT.Customer AS c ON bo.CustomerID = c.CustomerID JOIN SalesLT.CustomerAddress AS ca ON c.CustomerID = ca.CustomerID JOIN SalesLT.Address AS a ON ca.AddressID = a.AddressID WHERE ca.AddressType = 'Main Office' ORDER BY bo.TotalDue ASC LIMIT 5;",
      "WITH BigOrders AS (SELECT soh.SalesOrderID, soh.CustomerID, soh.TotalDue FROM SalesLT.SalesOrderHeader AS soh WHERE soh.TotalDue > 5000) SELECT c.CompanyName, a.City, bo.TotalDue FROM BigOrders AS bo JOIN SalesLT.Customer AS c ON bo.CustomerID = c.CustomerID JOIN SalesLT.CustomerAddress AS ca ON c.CustomerID = ca.CustomerID JOIN SalesLT.Address AS a ON ca.AddressID = a.AddressID WHERE ca.AddressType = 'Shipping' ORDER BY bo.TotalDue DESC LIMIT 5;",
    ],
    'db-gen912-q04': [
      'SELECT c.FirstName, soh.SalesOrderID, soh.TotalDue, ROUND(100.0 * soh.TotalDue / SUM(soh.TotalDue) OVER (), 2) AS PctOfRevenue FROM SalesLT.SalesOrderHeader AS soh JOIN SalesLT.Customer AS c ON soh.CustomerID = c.CustomerID ORDER BY PctOfRevenue ASC LIMIT 5;',
      'SELECT c.FirstName, soh.SalesOrderID, soh.TotalDue, ROUND(soh.TotalDue / SUM(soh.TotalDue) OVER (), 2) AS PctOfRevenue FROM SalesLT.SalesOrderHeader AS soh JOIN SalesLT.Customer AS c ON soh.CustomerID = c.CustomerID ORDER BY PctOfRevenue DESC LIMIT 5;',
    ],
    'db-gen912-q05': [
      'SELECT soh.SalesOrderID, c.CompanyName, soh.TotalDue, LEAD(soh.TotalDue) OVER (ORDER BY soh.TotalDue DESC) - soh.TotalDue AS GapToPrev FROM SalesLT.SalesOrderHeader AS soh JOIN SalesLT.Customer AS c ON soh.CustomerID = c.CustomerID ORDER BY soh.TotalDue DESC LIMIT 5;',
      'SELECT soh.SalesOrderID, c.CompanyName, soh.TotalDue, LAG(soh.TotalDue, 1, 0) OVER (ORDER BY soh.TotalDue DESC) - soh.TotalDue AS GapToPrev FROM SalesLT.SalesOrderHeader AS soh JOIN SalesLT.Customer AS c ON soh.CustomerID = c.CustomerID ORDER BY soh.TotalDue DESC LIMIT 5;',
    ],
    'db-gen912-q06': [
      'SELECT sod.SalesOrderDetailID, p.Name AS ProductName, sod.LineTotal, SUM(sod.LineTotal) OVER () AS RunningTotal FROM SalesLT.SalesOrderDetail AS sod JOIN SalesLT.Product AS p ON sod.ProductID = p.ProductID WHERE sod.SalesOrderID = 71784 ORDER BY sod.SalesOrderDetailID LIMIT 5;',
      'SELECT sod.SalesOrderDetailID, p.Name AS ProductName, sod.LineTotal, SUM(sod.LineTotal) OVER (PARTITION BY sod.SalesOrderID ORDER BY sod.SalesOrderDetailID) AS RunningTotal FROM SalesLT.SalesOrderDetail AS sod JOIN SalesLT.Product AS p ON sod.ProductID = p.ProductID WHERE sod.SalesOrderID = 71784 ORDER BY sod.SalesOrderDetailID DESC LIMIT 5;',
    ],
    'db-gen912-q07': [
      'WITH CityCounts AS (SELECT a.CountryRegion, a.City, COUNT(*) AS AddressCount, RANK() OVER (PARTITION BY a.CountryRegion ORDER BY COUNT(*) ASC) AS CityRank FROM SalesLT.Address AS a GROUP BY a.CountryRegion, a.City) SELECT CountryRegion, City, AddressCount FROM CityCounts WHERE CityRank = 1 ORDER BY CountryRegion, City LIMIT 5;',
      'WITH CityCounts AS (SELECT a.CountryRegion, a.City, COUNT(*) AS AddressCount, ROW_NUMBER() OVER (PARTITION BY a.CountryRegion ORDER BY COUNT(*) DESC, a.City ASC) AS CityRank FROM SalesLT.Address AS a GROUP BY a.CountryRegion, a.City) SELECT CountryRegion, City, AddressCount FROM CityCounts WHERE CityRank = 1 ORDER BY CountryRegion, City LIMIT 5;',
    ],
    'db-gen912-q08': [
      'WITH Ranked AS (SELECT pc.Name AS CategoryName, p.Name AS ProductName, p.ListPrice, p.ProductID, ROW_NUMBER() OVER (PARTITION BY pc.ProductCategoryID ORDER BY p.ListPrice DESC, p.ProductID) AS PriceRank FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID) SELECT CategoryName, ProductName, ListPrice, PriceRank FROM Ranked WHERE PriceRank <= 2 ORDER BY CategoryName, PriceRank, ProductID LIMIT 5;',
      'WITH Ranked AS (SELECT pc.Name AS CategoryName, p.Name AS ProductName, p.ListPrice, p.ProductID, DENSE_RANK() OVER (PARTITION BY pc.ProductCategoryID ORDER BY p.ListPrice DESC) AS PriceRank FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID) SELECT CategoryName, ProductName, ListPrice, PriceRank FROM Ranked WHERE PriceRank <= 2 ORDER BY CategoryName DESC, PriceRank, ProductID LIMIT 5;',
    ],
    'db-gen912-q09': [
      'WITH Lines AS (SELECT sod.SalesOrderID, p.Name AS ProductName, sod.LineTotal, ROW_NUMBER() OVER (PARTITION BY sod.SalesOrderID ORDER BY sod.LineTotal ASC, sod.SalesOrderDetailID) AS LineRank FROM SalesLT.SalesOrderDetail AS sod JOIN SalesLT.Product AS p ON sod.ProductID = p.ProductID) SELECT SalesOrderID, ProductName, LineTotal FROM Lines WHERE LineRank = 1 ORDER BY LineTotal DESC LIMIT 5;',
      'WITH Lines AS (SELECT sod.SalesOrderID, p.Name AS ProductName, sod.LineTotal, ROW_NUMBER() OVER (PARTITION BY sod.SalesOrderID ORDER BY sod.LineTotal DESC, sod.SalesOrderDetailID) AS LineRank FROM SalesLT.SalesOrderDetail AS sod JOIN SalesLT.Product AS p ON sod.ProductID = p.ProductID) SELECT SalesOrderID, ProductName, LineTotal FROM Lines WHERE LineRank = 1 ORDER BY LineTotal ASC LIMIT 5;',
    ],
    'db-gen912-q10': [
      'WITH CatStats AS (SELECT pc.Name AS CategoryName, COUNT(*) AS ProdCount, ROUND(AVG(p.ListPrice), 2) AS AvgPrice FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID GROUP BY pc.Name) SELECT CategoryName, ProdCount, AvgPrice, RANK() OVER (ORDER BY AvgPrice ASC) AS AvgPriceRank FROM CatStats ORDER BY AvgPriceRank LIMIT 5;',
      'WITH CatStats AS (SELECT pc.Name AS CategoryName, COUNT(*) AS ProdCount, ROUND(AVG(p.ListPrice), 2) AS AvgPrice FROM SalesLT.Product AS p JOIN SalesLT.ProductCategory AS pc ON p.ProductCategoryID = pc.ProductCategoryID GROUP BY pc.Name) SELECT CategoryName, ProdCount, AvgPrice, DENSE_RANK() OVER (ORDER BY AvgPrice DESC) AS AvgPriceRank FROM CatStats ORDER BY AvgPriceRank DESC LIMIT 5;',
    ],
  };

  try {
    const resultsById = {};
    for (const q of gen.questions) {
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

    // Meaning assertions for Gen regular questions
    assert.ok(resultsById['db-gen912-q01'].rows.every((r) => r[1] > 0), 'Q1: every UnsoldCount > 0');
    const q6Rows = resultsById['db-gen912-q06'].rows;
    const sum5 = q6Rows.reduce((acc, r) => acc + Number(r[2]), 0);
    assert.ok(Math.abs(Number(q6Rows[q6Rows.length - 1][3]) - sum5) < 1e-6, 'Q6: last RunningTotal equals sum of 5 LineTotals');
    const q7Rows = resultsById['db-gen912-q07'].rows;
    assert.equal(q7Rows.length, 4, 'Q7 must return 4 rows');
    const usRows = q7Rows.filter((r) => r[0] === 'United States');
    assert.equal(usRows.length, 2, 'Q7 must have 2 tied United States cities');
    assert.equal(usRows[0][2], usRows[1][2]);
  } finally {
    db.close();
  }

  // Independent solved / flagged / failed-check state between Quiz 12 Bonus & Gen Bonus copies
  const store = createSqlMockTestStorage({ indexedDb: null });
  const mgr = createSqlMockTestStateManager(store);
  mgr.hydrate('uid-bonus-test', await store.load('uid-bonus-test'));
  mgr.update('uid-bonus-test', { type: 'mark_solved', questionId: 'db-quiz12-q12' });
  mgr.update('uid-bonus-test', { type: 'toggle_flag', questionId: 'db-quiz12-q12' });
  const { next: stateAfter } = mgr.update('uid-bonus-test', {
    type: 'increment_failed_check',
    questionId: 'db-quiz12-q12',
  });
  assert.equal(Boolean(stateAfter.solvedByQuestion['db-quiz12-q12']), true);
  assert.equal(Boolean(stateAfter.flaggedByQuestion['db-quiz12-q12']), true);
  assert.equal(stateAfter.failedChecksByQuestion['db-quiz12-q12'], 1);
  assert.equal(Boolean(stateAfter.solvedByQuestion['db-gen912-q04']), false);
  assert.equal(Boolean(stateAfter.flaggedByQuestion['db-gen912-q04']), false);
  assert.equal(stateAfter.failedChecksByQuestion['db-gen912-q04'] || 0, 0);
});

test('Gen 2–5: distinct bilingual questions, lazy keys, stable grading and independent progress', async () => {
  const seen = new Set();
  const normalize = text => text.toLowerCase().replace(/\s+/g, ' ').trim();
  for (const file of ['quiz9', 'quiz10', 'quiz11', 'quiz12', 'genQuiz9to12']) {
    const set = JSON.parse(readFileSync(new URL(`../../src/data/database/${file}.json`, import.meta.url)));
    for (const q of set.questions) {
      const { sql } = await loadDatabaseTestAnswer({ examId: set.id, questionId: q.id });
      for (const text of [q.id, q.promptVn, q.promptEn, sql]) seen.add(normalize(text));
    }
  }
  const db = await openAdventureWorks();
  const store = createSqlMockTestStorage({ indexedDb: null });
  const mgr = createSqlMockTestStateManager(store);
  mgr.hydrate('gen', await store.load('gen'));
  try {
    for (const n of [2, 3, 4, 5]) {
      const raw = readFileSync(new URL(`../../src/data/database/genQuiz9to12_${n}.json`, import.meta.url), 'utf8');
      const set = JSON.parse(raw);
      const {
        referenceSqlByQuestionId: keys,
        wrongBusinessLogicSqlByQuestionId: wrongLogicKeys,
      } = JSON.parse(readFileSync(new URL(`./fixtures/gen-quiz-9-12-${n}-reference-sql.json`, import.meta.url)));
      assert.equal(set.id, `database-gen-quiz-9-12-${n}`);
      assert.equal(DATABASE_SET_SHORT_LABELS[set.id], `Gen ${n}`);
      assert.equal(set.questions.length, 10);
      for (const [i, q] of set.questions.entries()) {
        assert.equal(q.id, `db-gen912-${n}-q${String(i + 1).padStart(2, '0')}`);
        const { sql } = await loadDatabaseTestAnswer({ examId: set.id, questionId: q.id });
        assert.equal(sql, keys[q.id]);
        assert.ok(!raw.includes(JSON.stringify(sql)) && !q.isBonus && q.orderSensitive);
        for (const text of [q.id, q.promptVn, q.promptEn, sql]) {
          assert.ok(text && !seen.has(normalize(text)), q.id);
          seen.add(normalize(text));
        }
        const expected = q.expectedResultSet;
        assert.ok(expected.rows.length > 1 && expected.rows.length <= 5);
        assert.deepEqual(runSqlOnDb(db, sql), expected, q.id);
        const perturbed = addRandomTiePerturbation(sql);
        for (let j = 0; j < 24; j++) assert.deepEqual(runSqlOnDb(db, perturbed), expected, q.id);
        const wrongLogic = wrongLogicKeys?.[q.id];
        assert.ok(wrongLogic && wrongLogic !== sql, `${q.id} missing wrongBusinessLogicSqlByQuestionId`);
        for (const wrong of [sql.replace(/LIMIT 5;$/, 'LIMIT 1;'), sql.replace(/LIMIT 5;$/, 'LIMIT 5 OFFSET 1;'), wrongLogic]) {
          assert.equal(compareSqlResultSets(runSqlOnDb(db, wrong), expected, { orderSensitive: true }).pass, false, q.id);
        }
      }
      const questionId = set.questions[0].id;
      mgr.update('gen', { type: 'mark_solved', questionId });
      const { next } = mgr.update('gen', { type: 'toggle_flag', questionId });
      assert.equal(Object.keys(next.solvedByQuestion).length, n - 1);
      assert.equal(Object.keys(next.flaggedByQuestion).length, n - 1);
    }
  } finally {
    db.close();
  }
});
