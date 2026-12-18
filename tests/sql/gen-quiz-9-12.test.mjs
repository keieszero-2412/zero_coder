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

test('Phase D: Gen Quiz 9-12 JSON, 5 original Bonus questions distinct from Quiz 12 with distinct IDs, labels, and anti-leak', async () => {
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
    const expectedId = `db-gen912-q${String(i + 1).padStart(2, '0')}-r2`;
    assert.equal(q.id, expectedId);
    assert.equal(q.summary, q.promptVn);
    assert.deepEqual(q.examples[0].rows, q.expectedResultSet.rows.slice(0, 5));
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
    assert.equal(rawText.includes(JSON.stringify(loaded.sql)), false, `Answer leaked for ${q.id}`);
  }

  for (const genQ of json.questions.filter(q => q.isBonus)) {
    for (const q12Q of quiz12.questions) {
      assert.notEqual(genQ.id, q12Q.id);
      assert.notEqual(genQ.promptVn, q12Q.promptVn);
      assert.notEqual(genQ.promptEn, q12Q.promptEn);
      assert.notDeepEqual(genQ.examples, q12Q.examples);
      assert.notDeepEqual(genQ.expectedResultSet, q12Q.expectedResultSet);
      assert.notEqual(refFixture.referenceSqlByQuestionId[genQ.id], quiz12RefFixture.referenceSqlByQuestionId[q12Q.id]);
    }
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
    'db-gen912-q01-r2': [
      "SELECT ProductNumber, Size, ListPrice FROM Product\nWHERE Color = 'Black' AND Size IS NOT NULL\nORDER BY ListPrice DESC, ProductID\nLIMIT 5;",
      "SELECT ProductNumber, Size, ListPrice FROM Product\nWHERE Color = 'Red' AND Size IS NOT NULL\nORDER BY ListPrice, ProductID\nLIMIT 5;",
    ],
    'db-gen912-q02-r2': [
      "SELECT p.ProductNumber, m.Name AS ModelName, p.Weight\nFROM Product p JOIN ProductModel m ON m.ProductModelID = p.ProductModelID\nWHERE p.Weight < 1000\nORDER BY Weight DESC, ProductID\nLIMIT 5;",
      "SELECT p.ProductNumber, m.Name AS ModelName, p.Weight\nFROM Product p JOIN ProductModel m ON m.ProductModelID = p.ProductModelID\nWHERE p.Weight > 1000\nORDER BY Weight, ProductID\nLIMIT 5;",
    ],
    'db-gen912-q03-r2': [
      "SELECT m.ProductModelID, m.Name\nFROM ProductModel m LEFT JOIN Product p ON p.ProductModelID = m.ProductModelID\nWHERE p.ProductID IS NOT NULL\nORDER BY m.ProductModelID\nLIMIT 5;",
      "SELECT m.ProductModelID, m.Name\nFROM ProductModel m LEFT JOIN Product p ON p.ProductModelID = m.ProductModelID\nWHERE p.ProductID IS NULL\nORDER BY m.ProductModelID DESC\nLIMIT 5;",
    ],
    'db-gen912-q04-r2': [
      "SELECT c.Name AS CategoryName, AVG(p.StandardCost) AS MinCost, MAX(p.StandardCost) AS MaxCost\nFROM Product p JOIN ProductCategory c ON c.ProductCategoryID = p.ProductCategoryID\nGROUP BY c.Name\nHAVING COUNT(*) >= 5\nORDER BY MaxCost DESC, CategoryName\nLIMIT 5;",
      "SELECT c.Name AS CategoryName, MIN(p.StandardCost) AS MinCost, MAX(p.StandardCost) AS MaxCost\nFROM Product p JOIN ProductCategory c ON c.ProductCategoryID = p.ProductCategoryID\nGROUP BY c.Name\nHAVING COUNT(*) >= 5\nORDER BY MaxCost, CategoryName\nLIMIT 5;",
    ],
    'db-gen912-q05-r2': [
      "SELECT p.Color, d.SalesOrderID, MAX(d.OrderQty) AS Units\nFROM SalesOrderDetail d JOIN Product p ON p.ProductID = d.ProductID\nWHERE p.Color IS NOT NULL\nGROUP BY p.Color, d.SalesOrderID\nHAVING SUM(d.OrderQty) >= 5\nORDER BY Units DESC, Color, SalesOrderID\nLIMIT 5;",
      "SELECT p.Color, d.SalesOrderID, SUM(d.OrderQty) AS Units\nFROM SalesOrderDetail d JOIN Product p ON p.ProductID = d.ProductID\nWHERE p.Color IS NOT NULL\nGROUP BY p.Color, d.SalesOrderID\nHAVING SUM(d.OrderQty) >= 5\nORDER BY Units, Color, SalesOrderID\nLIMIT 5;",
    ],
    'db-gen912-q06-r2': [
      "WITH LightProducts AS (\n SELECT ProductNumber, Weight, ProductID FROM Product WHERE Weight > 500\n)\nSELECT ProductNumber, Weight FROM LightProducts\nORDER BY Weight, ProductID\nLIMIT 5;",
      "WITH LightProducts AS (\n SELECT ProductNumber, Weight, ProductID FROM Product WHERE Weight < 500\n)\nSELECT ProductNumber, Weight FROM LightProducts\nORDER BY Weight DESC, ProductID\nLIMIT 5;",
    ],
    'db-gen912-q07-r2': [
      "WITH Sizes AS (\n SELECT Size, COUNT(*) AS Items FROM Product WHERE Size IS NOT NULL GROUP BY Size\n)\nSELECT Size, Items FROM Sizes WHERE Items <= 3\nORDER BY Items DESC, Size\nLIMIT 5;",
      "WITH Sizes AS (\n SELECT Size, COUNT(*) AS Items FROM Product WHERE Size IS NOT NULL GROUP BY Size\n)\nSELECT Size, Items FROM Sizes WHERE Items > 3\nORDER BY Items, Size\nLIMIT 5;",
    ],
    'db-gen912-q08-r2': [
      "SELECT ProductID, Size, Weight, RANK() OVER (ORDER BY Weight) AS LightRank\nFROM Product\nWHERE Size IS NOT NULL AND Weight IS NOT NULL\nORDER BY Size, LightRank, ProductID\nLIMIT 10;",
      "SELECT ProductID, Size, Weight, RANK() OVER (PARTITION BY Size ORDER BY Weight) AS LightRank\nFROM Product\nWHERE Size IS NOT NULL AND Weight IS NOT NULL\nORDER BY Size DESC, LightRank, ProductID\nLIMIT 10;",
    ],
    'db-gen912-q09-r2': [
      "SELECT p.ProductID, m.Name AS ModelName, COUNT(*) OVER () AS Variants\nFROM Product p JOIN ProductModel m ON m.ProductModelID = p.ProductModelID\nORDER BY ProductID DESC\nLIMIT 5;",
      "SELECT p.ProductID, m.Name AS ModelName, COUNT(*) OVER (PARTITION BY m.ProductModelID) AS Variants\nFROM Product p JOIN ProductModel m ON m.ProductModelID = p.ProductModelID\nORDER BY ProductID\nLIMIT 5;",
    ],
    'db-gen912-q10-r2': [
      "WITH Costs AS (\n SELECT ProductCategoryID, MAX(StandardCost) AS LowCost FROM Product GROUP BY ProductCategoryID\n)\nSELECT ProductCategoryID, LowCost, RANK() OVER (ORDER BY LowCost) AS CostRank FROM Costs\nORDER BY CostRank, ProductCategoryID\nLIMIT 5;",
      "WITH Costs AS (\n SELECT ProductCategoryID, MIN(StandardCost) AS LowCost FROM Product GROUP BY ProductCategoryID\n)\nSELECT ProductCategoryID, LowCost, RANK() OVER (ORDER BY LowCost) AS CostRank FROM Costs\nORDER BY CostRank DESC, ProductCategoryID\nLIMIT 5;",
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

    const rows = number => resultsById[`db-gen912-q${String(number).padStart(2, '0')}-r2`].rows;
    assert.ok(rows(1).every(r => r[1] !== null));
    assert.ok(rows(2).every(r => r[2] > 1000));
    assert.ok(rows(3).every(r => r[0] && r[1]));
    assert.ok(rows(4).every(r => typeof r[0] === 'string' && r[1] <= r[2]));
    assert.ok(rows(5).every(r => r[0] !== null && r[2] >= 5));
    assert.ok(rows(6).every(r => r[1] < 500));
    assert.ok(rows(7).every(r => r[1] > 3));
    assert.equal(rows(8)[0][3], 1);
    assert.ok(rows(9).every(r => r[2] >= 1));
    assert.equal(rows(10)[0][2], 1);
  } finally {
    db.close();
  }

  // Independent solved / flagged / failed-check state between Quiz 12 Bonus & Gen Bonus questions
  const store = createSqlMockTestStorage({ indexedDb: null });
  const mgr = createSqlMockTestStateManager(store);
  mgr.hydrate('uid-bonus-test', await store.load('uid-bonus-test'));
  for (const questionId of ['db-quiz12-q01', 'db-quiz12-q12', 'db-gen912-q04']) {
    mgr.update('uid-bonus-test', { type: 'mark_solved', questionId });
    mgr.update('uid-bonus-test', { type: 'toggle_flag', questionId });
    mgr.update('uid-bonus-test', { type: 'increment_failed_check', questionId });
    const { next } = mgr.update('uid-bonus-test', { type: 'set_draft', questionId, value: 'SELECT 1' });
    assert.equal(next.draftsByQuestion[questionId], 'SELECT 1');
    assert.equal(next.draftsByQuestion[questionId + '-r2'], undefined);
    assert.equal(next.solvedByQuestion[questionId], true);
    assert.equal(next.flaggedByQuestion[questionId], true);
    assert.equal(next.failedChecksByQuestion[questionId], 1);
    assert.equal(next.solvedByQuestion[questionId + '-r2'], undefined);
    assert.equal(next.flaggedByQuestion[questionId + '-r2'], undefined);
    assert.equal(next.failedChecksByQuestion[questionId + '-r2'], undefined);
  }
  mgr.update('uid-bonus-test', { type: 'mark_solved', questionId: 'db-quiz12-q12-r2' });
  mgr.update('uid-bonus-test', { type: 'toggle_flag', questionId: 'db-quiz12-q12-r2' });
  const { next: stateAfter } = mgr.update('uid-bonus-test', {
    type: 'increment_failed_check',
    questionId: 'db-quiz12-q12-r2',
  });
  assert.equal(Boolean(stateAfter.solvedByQuestion['db-quiz12-q12-r2']), true);
  assert.equal(Boolean(stateAfter.flaggedByQuestion['db-quiz12-q12-r2']), true);
  assert.equal(stateAfter.failedChecksByQuestion['db-quiz12-q12-r2'], 1);
  assert.equal(Boolean(stateAfter.solvedByQuestion['db-gen912-q04-r2']), false);
  assert.equal(Boolean(stateAfter.flaggedByQuestion['db-gen912-q04-r2']), false);
  assert.equal(stateAfter.failedChecksByQuestion['db-gen912-q04-r2'] || 0, 0);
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
        assert.equal(q.id, `db-gen912-${n}-q${String(i + 1).padStart(2, '0')}${n <= 3 ? '-r2' : ''}`);
        const { sql } = await loadDatabaseTestAnswer({ examId: set.id, questionId: q.id });
        assert.equal(sql, keys[q.id]);
        assert.ok(!raw.includes(JSON.stringify(sql)) && !q.isBonus && q.orderSensitive);
        for (const text of [q.id, q.promptVn, q.promptEn, sql]) {
          assert.ok(text && !seen.has(normalize(text)), q.id);
          seen.add(normalize(text));
        }
        const expected = q.expectedResultSet;
        assert.equal(q.summary, q.promptVn);
        assert.deepEqual(q.examples[0].rows, expected.rows.slice(0, 5));
        if (!q.id.endsWith('-r2')) assert.ok(expected.rows.length > 1 && expected.rows.length <= 5);
        else assert.equal(expected.rows.length, Number(sql.match(/LIMIT (5|10);$/i)[1]));
        assert.deepEqual(runSqlOnDb(db, sql), expected, q.id);
        const perturbed = addRandomTiePerturbation(sql);
        for (let j = 0; j < 24; j++) assert.deepEqual(runSqlOnDb(db, perturbed), expected, q.id);
        const wrongLogic = wrongLogicKeys?.[q.id];
        assert.ok(wrongLogic && wrongLogic !== sql, `${q.id} missing wrongBusinessLogicSqlByQuestionId`);
        const reversed = sql.replace(/ORDER BY ([\w.]+)( DESC)?(?=[^()]*LIMIT \d+;$)/i,
          (_, column, desc) => `ORDER BY ${column}${desc ? '' : ' DESC'}`);
        for (const wrong of [
          sql.replace(/LIMIT \d+;$/, 'LIMIT 1;'),
          sql.replace(/LIMIT (\d+);$/, 'LIMIT $1 OFFSET 1;'),
          ...(q.id.endsWith('-r2') ? [reversed] : []), wrongLogic,
        ]) {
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
