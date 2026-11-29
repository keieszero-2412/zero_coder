import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { registerSqliteFunctions } from '../../src/utils/sql/sqliteFunctions.js';
import { splitSqlStatements, transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';

const ROOT = resolve(import.meta.dirname, '..', '..');
const SQLITE_DESERIALIZE_FREEONCLOSE = 1;
const SQLITE_DESERIALIZE_RESIZEABLE = 2;

let sqlite3InstancePromise = null;
function getSqlite3() {
  if (!sqlite3InstancePromise) {
    sqlite3InstancePromise = sqlite3InitModule({ print: () => {}, printErr: () => {} });
  }
  return sqlite3InstancePromise;
}

function openFromBytes(sqlite3, bytes) {
  const db = new sqlite3.oo1.DB(':memory:', 'c');
  if (bytes && bytes.byteLength > 0) {
    const ptr = sqlite3.wasm.allocFromTypedArray(bytes);
    const rc = sqlite3.capi.sqlite3_deserialize(
      db.pointer,
      'main',
      ptr,
      BigInt(bytes.byteLength),
      BigInt(bytes.byteLength),
      SQLITE_DESERIALIZE_FREEONCLOSE | SQLITE_DESERIALIZE_RESIZEABLE
    );
    if (rc !== 0) {
      db.close();
      throw new Error(`sqlite3_deserialize failed rc=${rc}`);
    }
  }
  registerSqliteFunctions(db);
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

function normalizeCell(val) {
  if (val === null || val === undefined) return '__NULL__';
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') {
    if (Math.abs(val - Math.round(val)) < 1e-12) return Math.round(val);
    return Number(val.toFixed(6));
  }
  if (typeof val === 'string') return val.trim();
  return String(val);
}

function checksumRows(rows) {
  const normalized = rows.map((r) => r.map(normalizeCell));
  return createHash('sha256').update(JSON.stringify(normalized), 'utf8').digest('hex').toUpperCase();
}

test('sqlite-wasm works in-memory without crossOriginIsolated, supports native JOINs, reset, and Vietnamese helpers', async () => {
  assert.equal(Boolean(globalThis.crossOriginIsolated), false);
  const sqlite3 = await getSqlite3();
  const db = openFromBytes(sqlite3, null);
  try {
    db.exec('CREATE TABLE A (id INT PRIMARY KEY, v TEXT); INSERT INTO A VALUES (1, \'đỏ\');');
    db.exec('CREATE TABLE B (id INT PRIMARY KEY, w TEXT); INSERT INTO B VALUES (2, \'xanh\');');

    const fullJoinRows = [];
    db.exec({
      sql: 'SELECT A.id, B.id FROM A FULL OUTER JOIN B ON A.id = B.id ORDER BY COALESCE(A.id, B.id);',
      rowMode: 'array',
      callback: (r) => fullJoinRows.push(r),
    });
    assert.equal(fullJoinRows.length, 2);

    const vnLower = [];
    db.exec({
      sql: "SELECT zc_vn_lower('ĐỎ'), zc_vn_like('%đỏ%', 'Màu ĐỎ Tươi');",
      rowMode: 'array',
      callback: (r) => vnLower.push(r),
    });
    assert.deepEqual(vnLower[0], ['đỏ', 1]);

    // Export pristine bytes, mutate, then deserialize pristine bytes to simulate reset()
    const pristine = sqlite3.capi.sqlite3_js_db_export(db.pointer);
    db.exec('DELETE FROM A;');
    let countAfterDelete = 0;
    db.exec({ sql: 'SELECT COUNT(*) FROM A;', rowMode: 'array', callback: (r) => { countAfterDelete = r[0]; } });
    assert.equal(countAfterDelete, 0);

    const resetDb = openFromBytes(sqlite3, pristine);
    try {
      let countAfterReset = 0;
      resetDb.exec({ sql: 'SELECT COUNT(*) FROM A;', rowMode: 'array', callback: (r) => { countAfterReset = r[0]; } });
      assert.equal(countAfterReset, 1);
    } finally {
      resetDb.close();
    }
  } finally {
    db.close();
  }
});

test('all 14 golden T-SQL benchmark queries transpile and execute in sqlite-wasm matching SQL Server fidelity report', async (t) => {
  const dbDir = resolve(ROOT, '.local', 'sql-dbs');
  const manifestPath = resolve(dbDir, 'manifest.json');
  const fidelityPath = resolve(dbDir, 'fidelity-report.json');
  if (!existsSync(manifestPath) || !existsSync(fidelityPath)) {
    t.skip('Local .local/sql-dbs artifacts not present in this environment');
    return;
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const fidelity = JSON.parse(readFileSync(fidelityPath, 'utf8'));
  const queries = JSON.parse(readFileSync(resolve(ROOT, 'tools/sql/benchmark-queries.json'), 'utf8')).queries;

  const manifestById = Object.fromEntries(manifest.databases.map((d) => [d.id, d]));
  const fidelityById = Object.fromEntries(fidelity.results.map((r) => [r.id, r]));

  const sqlite3 = await getSqlite3();
  const dbs = new Map();

  try {
    for (const q of queries) {
      let db = dbs.get(q.dbId);
      const mEntry = manifestById[q.dbId];
      if (!db) {
        const bytes = new Uint8Array(readFileSync(resolve(dbDir, q.sqliteFile)));
        db = openFromBytes(sqlite3, bytes);
        dbs.set(q.dbId, db);
      }

      const transpiled = transpileTsql(q.tsql, { manifestEntry: mEntry, strictUnsupported: true });
      assert.equal(transpiled.error, null, `Transpile error on ${q.id}: ${transpiled.error}`);

      const rows = [];
      for (const batch of transpiled.batches) {
        if (!batch.translatedSql) continue;
        for (const stmtSql of splitSqlStatements(batch.translatedSql)) {
          db.exec({
            sql: stmtSql,
            rowMode: 'array',
            callback: (r) => rows.push(r),
          });
        }
      }

      const wasmChecksum = checksumRows(rows);
      const ref = fidelityById[q.id];
      assert.ok(ref, `Missing fidelity reference for ${q.id}`);
      if (ref.status === 'EXACT_MATCH') {
        assert.equal(rows.length, ref.sqlServerRowCount, `Row count mismatch for ${q.id}`);
        assert.equal(wasmChecksum, ref.sqlServerChecksum, `Checksum mismatch for ${q.id} (SQL: ${transpiled.batches.map((b) => b.translatedSql).join(';')})`);
      } else {
        assert.equal(ref.status, 'KNOWN_DIVERGENCE', `Unexpected reference status for ${q.id}: ${ref.status}`);
      }
    }
  } finally {
    for (const db of dbs.values()) {
      db.close();
    }
  }
});

test('AdventureWorksDW2019 compiled views (vDMPrep, vTargetMail, vTimeSeries) execute with 0 SQLite errors', async (t) => {
  const dbPath = resolve(ROOT, '.local', 'sql-dbs', 'AdventureWorksDW2019.sqlite');
  const manifestPath = resolve(ROOT, '.local', 'sql-dbs', 'manifest.json');
  if (!existsSync(dbPath) || !existsSync(manifestPath)) {
    t.skip('Local AdventureWorksDW2019.sqlite not present');
    return;
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const dw19Entry = manifest.databases.find((d) => d.id === 'adventureworksdw2019');
  const sqlite3 = await getSqlite3();
  const db = openFromBytes(sqlite3, new Uint8Array(readFileSync(dbPath)));

  try {
    // Replicate sql.worker.js view transpilation pass
    const storedViews = [];
    db.exec({
      sql: "SELECT name, sql FROM sqlite_master WHERE type = 'view' AND sql IS NOT NULL ORDER BY rowid ASC",
      rowMode: 'object',
      callback: (r) => storedViews.push({ name: r.name, sql: r.sql }),
    });
    for (const sv of storedViews) {
      const m = /^\s*CREATE\s+VIEW\s+(?:"[^"]+"|\[[^\]]+\]|[^\s(]+)\s+AS\s+([\s\S]+)$/i.exec(sv.sql);
      if (!m) continue;
      const transpiled = transpileTsql(m[1], { manifestEntry: dw19Entry, strictUnsupported: false });
      const translatedBody = transpiled?.batches?.[0]?.translatedSql;
      if (!transpiled.error && translatedBody) {
        const safeName = `"${String(sv.name).replace(/"/g, '""')}"`;
        db.exec(`DROP VIEW IF EXISTS ${safeName}; CREATE VIEW ${safeName} AS ${translatedBody};`);
      }
    }

    for (const viewName of ['dbo.vDMPrep', 'dbo.vTargetMail', 'dbo.vTimeSeries']) {
      const transpiled = transpileTsql(`SELECT TOP 1000 * FROM ${viewName};`, {
        manifestEntry: dw19Entry,
        strictUnsupported: true,
      });
      assert.equal(transpiled.error, null, `Transpile error on ${viewName}: ${transpiled.error}`);
      const rows = [];
      for (const batch of transpiled.batches) {
        if (!batch.translatedSql) continue;
        db.exec({
          sql: batch.translatedSql,
          rowMode: 'array',
          callback: (r) => rows.push(r),
        });
      }
      assert.ok(rows.length > 0, `Expected non-empty rows from ${viewName}`);
    }
  } finally {
    db.close();
  }
});
