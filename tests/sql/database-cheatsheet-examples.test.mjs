import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { registerSqliteFunctions } from '../../src/utils/sql/sqliteFunctions.js';
import { splitSqlStatements, transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';

const cheatsheet = JSON.parse(
  readFileSync(new URL('../../src/data/database/databaseCheatsheet.json', import.meta.url), 'utf8')
);
// Missing fixture or SQLite databases must fail the test (no skip), like quiz5-and-midterm.test.mjs.
const expectedFixture = JSON.parse(
  readFileSync(new URL('./fixtures/database-cheatsheet-examples-expected.json', import.meta.url), 'utf8')
);
const manifest = JSON.parse(readFileSync(new URL('../../.local/sql-dbs/manifest.json', import.meta.url), 'utf8'));

// Examples marked db "none" read no table; they run on the smallest fixture database.
const DB_FOR_NONE = 'adventureworks';
// SQL Server session options recorded as setup. SQLite always compares NULL with ANSI semantics
// (`x = NULL` is never true), so these need no SQLite statement.
const SQLSERVER_SESSION_ONLY_SETUP = new Set(['SET ANSI_NULLS ON;']);
const SQLITE_DESERIALIZE_FREEONCLOSE = 1;
const SQLITE_DESERIALIZE_RESIZEABLE = 2;

const rowKey = (lecture, no) => `${String(lecture).padStart(2, '0')}:${no}`;

function collectExamples() {
  const out = new Map();
  for (const section of cheatsheet.sections) {
    for (const row of section.commandTable?.rows || []) {
      out.set(rowKey(Number(section.id.replace('lec', '')), row.no), { sectionId: section.id, ...row });
    }
  }
  return out;
}

function numEq(a, b) {
  return Math.abs(Number(a) - Number(b)) <= Math.max(1e-4, 1e-9 * Math.abs(Number(b)));
}

function cellEq(a, b) {
  if (a === null || a === undefined || b === null || b === undefined) {
    return (a ?? null) === (b ?? null);
  }
  const na = typeof a === 'number' || typeof a === 'bigint';
  const nb = typeof b === 'number' || typeof b === 'bigint';
  if (na && nb) return numEq(a, b);
  if (na !== nb) return false;
  return String(a) === String(b);
}

const rowEq = (r, s) => r.length === s.length && r.every((v, i) => cellEq(v, s[i]));

// Multiset comparison keeps duplicates and ignores order.
function multisetEq(actualRows, expectedRows) {
  if (actualRows.length !== expectedRows.length) return false;
  const used = new Array(expectedRows.length).fill(false);
  for (const r of actualRows) {
    const j = expectedRows.findIndex((s, k) => !used[k] && rowEq(r, s));
    if (j < 0) return false;
    used[j] = true;
  }
  return true;
}

function compareResultSet(rs, exp, label) {
  assert.ok(rs, `${label}: no result set returned`);
  if (exp.compare === 'scalar') {
    assert.equal(rs.rows.length, 1, `${label}: scalar expects 1 row, got ${rs.rows.length}`);
    assert.equal(rs.rows[0].length, 1, `${label}: scalar expects 1 column, got ${rs.rows[0].length}`);
    assert.ok(cellEq(rs.rows[0][0], exp.value), `${label}: got ${JSON.stringify(rs.rows[0][0])}, want ${JSON.stringify(exp.value)}`);
    return;
  }
  if (exp.columns) {
    assert.deepEqual(rs.columns, exp.columns, `${label}: column names differ`);
  }
  if (exp.compare === 'ordered') {
    assert.ok(
      rs.rows.length === exp.value.length && rs.rows.every((r, i) => rowEq(r, exp.value[i])),
      `${label}: ordered rows differ: ${JSON.stringify(rs.rows).slice(0, 400)}`
    );
    return;
  }
  assert.equal(exp.compare, 'multiset', `${label}: unknown compare mode ${exp.compare}`);
  assert.ok(multisetEq(rs.rows, exp.value), `${label}: multiset rows differ: ${JSON.stringify(rs.rows).slice(0, 400)}`);
}

function openFreshDb(sqlite3, dbId, bytesCache) {
  const entry = manifest.databases.find((d) => d.id === dbId);
  assert.ok(entry, `Fixture database ${dbId} missing from .local/sql-dbs/manifest.json`);
  if (!bytesCache.has(dbId)) {
    bytesCache.set(dbId, readFileSync(new URL(`../../.local/sql-dbs/${entry.filename}`, import.meta.url)));
  }
  // Fresh in-memory copy for every example, opened like src/utils/sql/sql.worker.js.
  const bytes = new Uint8Array(bytesCache.get(dbId));
  const p = sqlite3.wasm.allocFromTypedArray(bytes);
  const db = new sqlite3.oo1.DB();
  const rc = sqlite3.capi.sqlite3_deserialize(
    db.pointer,
    'main',
    p,
    bytes.byteLength,
    bytes.byteLength,
    SQLITE_DESERIALIZE_FREEONCLOSE | SQLITE_DESERIALIZE_RESIZEABLE
  );
  assert.equal(rc, 0, `sqlite3_deserialize failed for ${dbId} (rc=${rc})`);
  registerSqliteFunctions(db);
  db.exec('PRAGMA foreign_keys = ON;');
  return { db, entry };
}

// Mirrors executeSqlInDb in src/utils/sql/sql.worker.js: strict transpile, statement by statement,
// one result set per statement that returns columns. The test never wraps an example in a transaction.
function runExample(db, entry, sql) {
  const tr = transpileTsql(sql, { manifestEntry: entry, strictUnsupported: true });
  if (tr.error) throw new Error(`Transpiler rejected: ${tr.error}`);
  const resultSets = [];
  for (const batch of tr.batches) {
    if (!batch.translatedSql) continue;
    for (const stmtSql of splitSqlStatements(batch.translatedSql)) {
      const stmt = db.prepare(stmtSql);
      try {
        if (stmt.columnCount > 0) {
          const columns = stmt.getColumnNames();
          const rows = [];
          while (stmt.step()) rows.push(stmt.get([]));
          resultSets.push({ columns, rows });
        } else {
          stmt.step();
        }
      } finally {
        stmt.finalize();
      }
    }
  }
  return resultSets;
}

test('Expected fixture covers exactly the sqlite_verified examples in the cheatsheet data', () => {
  const examples = collectExamples();
  assert.equal(examples.size, 101);
  const sqliteVerified = [...examples].filter(([, r]) => r.verification === 'sqlite_verified').map(([k]) => k).sort();
  const fixtureKeys = expectedFixture.rows.map((r) => rowKey(r.lecture, r.no)).sort();
  assert.equal(new Set(fixtureKeys).size, fixtureKeys.length, 'Fixture must not repeat (lecture, No)');
  assert.deepEqual(fixtureKeys, sqliteVerified, 'Fixture rows must match the sqlite_verified rows one to one');
  for (const r of expectedFixture.rows) {
    assert.equal(r.verification, 'sqlite_verified');
    for (const key of ['db', 'setup', 'compare']) assert.ok(key in r, `${rowKey(r.lecture, r.no)} missing ${key}`);
    assert.ok('value' in r || Array.isArray(r.sets), `${rowKey(r.lecture, r.no)} missing value`);
  }
});

test('Every sqlite_verified example runs on a fresh fixture copy and matches its pre-recorded expected result', async () => {
  const examples = collectExamples();
  const sqlite3 = await sqlite3InitModule();
  const bytesCache = new Map();
  let passed = 0;
  let rerunPassed = 0;

  for (const exp of expectedFixture.rows) {
    const key = rowKey(exp.lecture, exp.no);
    const row = examples.get(key);
    assert.ok(row, `No cheatsheet row for ${key}`);
    const dbId = exp.db === 'none' ? DB_FOR_NONE : exp.db;
    const { db, entry } = openFreshDb(sqlite3, dbId, bytesCache);
    try {
      if (exp.setup) {
        assert.ok(SQLSERVER_SESSION_ONLY_SETUP.has(exp.setup), `${key}: unsupported setup ${exp.setup}`);
      }
      const assertMatchesExpected = (resultSets, runLabel) => {
        assert.notEqual(
          sqlite3.capi.sqlite3_get_autocommit(db.pointer),
          0,
          `${runLabel}: a transaction is still open after the example`
        );
        if (exp.compare === 'sets') {
          assert.equal(resultSets.length, exp.sets.length, `${runLabel}: result set count`);
          exp.sets.forEach((s, i) => compareResultSet(resultSets[i], s, `${runLabel} set ${i + 1}`));
        } else {
          compareResultSet(resultSets[resultSets.length - 1], exp, runLabel);
        }
      };

      const resultSets = runExample(db, entry, row.example);
      assertMatchesExpected(resultSets, key);

      if (row.example.includes('DROP TABLE IF EXISTS')) {
        const rerunSets = runExample(db, entry, row.example);
        assertMatchesExpected(rerunSets, `${key} (re-run)`);
        rerunPassed += 1;
      }
      passed += 1;
    } finally {
      db.close();
    }
  }

  assert.equal(passed, expectedFixture.rows.length);
  assert.equal(passed, 83, 'Expected 83 sqlite_verified examples');
  assert.equal(rerunPassed, 13, 'Expected 13 DROP TABLE IF EXISTS examples to pass re-run on same DB');
});
