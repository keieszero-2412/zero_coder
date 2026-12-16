import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { registerSqliteFunctions } from '../../src/utils/sql/sqliteFunctions.js';
import { splitSqlStatements, transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';
import { compareSqlResultSets } from '../../src/utils/sql/sqlResultComparator.js';

const examRawText = readFileSync(new URL('../../src/data/database/mockTest1.json', import.meta.url), 'utf8');
const examData = JSON.parse(examRawText);
const refSqlFixture = JSON.parse(
  readFileSync(new URL('./fixtures/mock-test-1-reference-sql.json', import.meta.url), 'utf8')
);

const MOODLE_NOISE_PATTERNS = [
  /Mark\s+\d+\.\d+\s+out\s+of/i,
  /Passed all tests/i,
  /Flag question/i,
  /\bAnswer:\s*/i,
  /penalty regime/i,
  /XXXXX/,
  /\u05d4\u05d4\u05d4/,
];

function normalizeSql(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

test('Mock Test 1 preserves 1-to-1 structured prompts, verbatim examples (15/15), and ZERO answer/Moodle leakage', () => {
  assert.equal(examData.sourceQuestionCount, 15);
  assert.equal(examData.questions.length, 15);
  assert.equal(examRawText.includes('"referenceSql"'), false, 'Runtime JSON must not contain referenceSql');

  for (let i = 0; i < 15; i++) {
    const q = examData.questions[i];
    assert.equal(q.number, i + 1);
    assert.equal(q.source.file, 'Mock Exam 1 _ FTDS LMS.html');
    assert.equal(q.source.questionNumber, i + 1);
    assert.equal('referenceSql' in q, false, `Q${q.number} must not expose referenceSql`);
    assert.equal('answer' in q, false, `Q${q.number} must not expose answer`);
    assert.equal('solution' in q, false, `Q${q.number} must not expose solution`);
    assert.equal(q.starterCode, '', `Q${q.number} starterCode must be empty`);

    assert.ok(q.promptVn && q.promptVn.length > 20, `Q${q.number} missing clean promptVn`);
    assert.ok(q.promptEn && q.promptEn.length > 20, `Q${q.number} missing clean promptEn`);
    assert.ok(Array.isArray(q.metadataBullets) && q.metadataBullets.length >= 1, `Q${q.number} missing metadataBullets`);
    assert.ok(Array.isArray(q.examples) && q.examples.length >= 1, `Q${q.number} missing extracted examples`);
    assert.ok(q.examples[0].columns.length >= 2 && q.examples[0].rows.length >= 1, `Q${q.number} example table malformed`);
    assert.ok(q.expectedResultSet?.columns?.length >= 2 && q.expectedResultSet?.rows?.length >= 1, `Q${q.number} missing expectedResultSet`);

    const combinedText = `${q.summary}\n${q.promptVn}\n${q.promptEn}\n${q.starterCode}`;
    for (const pattern of MOODLE_NOISE_PATTERNS) {
      assert.equal(pattern.test(combinedText), false, `Q${q.number} leaked Moodle noise matching ${pattern}`);
    }
    assert.equal(/\bSELECT\b[\s\S]*\bFROM\b/i.test(combinedText), false, `Q${q.number} leaked SQL SELECT...FROM in prompt`);

    const refSql = refSqlFixture[q.id];
    if (refSql) {
      assert.equal(
        normalizeSql(combinedText).includes(normalizeSql(refSql)),
        false,
        `Q${q.number} prompt matched reference SQL fixture`
      );
    }
  }
});

test('Mock Test 1 test-only reference SQL fixture (Q1-Q14) passes compareSqlResultSets on adventureworks.sqlite and rejects wrong queries', async () => {
  const sqlite3 = await sqlite3InitModule();
  const rawBuf = readFileSync(new URL('../../.local/sql-dbs/adventureworks.sqlite', import.meta.url));
  const bytes = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
  const p = sqlite3.wasm.allocFromTypedArray(bytes);
  const db = new sqlite3.oo1.DB();
  const rc = sqlite3.capi.sqlite3_deserialize(
    db.pointer,
    'main',
    p,
    bytes.byteLength,
    bytes.byteLength,
    sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE
  );
  assert.equal(rc, 0);
  registerSqliteFunctions(db);

  function execQuery(sql) {
    const transpiled = transpileTsql(sql);
    assert.equal(transpiled.error, null, `Transpile error: ${transpiled.error}`);
    const columns = [];
    const rows = [];
    for (const batch of transpiled.batches) {
      if (!batch.translatedSql) continue;
      for (const stmtSql of splitSqlStatements(batch.translatedSql)) {
        columns.length = 0;
        rows.length = 0;
        db.exec({
          sql: stmtSql,
          rowMode: 'array',
          columnNames: columns,
          callback: (row) => rows.push(row),
        });
      }
    }
    return { columns, rows };
  }

  try {
    let checked = 0;
    for (const q of examData.questions) {
      const refSql = refSqlFixture[q.id];
      if (!refSql) continue;
      const actual = execQuery(refSql);
      const cmp = compareSqlResultSets(actual, q.expectedResultSet, { orderSensitive: q.orderSensitive });
      assert.equal(cmp.pass, true, `Q${q.number} failed self-check: ${cmp.reason}`);
      checked++;
    }
    assert.equal(checked, 14);

    // Negative tests on Q1
    const q1 = examData.questions[0];
    const wrongCol = execQuery("SELECT Name, ListPrice FROM SalesLT.Product WHERE Color = 'Red' AND ListPrice > 1000 ORDER BY ListPrice DESC LIMIT 5;");
    assert.equal(compareSqlResultSets(wrongCol, q1.expectedResultSet, { orderSensitive: true }).pass, false);

    const wrongOrder = execQuery("SELECT Name, Color, ListPrice FROM SalesLT.Product WHERE Color = 'Red' AND ListPrice > 1000 ORDER BY ListPrice ASC LIMIT 5;");
    assert.equal(compareSqlResultSets(wrongOrder, q1.expectedResultSet, { orderSensitive: true }).pass, false);

    const wrongFilter = execQuery("SELECT Name, Color, ListPrice FROM SalesLT.Product WHERE Color = 'Black' AND ListPrice > 1000 ORDER BY ListPrice DESC LIMIT 5;");
    assert.equal(compareSqlResultSets(wrongFilter, q1.expectedResultSet, { orderSensitive: true }).pass, false);
  } finally {
    db.close();
  }
});

const EXPECTED_Q15_SQL =
  "SELECT Name, Color, ListPrice,\n" +
  "       ListPrice - LAG(ListPrice) OVER (PARTITION BY Color ORDER BY ListPrice DESC) AS PriceDrop\n" +
  "FROM SalesLT.Product\n" +
  "WHERE Color IN ('Red', 'Black')\n" +
  "ORDER BY Color, ListPrice DESC\n" +
  "LIMIT 10;";

test('H3: lazy mockTest1Answers module has 15 keys (Q1-Q14 match Moodle fixture 1-to-1, Q15 passes compareSqlResultSets)', async () => {
  const { MOCK_TEST_1_ANSWERS } = await import('../../src/data/database/mockTest1Answers.js');
  const expectedKeys = Array.from({ length: 15 }, (_, i) => `db-mock1-q${String(i + 1).padStart(2, '0')}`);
  assert.deepEqual(Object.keys(MOCK_TEST_1_ANSWERS).sort(), expectedKeys);
  assert.equal(Object.keys(MOCK_TEST_1_ANSWERS).length, 15);

  for (let i = 1; i <= 14; i++) {
    const id = `db-mock1-q${String(i).padStart(2, '0')}`;
    assert.strictEqual(MOCK_TEST_1_ANSWERS[id], refSqlFixture[id], `${id} must match Moodle fixture verbatim`);
  }

  assert.strictEqual(MOCK_TEST_1_ANSWERS['db-mock1-q15'], EXPECTED_Q15_SQL);

  const q15 = examData.questions.find((q) => q.id === 'db-mock1-q15');
  assert.ok(q15, 'mockTest1.json must contain db-mock1-q15');

  const sqlite3 = await sqlite3InitModule();
  const rawBuf = readFileSync(new URL('../../.local/sql-dbs/adventureworks.sqlite', import.meta.url));
  const bytes = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
  const p = sqlite3.wasm.allocFromTypedArray(bytes);
  const db = new sqlite3.oo1.DB();
  try {
    const rc = sqlite3.capi.sqlite3_deserialize(
      db.pointer,
      'main',
      p,
      bytes.byteLength,
      bytes.byteLength,
      sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE
    );
    assert.equal(rc, 0);
    registerSqliteFunctions(db);

    const transpiled = transpileTsql(MOCK_TEST_1_ANSWERS['db-mock1-q15']);
    assert.equal(transpiled.error, null, `Q15 transpile error: ${transpiled.error}`);
    const columns = [];
    const rows = [];
    for (const batch of transpiled.batches) {
      if (!batch.translatedSql) continue;
      for (const stmtSql of splitSqlStatements(batch.translatedSql)) {
        columns.length = 0;
        rows.length = 0;
        db.exec({
          sql: stmtSql,
          rowMode: 'array',
          columnNames: columns,
          callback: (row) => rows.push(row),
        });
      }
    }
    const cmp = compareSqlResultSets({ columns, rows }, q15.expectedResultSet, {
      orderSensitive: Boolean(q15.orderSensitive),
    });
    assert.equal(cmp.pass, true, `Q15 failed compareSqlResultSets: ${cmp.reason}`);
  } finally {
    db.close();
  }
});
