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

test('Lecture 12 grades the twelve approved exercises on LT and DW2019', async (t) => {
  const indexed = testIndex.final.find(({ id }) => id === 'database-lecture-12-exercises');
  assert.equal(indexed?.questions.length, 12);
  const raw = read('../../src/data/database/lecture12Exercises.json').toString();
  const exercise = JSON.parse(raw);
  assert.deepEqual(exercise.questions.map((q) => q.id), indexed.questions.map((q) => q.id));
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

  const mutations = [
    ['SELECT DISTINCT', 'SELECT'],
    ['COUNT(*) * 0.1', 'COUNT(*) * 0.2'],
    ['ProductModelID = 1', 'ProductModelID = -1'],
    ["Size IN ('S', 'M')", "Size IN ('XL')"],
    ["LIKE 'BK-%'", "LIKE 'ZZ-%'"],
    ["GLOB 'BK-[^R]*", "GLOB 'BK-[R]*"],
    ['COUNT(DISTINCT f.SalesOrderNumber)', 'COUNT(f.SalesOrderNumber)'],
    ["THEN 'Basic'", "THEN 'Other'"],
    ["'Reseller' AS SalesType", "'Other' AS SalesType"],
    ["g.City = 'London'", "g.City = 'Nonexistent'"],
    ['SUM(Reseller_SalesAmount)', 'SUM(Internet_SalesAmount)'],
    ['SalesAmountRankCountry <= 5', 'SalesAmountRankCountry <= 4'],
  ];
  const counts = [272, 20, 3, 12, 97, 54, 3523, 7, 1333, 182, 38, 133];
  for (const dbId of ['adventureworks', 'adventureworksdw2019']) {
    const entry = manifest.databases.find(({ id }) => id === dbId);
    const bytes = read(`../../.local/sql-dbs/${entry.filename}`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256.toLowerCase());
    await request('LOAD_DATASET', { bytes: new Uint8Array(bytes), manifestEntry: entry });
    for (const q of exercise.questions.filter((item) => item.databaseId === dbId)) {
      const { sql, missing } = await loadDatabaseTestAnswer({ examId: exercise.id, questionId: q.id });
      assert.equal(missing, false, q.id);
      assert.ok(q.promptVn && q.promptEn);
      assert.ok(!raw.includes(JSON.stringify(sql).slice(1, -1)), q.id);
      const maxRows = Math.max(1000, q.expectedResultSets[0].rows.length + 1);
      const grade = (results) => compareSqlResultSequence(results, q.expectedResultSets);
      const actual = await run(sql, maxRows);
      assert.ok(actual[0].rows.length > 0 && !actual[0].truncated, q.id);
      assert.equal(actual[0].rows.length, counts[q.number - 1], q.id);
      assert.deepEqual(q.examples[0].rows, actual[0].rows.slice(0, 5));
      assert.equal(grade(actual).pass, true, q.id);
      assert.equal(grade(await run(sql.replace(/\b(dbo|SalesLT)\.(\w+)/g, '[$1].[$2]'), maxRows)).pass, true, q.id);
      const [from, to] = mutations[q.number - 1];
      assert.ok(sql.includes(from), q.id);
      assert.equal(grade(await run(sql.replace(from, to), maxRows)).pass, false, q.id);
      assert.equal(grade(await run(sql + '\nSELECT 1 AS Unexpected;', maxRows)).pass, false, q.id);
      if (q.number === 2) {
        const [weighted] = await run('SELECT ProductID, Name, Weight FROM SalesLT.Product WHERE Weight IS NOT NULL;');
        assert.equal(weighted.rows.length, 198);
        const ranked = weighted.rows.sort((a, b) => b[2] - a[2] || a[0] - b[0]).slice(0, 20).map((row) => [row[1]]);
        assert.deepEqual(actual[0].rows, ranked);
        assert.match(q.promptVn, /NULL.*làm tròn lên.*ProductID/i);
      } else if (q.number === 9) {
        assert.equal(actual[0].rows.filter((row) => row[4] === 'Internet').length, 221);
        assert.equal(actual[0].rows.filter((row) => row[4] === 'Reseller').length, 1112);
      } else if (q.number === 11) {
        assert.ok(actual[0].rows.some((row) => row[2] === 0 || row[3] === 0));
        for (const [index, table] of [[2, 'FactInternetSales'], [3, 'FactResellerSales']]) {
          const [total] = await run(`SELECT SUM(SalesAmount) AS Total FROM dbo.${table};`);
          const monthlyTotal = actual[0].rows.reduce((sum, row) => sum + row[index], 0);
          assert.ok(Math.abs(monthlyTotal - total.rows[0][0]) < 1e-5);
        }
        assert.equal(new Set(actual[0].rows.map((row) => `${row[1]}-${row[0]}`)).size, actual[0].rows.length);
      } else if (q.number === 12) {
        const ranks = new Map();
        const [allCities] = await run(`
SELECT YEAR(f.OrderDate) AS SalesYear, g.EnglishCountryRegionName AS Country,
       g.City, SUM(f.SalesAmount) AS InternetSalesAmount
FROM dbo.FactInternetSales AS f
JOIN dbo.DimCustomer AS c ON c.CustomerKey = f.CustomerKey
JOIN dbo.DimGeography AS g ON g.GeographyKey = c.GeographyKey
GROUP BY YEAR(f.OrderDate), g.EnglishCountryRegionName, g.City;`, 10000);
        assert.equal(allCities.truncated, false);
        const unranked = new Map();
        for (const row of allCities.rows) {
          const key = `${row[0]}-${row[1]}`;
          if (!unranked.has(key)) unranked.set(key, []);
          unranked.get(key).push(row);
        }
        for (const group of unranked.values()) {
          group.sort((a, b) => b[3] - a[3] || Buffer.compare(Buffer.from(a[2]), Buffer.from(b[2])));
        }
        for (const [year, country, , , rank] of actual[0].rows) {
          const key = `${year}-${country}`;
          assert.equal(rank, (ranks.get(key) || 0) + 1);
          assert.ok(rank <= 5);
          ranks.set(key, rank);
        }
        for (const [key, group] of unranked) {
          const ordered = actual[0].rows.filter((row) => `${row[0]}-${row[1]}` === key);
          assert.deepEqual(ordered.map((row) => row.slice(0, 4)), group.slice(0, 5));
        }
      }
    }
  }
});
