import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { registerSqliteFunctions } from '../../src/utils/sql/sqliteFunctions.js';
import { transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';
import { compareSqlResultSets } from '../../src/utils/sql/sqlResultComparator.js';
import { getShortDatabaseSetLabel } from '../../src/utils/sql/databaseTestLabels.js';
import { loadDatabaseTestAnswer } from '../../src/utils/sql/databaseAnswerLoaders.js';

import { buildLearningSystemPrompt, detectPromptLeaks } from '../../src/config/aiService.js';
import { buildSqlAiContext } from '../../src/utils/sql/sqlUiHelpers.js';
import {
  createSqlMockTestStateManager, createSqlMockTestStorage, getSqlMockHelpUnlockState,
} from '../../src/utils/sql/sqlMockTestStore.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const examId = 'database-test-1';
const counts = [20, 67, 23, 296, 296, 296, 1, 296, 10, 847];

test('Test 1 is a separate bilingual exam with per-question databases and lazy answers', async () => {
  assert.equal(getShortDatabaseSetLabel(examId, ''), 'Test 1');
  const raw = read('../../src/data/database/test1.json');
  const exam = JSON.parse(raw);
  const keys = JSON.parse(read('./fixtures/test-1-reference-sql.json')).referenceSqlByQuestionId;
  assert.equal(exam.id, examId);
  assert.equal(exam.questions.length, counts.length);
  assert.equal(Object.keys(keys).length, counts.length);
  assert.equal(read('../../src/components/database/DatabaseTestsView.jsx').includes("import('../../data/database/test1.json')"), true);
  for (const [i, q] of exam.questions.entries()) {
    assert.equal(q.id, `db-test1-q${String(i + 1).padStart(2, '0')}`);
    assert.equal(q.databaseId, [3, 10].includes(i + 1) ? 'adventureworks' : 'adventureworksdw2019');
    assert.ok(q.orderSensitive && q.promptEn && q.promptVn && !q.isBonus);
    assert.equal(q.summary, q.promptVn);
    assert.equal(q.expectedResultSet.rows.length, counts[i]);
    const answer = await loadDatabaseTestAnswer({ examId, questionId: q.id });
    assert.equal(answer.missing, false);
    assert.equal(answer.sql, keys[q.id]);
    assert.ok(!raw.includes(JSON.stringify(answer.sql)));
    assert.equal((await loadDatabaseTestAnswer({ examId: 'database-mock-test-1', questionId: q.id })).missing, true);
  }
  assert.match(exam.questions[0].promptEn, /EmployeeKey DESC.*FirstName DESC.*EmployeeKey ASC/);
  assert.match(exam.questions[7].promptEn, /2025-06-08.*ignore it/i);
});

test('Test 1 grades the complete result on the selected SQLite dataset', async () => {
  const exam = JSON.parse(read('../../src/data/database/test1.json'));
  const manifest = JSON.parse(read('../../.local/sql-dbs/manifest.json'));
  const sqlite = await sqlite3InitModule();
  for (const id of new Set(exam.questions.map(q => q.databaseId))) {
    const entry = manifest.databases.find(d => d.id === id);
    const bytes = readFileSync(new URL('../../.local/sql-dbs/' + entry.filename, import.meta.url));
    const db = new sqlite.oo1.DB();
    try {
      const api = sqlite.capi;
      assert.equal(api.sqlite3_deserialize(db.pointer, 'main', sqlite.wasm.allocFromTypedArray(new Uint8Array(bytes)),
        bytes.length, bytes.length, api.SQLITE_DESERIALIZE_FREEONCLOSE | api.SQLITE_DESERIALIZE_READONLY), 0);
      registerSqliteFunctions(db);
      const run = sql => {
        const tr = transpileTsql(sql, { manifestEntry: entry, strictUnsupported: true });
        assert.ok(!tr.error, tr.error);
        const rows = [], columns = [];
        db.exec({ sql: tr.batches[0].translatedSql, rowMode: 'array', columnNames: columns, callback: row => rows.push([...row]) });
        return { rows, columns };
      };
      for (const q of exam.questions.filter(item => item.databaseId === id)) {
        const { sql } = await loadDatabaseTestAnswer({ examId, questionId: q.id });
        const check = query => compareSqlResultSets(run(query), q.expectedResultSet, { orderSensitive: true }).pass;
        assert.ok(check(sql), q.id);
        // Perturb both the inner LIMIT and the final ordering for Q1.
        const perturbed = sql.replace(/ORDER BY [^;]+?(?=\s+LIMIT \d+|;)/gi, '$&, random()');
        if (q.number !== 7) {
          assert.equal(perturbed.match(/random\(\)/g).length, q.number === 1 ? 2 : 1);
          for (let trial = 1; trial <= 24; trial++) {
            assert.ok(check(perturbed), q.id + ' tie check ' + trial);
          }
        }
        const wrong = [
          ['EmployeeKey DESC', 'EmployeeKey ASC'], ['COUNT(DISTINCT EmployeeKey)', 'COUNT(MiddleName)'],
          ['< 1000', '>= 1000'], ['MiddleName', 'LastName'], ['2025-06-08', '2024-06-08'],
          ['HireDate, 6', 'BirthDate, 6'], ['AVG(Age)', 'MAX(Age)'],
          ["'2025-06-08'", "COALESCE(EndDate, '2025-06-08')"],
          ['COUNT(DISTINCT f.SalesOrderNumber)', 'COUNT(*)'], ['LEFT JOIN', 'JOIN'],
        ][q.number - 1];
        assert.equal(check(sql.replaceAll(...wrong)), false, q.id);
        const limit = sql.match(/LIMIT \d+;$/)?.[0];
        const second = q.number === 7
          ? sql.replace('AVG(Age)', 'MIN(Age)')
          : sql.slice(0, sql.lastIndexOf('ORDER BY')) + 'ORDER BY 1 DESC, 2 DESC' +
            (limit ? ' ' + limit : ';');
        assert.notEqual(second, sql);
        assert.equal(check(second), false, q.id);
      }
    } finally {
      db.close();
    }
  }
  const rows = n => exam.questions[n - 1].expectedResultSet.rows;
  assert.deepEqual(rows(1).map(r => r[0]).sort((a,b) => a-b), Array.from({ length: 20 }, (_, i) => 277 + i));
  assert.equal(rows(7)[0][0], 47.33);
  assert.deepEqual(rows(8).find(r => r[0] === 4), [4, '2007-07-05', '2009-12-28', 17]);
  assert.deepEqual(rows(9)[0].slice(2), [13295.38, 5, 2659.08]);
  assert.equal(rows(10).filter(r => r[2] === null && r[3] === null).length, 815);
});

test('Test 1: Hint at one failure, Show Answer at three, saved progress isolated by question and UID', async () => {
  const store = createSqlMockTestStorage({ indexedDb: null });
  const state = createSqlMockTestStateManager(store);
  const uid = 'test1-user';
  state.hydrate(uid, await store.load(uid));
  for (const questionId of ['db-test1-q09', 'db-test1-q10']) {
    const update = async (type, value) => {
      const { next, savePromise } = state.update(uid, { type, questionId, value });
      await savePromise;
      return next;
    };
    for (let attempt = 0; attempt <= 3; attempt++) {
      const saved = await store.load(uid);
      assert.equal(saved.failedChecksByQuestion[questionId] || 0, attempt);
      assert.deepEqual(getSqlMockHelpUnlockState(attempt), {
        showHintBlock: attempt >= 1, showAnswerButton: attempt >= 3,
      });
      if (attempt < 3) await update('increment_failed_check');
    }
    const { sql } = await loadDatabaseTestAnswer({ examId, questionId });
    assert.ok(sql);
    assert.equal((await store.load(uid)).solvedByQuestion[questionId], undefined);
    await update('set_draft', sql);
    await update('mark_solved');
    const restored = createSqlMockTestStateManager(store).hydrate(uid, await store.load(uid));
    assert.equal(restored.solvedByQuestion[questionId], true);
    assert.equal(restored.draftsByQuestion[questionId], sql);
    assert.equal(restored.failedChecksByQuestion[questionId], 3);
    assert.equal(restored.solvedByQuestion['db-mock1-q01'], undefined);
    assert.equal((await store.load('other-user')).draftsByQuestion[questionId], undefined);
  }
});

test('Test 1 anti-leak: no reference SQL in the index, question data or AI prompts', () => {
  const exam = JSON.parse(read('../../src/data/database/test1.json'));
  const catalog = JSON.parse(read('../../.local/sql-dbs/manifest.json'));
  const refs = Object.values(JSON.parse(read('./fixtures/test-1-reference-sql.json')).referenceSqlByQuestionId);
  const check = text => detectPromptLeaks(text, refs);
  assert.equal(refs.length, 10);
  for (const ref of refs) assert.ok(check(ref.toUpperCase()).leaked);
  for (const name of ['test1', 'testsIndex']) {
    const data = JSON.parse(read('../../src/data/database/' + name + '.json'));
    JSON.stringify(data, (key, value) => {
      assert.ok(!['referenceSql', 'answerSql'].includes(key));
      if (typeof value === 'string' && value.length > 50) assert.equal(check(value).leaked, false);
      return value;
    });
  }
  for (const q of exam.questions) {
    const context = buildSqlAiContext({
      activeDbId: q.databaseId, activeDbEntry: catalog.databases.find(d => d.id === q.databaseId),
      activeSql: 'SELECT 1;', lastError: 'Column mismatch',
    });
    const prompt = buildLearningSystemPrompt({
      course: 'database', mode: 'test', notebookTitle: examId + ' · ' + q.id,
      cellCode: context.contextText, outputText: context.errorText,
      contextLabel: 'Test 1 · Q' + q.number,
      questionPrompt: [q.title, '[VN] ' + q.promptVn, '[EN] ' + q.promptEn].join('\n'),
    });
    assert.ok(prompt.includes('ANTI-SPOILER TEST MODE RULES'));
    assert.equal(check(prompt).leaked, false, q.id);
  }
});
