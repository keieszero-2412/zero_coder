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
const exercise = JSON.parse(raw).sets[2];
const manifest = JSON.parse(read('../../.local/sql-dbs/manifest.json'));
const counts = [[20], [67], [32], [32], [32], [65], [1], [158], [3], [14], [1059], [296, 6]];
const mutations = [
  ['TOP (20)', 'TOP (19)'], ['DISTINCT Title', 'Title'], ['TaxAmt * 100.0', 'Freight * 100.0'],
  ['SUM(Freight)', 'SUM(TaxAmt)'], ['AVG(SubTotal)', 'AVG(Freight)'],
  ['UNION ALL\n  SELECT NULL', 'UNION ALL\n  SELECT 0'], ['SUM(TotalDue)', 'SUM(SubTotal)'],
  ['IN (1, 3, 5)', 'IN (2, 4, 6)'], ['<= 2012', '<= 2011'], ['> 10000', '> 9999999'],
  ["LIKE 'L%'", "LIKE 'Z%'"], ["SUBSTRING(FirstName, 8, 1)", "SUBSTRING(FirstName, 7, 1)"],
];

test('Exercise 3: twelve questions grade on the real SQL worker and preserve the rollup and two-part age contract', async (t) => {
  assert.equal(exercise.questions.length, 12);
  assert.ok(exercise.questions.every((q) => q.mode !== 'practice' && q.keyStatus === 'verified-key'));
  const testIndex = JSON.parse(read('../../src/data/database/testsIndex.json'));
  const finalQuestions = testIndex.final.filter(({ sourceKey }) => sourceKey !== 'lecture10Exercises.json').flatMap(({ questions }) => questions);
  assert.equal(finalQuestions.length, 179);
  assert.ok(finalQuestions.every((q) => q.mode !== 'practice' && q.graded !== false && q.status !== 'inactive'));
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

  for (const id of ['adventureworks', 'adventureworksdw2019']) {
    const entry = manifest.databases.find((db) => db.id === id);
    const bytes = read(`../../.local/sql-dbs/${entry.filename}`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256.toLowerCase());
    await request('LOAD_DATASET', { bytes: new Uint8Array(bytes), manifestEntry: entry });
    for (const q of exercise.questions.filter((item) => item.databaseId === id)) {
      const i = q.number - 1;
      const { sql, missing } = await loadDatabaseTestAnswer({ examId: exercise.id, questionId: q.id });
      assert.equal(missing, false, q.id);
      assert.ok(q.promptVn && q.promptEn);
      assert.equal(raw.includes(JSON.stringify(sql).slice(1, -1)), false, q.id);
      const maxRows = Math.max(1000, Math.max(...counts[i]) + 1);
      const grade = (results) => compareSqlResultSequence(results, q.expectedResultSets);
      const result = await run(sql, maxRows);
      assert.deepEqual(result.map(({ rows }) => rows.length), counts[i], q.id);
      assert.deepEqual(q.examples.map(({ rows }) => rows), result.map(({ rows }) => rows.slice(0, 5)));
      assert.equal(grade(result).pass, true, q.id);
      assert.equal(grade(await run(sql.replace(/\b(dbo|SalesLT)\.(\w+)/g, '[$1].[$2]'), maxRows)).pass, true, q.id);
      const [from, to] = mutations[i];
      assert.ok(sql.includes(from), q.id);
      assert.equal(grade(await run(sql.replace(from, to), maxRows)).pass, false, q.id);
      assert.equal(grade(await run(sql + '\nSELECT 0 AS ExtraResult;', maxRows)).pass, false, q.id);

      if (q.number === 1) {
        const reversedTies = await run(sql.replace('EmployeeKey ASC', 'EmployeeKey DESC'));
        assert.equal(grade(reversedTies).pass, false);
      } else if (q.number === 6) {
        const rows = result[0].rows;
        const detail = rows.filter(([order, customer]) => order !== null && customer !== null);
        const subtotal = rows.filter(([order, customer]) => order !== null && customer === null);
        assert.equal(detail.length, 32);
        assert.deepEqual(subtotal, detail.map(([order, , value]) => [order, null, value]));
        assert.deepEqual(rows.at(-1).slice(0, 2), [null, null]);
        assert.ok(Math.abs(rows.at(-1)[2] - detail.reduce((total, row) => total + row[2], 0)) < 1e-6);
        assert.match(sql, /SQL Server[\s\S]+ROLLUP \(SalesOrderID, CustomerID\)/);
      } else if (q.number === 11) {
        assert.equal((await run(sql))[0].truncated, true);
      } else if (q.number === 12) {
        assert.equal(grade(result.slice(0, 1)).pass, false);
        assert.equal(grade([...result].reverse()).pass, false);
        assert.ok(result[0].rows.every((row) => row[1] === row[2] && row[4] >= row[3]));
        const [reference] = await run("SELECT EmployeeKey, BirthDate, HireDate, LoginID FROM dbo.DimEmployee ORDER BY EmployeeKey;");
        const age = (birth, on) => Number(on.slice(0, 4)) - Number(birth.slice(0, 4))
          - Number(on.slice(5, 10) < birth.slice(5, 10));
        for (const [i, [key, birth, hire, login]] of reference.rows.entries()) {
          assert.equal(result[0].rows[i][0], key);
          assert.deepEqual(result[0].rows[i].slice(3), [age(birth, hire), age(birth, '2025-06-08'), login.split('\\').at(-1)]);
        }
      }
    }
  }
});
