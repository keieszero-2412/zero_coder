import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadDatabaseTestAnswer } from '../../src/utils/sql/databaseAnswerLoaders.js';
import { compareSqlResultSequence } from '../../src/utils/sql/sqlResultComparator.js';

const read = (path) => readFileSync(new URL(path, import.meta.url));
const testIndex = JSON.parse(read('../../src/data/database/testsIndex.json'));
const manifest = JSON.parse(read('../../.local/sql-dbs/manifest.json'));

test('Lecture 10 grades the eleven source questions on DW2019', async (t) => {
  const indexed = testIndex.final.find(({ id }) => id === 'database-lecture-10-exercises');
  assert.equal(indexed?.questions.length, 11);
  const raw = read('../../src/data/database/lecture10Exercises.json').toString();
  const exercise = JSON.parse(raw);
  const wasm = fileURLToPath(new URL(import.meta.resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm')));
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== '@sqlite.org/sqlite-wasm/sqlite3.wasm?url') return nextResolve(specifier, context);
      return {
        url: 'data:text/javascript,' + encodeURIComponent('export default ' + JSON.stringify(wasm)),
        shortCircuit: true,
      };
    },
  });
  t.after(() => hooks.deregister());
  let response;
  globalThis.self = { postMessage: (message) => { response = message; } };
  t.after(() => { delete globalThis.self; });
  await import('../../src/utils/sql/sql.worker.js');
  const request = async (type, payload) => {
    response = null;
    await self.onmessage({ data: { id: 1, type, payload } });
    assert.ok(response?.ok, response?.error);
    assert.notEqual(response.data.ok, false, response.data.error);
    return response.data;
  };
  const run = async (sql, maxRows) => (await request('EXECUTE', { sql, maxRows })).resultSets;

  const entry = manifest.databases.find(({ id }) => id === 'adventureworksdw2019');
  const bytes = read(`../../.local/sql-dbs/${entry.filename}`);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256.toLowerCase());
  await request('LOAD_DATASET', { bytes: new Uint8Array(bytes), manifestEntry: entry });

  const mutations = [
    ['BaseRate * VacationHours', 'BaseRate + VacationHours'],
    ['ProductStandardCost + DiscountAmount', 'ProductStandardCost + UnitPrice'],
    ['UnitsBalance + UnitsIn - UnitsOut', 'UnitsBalance + UnitsIn + UnitsOut'],
    ['SELECT DISTINCT', 'SELECT'],
    ['COUNT(*) * 0.1', 'COUNT(*) * 0.05'],
    ["'Research and Development Engineer'", "'Research and Development Manager'"],
    ['VacationHours > 10', 'VacationHours > 1000'],
    ["ShipDate < '2012-01-01'", "ShipDate < '2011-01-01'"],
    ["GLOB 'BK-[^T]*", "GLOB 'BK-[T]*"],
    ["Color = 'Red'", "Color = 'Silver'"],
    ["Color = 'Red'", "Color = 'Silver'"],
  ];
  const counts = [296, 1662, 606, 587, 40, 2, 258, 2164, 70, 63, 4949];
  assert.deepEqual(exercise.questions.map((q) => q.id), indexed.questions.map((q) => q.id));
  for (const [i, q] of exercise.questions.entries()) {
    assert.equal(q.databaseId, entry.id);
    assert.equal(q.keyStatus, 'verified-key');
    assert.ok(q.promptVn && q.promptEn);
    const { sql, missing } = await loadDatabaseTestAnswer({ examId: exercise.id, questionId: q.id });
    assert.equal(missing, false, q.id);
    assert.equal(raw.includes(JSON.stringify(sql).slice(1, -1)), false);
    const maxRows = Math.max(1000, q.expectedResultSets[0].rows.length + 1);
    const grade = (results) => compareSqlResultSequence(results, q.expectedResultSets);
    const actual = await run(sql, maxRows);
    assert.ok(actual[0].rows.length > 0 && !actual[0].truncated, q.id);
    assert.equal(actual[0].rows.length, counts[i], q.id);
    assert.deepEqual(q.examples[0].rows, actual[0].rows.slice(0, 5));
    assert.equal(grade(actual).pass, true, q.id);
    assert.equal(grade(await run(sql.replace(/dbo\.(\w+)/g, '[dbo].[$1]'), maxRows)).pass, true, q.id);
    const [from, to] = mutations[i];
    assert.ok(sql.includes(from), q.id);
    assert.equal(grade(await run(sql.replace(from, to), maxRows)).pass, false, q.id);
    assert.equal(grade(await run(sql + '\nSELECT 1 AS Unexpected;', maxRows)).pass, false, q.id);

    if (q.number === 5) {
      const [priced] = await run('SELECT ProductKey, EnglishProductName, ListPrice FROM dbo.DimProduct WHERE ListPrice IS NOT NULL;');
      assert.equal(priced.rows.length, 395);
      const independent = priced.rows.sort((a, b) => b[2] - a[2] || a[0] - b[0])
        .slice(0, Math.ceil(priced.rows.length / 10)).map((row) => [row[1]]);
      assert.deepEqual(actual[0].rows, independent);
      assert.match(q.promptEn, /NULL.*round up.*ProductKey/i);
      assert.match(q.promptVn, /NULL.*làm tròn lên.*ProductKey/i);
    }
    if (q.number === 11) {
      const [preview] = await run(sql);
      assert.equal(preview.rows.length, 1000);
      assert.equal(preview.truncated, true);
      assert.equal(grade([preview]).pass, false);
    }
  }
});
