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

test('Lecture 11 grades ten approved questions including Promotion + Bikes', async (t) => {
  const indexed = testIndex.final.find(({ id }) => id === 'database-lecture-11-exercises');
  assert.equal(indexed?.questions.length, 10);
  const raw = read('../../src/data/database/lecture11Exercises.json').toString();
  const exercise = JSON.parse(raw);
  assert.deepEqual(exercise.questions.map((q) => q.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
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

  const errors = new Map([
    [1, ['h.TotalDue', 'h.Freight']],
    [2, ["AddressType = 'Main Office'", "AddressType = 'Shipping'"]],
    [3, ['LEFT JOIN', 'INNER JOIN']],
    [4, ['NOT EXISTS', 'EXISTS']],
    [5, ['IN (2, 5)', 'IN (5)']],
    [6, ["= 'Promotion'", "= 'Marketing'"]],
    [7, ['LEFT JOIN', 'INNER JOIN']],
    [8, ['NOT EXISTS', 'EXISTS']],
    [9, ["ScenarioName = 'Actual'", "ScenarioName = 'Budget'"]],
    [10, ["ELSE N'40 and over'", "ELSE N'Over 40'"]],
  ]);
  const counts = new Map([[1,32],[2,32],[3,847],[4,440],[5,1032],[6,3515],[7,7],[8,9],[9,1150],[10,1662]]);
  for (const dbId of ['adventureworks', 'adventureworksdw2019']) {
    const entry = manifest.databases.find(({ id }) => id === dbId);
    const bytes = read(`../../.local/sql-dbs/${entry.filename}`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256.toLowerCase());
    await request('LOAD_DATASET', { bytes: new Uint8Array(bytes), manifestEntry: entry });
    for (const q of exercise.questions.filter((item) => item.databaseId === dbId)) {
      const sourceNumber = q.source.questionNumber;
      const { sql, missing } = await loadDatabaseTestAnswer({ examId: exercise.id, questionId: q.id });
      assert.equal(missing, false, q.id);
      assert.ok(q.promptVn && q.promptEn);
      assert.ok(!raw.includes(JSON.stringify(sql).slice(1, -1)), q.id);
      const maxRows = Math.max(1000, q.expectedResultSets[0].rows.length + 1);
      const grade = (results) => compareSqlResultSequence(results, q.expectedResultSets);
      const actual = await run(sql, maxRows);
      assert.ok(actual[0].rows.length > 0 && !actual[0].truncated, q.id);
      assert.equal(actual[0].rows.length, counts.get(sourceNumber), q.id);
      assert.deepEqual(q.examples[0].rows, actual[0].rows.slice(0, 5));
      assert.equal(grade(actual).pass, true, q.id);
      assert.equal(grade(await run(sql.replace(/\b(dbo|SalesLT)\.(\w+)/g, '[$1].[$2]'), maxRows)).pass, true, q.id);
      const [from, to] = errors.get(sourceNumber);
      assert.ok(sql.includes(from), q.id);
      assert.equal(grade(await run(sql.replace(from, to), maxRows)).pass, false, q.id);
      assert.equal(grade(await run(sql + '\nSELECT 1 AS Unexpected;', maxRows)).pass, false, q.id);
      if (sourceNumber === 3) {
        const firstMissing = actual[0].rows.findIndex((row) => row[3] === null);
        assert.ok(firstMissing > 0);
        assert.ok(actual[0].rows.slice(firstMissing).every((row) => row[3] === null && row[4] === null));
      }
      if (sourceNumber === 6) {
        assert.match(q.promptVn, /đề gốc dùng Marketing nhưng trả 0 dòng trên DW2019 gốc/);
        assert.equal((await run(sql))[0].truncated, true);
      }
      if (sourceNumber === 10) {
        assert.equal((await run(sql))[0].truncated, true);
        const labels = ['Under 10', '10–19', '20–29', '30–39', '40 and over'];
        for (const [, , , amount, label] of actual[0].rows) {
          assert.equal(label, labels[Math.min(Math.floor(amount / 10), 4)]);
        }
      }
    }
  }
});
