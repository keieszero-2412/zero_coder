import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadDatabaseTestAnswer } from '../../src/utils/sql/databaseAnswerLoaders.js';
import { compareSqlResultSequence } from '../../src/utils/sql/sqlResultComparator.js';

const read = (path) => readFileSync(new URL(path, import.meta.url));
const raw = read('../../src/data/database/finalExercises.json').toString();
const exercise = JSON.parse(raw).sets[1];
const manifest = JSON.parse(read('../../.local/sql-dbs/manifest.json'));
const counts = [
  [55], [1314, 1], [18], [77], [10, 695, 10], [36], [1], [5], [12, 3], [10],
  [5], [9], [17], [11], [29], [17], [6], [8], [14], [4], [80, 46, 1], [60, 1],
  [8, 8], [32, 1], [17, 4], [14], [22, 27], [8, 8], [12, 2], [6865],
];
const faultyEdits = [
  ['> 1000', '> 99999'], ['>= 100000', '>= 999999'], ["'%Frame%'", "'%nonexistent%'"],
  ["Color = 'NA' OR", "Color = 'NA' AND"], ['SalesRank <= 10', 'SalesRank < 1'],
  ['> 150', '> 99999'], ['COUNT(DISTINCT SalesOrderNumber)', 'COUNT(SalesOrderNumber)'],
  ['ORDER BY OrderYear', 'ORDER BY OrderYear DESC'], ['TOP (3)', 'TOP (2)'],
  ['AVG(YearlyIncome)', 'MIN(YearlyIncome)'], ["'0-1 Miles' THEN 1", "'0-1 Miles' THEN 6"],
  ['MAX(ListPrice) - MIN(ListPrice)', 'MAX(ListPrice) + MIN(ListPrice)'],
  ['COUNT(DISTINCT ResellerKey)', 'COUNT(ResellerKey)'], ['PromotionKey <> 1', 'PromotionKey = 1'],
  ['> 10000', '> 99999999'], ['< 40', '< -999'], ['YearOpened <= 2000', 'YearOpened <= 1800'],
  ['>= 5', '>= 5000'], ['SUM(UnitsOut) > SUM(UnitsIn)', 'SUM(UnitsOut) < SUM(UnitsIn)'],
  ['>= 1000', '>= 9999999'], ["'%Cycle%'", "'%nonexistent%'"], ["'BK-%'", "'NONEXISTENT%'"],
  ['>= 10', '>= 999'], ['ORDER BY TotalDue DESC', 'ORDER BY TotalDue ASC'],
  ['>= 30', '>= 9999999'], ['CurrentFlag = 1', 'CurrentFlag = 2'],
  ['ScenarioKey = 2', 'ScenarioKey = 1'], ['> 10', '> 999999'],
  ['DATEADD(MONTH, 6', 'DATEADD(MONTH, 0'], ['>= 2', '>= 3'],
];

test('Exercise 2: all 30 answers pass full-dataset worker grading and reject wrong SQL', async (t) => {
  const wasm = fileURLToPath(new URL(import.meta.resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm')));
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== '@sqlite.org/sqlite-wasm/sqlite3.wasm?url') return nextResolve(specifier, context);
      const asset = 'export default ' + JSON.stringify(wasm);
      return { url: 'data:text/javascript,' + encodeURIComponent(asset), shortCircuit: true };
    },
  });
  t.after(() => hooks.deregister());
  let reply;
  globalThis.self = { postMessage: (message) => { reply = message; } };
  t.after(() => { delete globalThis.self; });
  await import('../../src/utils/sql/sql.worker.js');
  const send = async (type, payload) => {
    reply = null;
    await self.onmessage({ data: { id: 1, type, payload } });
    assert.ok(reply?.ok, reply?.error);
    assert.notEqual(reply.data.ok, false, reply.data.error);
    return reply.data;
  };
  const execute = async (sql, maxRows) => (await send('EXECUTE', { sql, maxRows })).resultSets;
  const grade = (question, results) => compareSqlResultSequence(results, question.expectedResultSets);
  const index = JSON.parse(read('../../src/data/database/testsIndex.json'));
  const indexedExercise = index.final.find(({ id }) => id === exercise.id);
  assert.equal(indexedExercise.questions.filter((q) => q.mode !== 'practice').length, 30);

  let loaded;
  for (const [index, question] of exercise.questions.entries()) {
    const expectedDbId = index < 20 ? 'adventureworksdw2019' : index < 25 ? 'adventureworks' : 'adventureworksdw2020';
    assert.equal(question.databaseId, expectedDbId);
    assert.equal(question.mode, undefined);
    assert.equal(question.keyStatus, 'verified-key');
    if (loaded !== expectedDbId) {
      const entry = manifest.databases.find(({ id }) => id === expectedDbId);
      const bytes = read(`../../.local/sql-dbs/${entry.filename}`);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256.toLowerCase());
      await send('LOAD_DATASET', { bytes: new Uint8Array(bytes), manifestEntry: entry });
      loaded = expectedDbId;
    }
    const { sql, missing } = await loadDatabaseTestAnswer({ examId: exercise.id, questionId: question.id });
    assert.equal(missing, false);
    assert.equal(raw.includes(JSON.stringify(sql).slice(1, -1)), false);
    const maxRows = Math.max(1000, Math.max(...counts[index]) + 1);
    const result = await execute(sql, maxRows);
    assert.deepEqual(result.map(({ rows }) => rows.length), counts[index], question.id);
    assert.deepEqual(question.examples.map(({ rows }) => rows), result.map(({ rows }) => rows.slice(0, 5)));
    assert.equal(grade(question, result).pass, true, question.id);
    const quotedIdentifiers = sql.replace(/\b(dbo|SalesLT)\.(\w+)/g, '[$1].[$2]');
    assert.notEqual(quotedIdentifiers, sql);
    assert.equal(grade(question, await execute(quotedIdentifiers, maxRows)).pass, true, question.id);

    const [from, to] = faultyEdits[index];
    assert.ok(sql.includes(from), question.id);
    const wrong = await execute(sql.replace(from, to), maxRows);
    assert.equal(grade(question, wrong).pass, false, question.id);
    const extraSet = await execute(sql + '\nSELECT 1 AS Unexpected;', maxRows);
    assert.equal(grade(question, extraSet).pass, false, question.id);
    if (counts[index][0] > 1000) {
      const defaultRun = await execute(sql);
      assert.equal(defaultRun[0].rows.length, 1000);
      assert.equal(defaultRun[0].truncated, true);
    }
  }

  const q5 = exercise.questions[4];
  const [first, tied, second] = q5.expectedResultSets.map(({ rows }) => rows);
  assert.deepEqual(tied.slice(0, 10), first);
  assert.deepEqual(tied.slice(10, 20), second);
  assert.ok(tied.every((row) => row[7] >= first.at(-1)[7]));
  assert.equal(first.at(-1)[7], tied.at(-1)[7]);
  const q30 = exercise.questions.at(-1);
  const { sql } = await loadDatabaseTestAnswer({ examId: exercise.id, questionId: q30.id });
  const body = sql.replace(/\s+ORDER BY Monetary DESC, Recency ASC, CustomerKey;$/, '');
  const extra = await execute(`WITH Scores AS (${body})
SELECT * FROM Scores UNION ALL SELECT * FROM Scores WHERE CustomerKey = (SELECT MIN(CustomerKey) FROM Scores)
ORDER BY Monetary DESC, Recency ASC, CustomerKey;`, 6866);
  assert.equal(extra[0].rows.length, 6866);
  assert.match(grade(q30, extra).reason, /got 6866 row\(s\), expected 6865/);
});
