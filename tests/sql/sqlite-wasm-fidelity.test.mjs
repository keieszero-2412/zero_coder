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

function execTranspiled(db, sql) {
  const tr = transpileTsql(sql, { strictUnsupported: true });
  assert.equal(tr.error, null, `Transpile error: ${tr.error}`);
  const rows = [];
  for (const b of tr.batches) {
    if (!b.translatedSql) continue;
    for (const st of splitSqlStatements(b.translatedSql)) {
      db.exec({ sql: st, rowMode: 'array', callback: (r) => rows.push(r) });
    }
  }
  return rows;
}

const execScalar = (db, sql) => execTranspiled(db, sql)[0]?.[0];

test('C.1 Error 1 (+): strings, NULL, numeric columns, CAST, N-strings, mixed string+number, precedence, and C.5.3 DW2019 DimEmployee', async () => {
  const sqlite3 = await getSqlite3();
  const awBytes = new Uint8Array(readFileSync(resolve(ROOT, '.local', 'sql-dbs', 'adventureworks.sqlite')));
  const dwBytes = new Uint8Array(readFileSync(resolve(ROOT, '.local', 'sql-dbs', 'AdventureWorksDW2019.sqlite')));
  const awDb = openFromBytes(sqlite3, awBytes);
  const dwDb = openFromBytes(sqlite3, dwBytes);
  const execOne = (db, sql) => execTranspiled(db, sql);

  try {
    assert.deepEqual(execOne(awDb, "SELECT 'a' + 'b', 'a' + NULL, 1 + 2, N'Xin ' + N'chào', CAST(123 AS VARCHAR(10)) + ' items', 1 + 2 * 3, (1 + 2) * 3, 10 - 3 + 2, +5, 1 + -2, '5' + 3;"), [
      ['ab', null, 3, 'Xin chào', '123 items', 7, 9, 9, 5, -1, 8],
    ]);

    assert.throws(
      () => execOne(awDb, "SELECT 'abc' + 3;"),
      /Conversion failed|cannot convert|invalid/i,
      'Non-numeric string + number must raise a clear error'
    );

    const custRows = execOne(awDb, "SELECT TOP 3 [FirstName] + ' ' + [LastName] AS FullName FROM SalesLT.Customer ORDER BY CustomerID;");
    assert.equal(custRows.length, 3);
    assert.equal(custRows[0][0], 'Orlando Gee');

    const leaveRows = execOne(dwDb, 'SELECT TOP 5 EmployeeKey, VacationHours + SickLeaveHours AS TotalLeave, CAST(VacationHours AS INT) + CAST(SickLeaveHours AS INT) FROM dbo.DimEmployee ORDER BY EmployeeKey;');
    assert.equal(leaveRows.length, 5);
    assert.ok(leaveRows.every((r) => typeof r[1] === 'number' && r[1] === r[2] && r[1] > 0));

    // C.5.3: DimEmployee + vs CONCAT_WS parity for non-null FirstName/LastName + synthetic NULL LastName
    const empRows = execOne(
      dwDb,
      "SELECT EmployeeKey, MiddleName, FirstName + ' ' + ISNULL(MiddleName + ' ', '') + LastName AS PlusName, CONCAT_WS(' ', FirstName, MiddleName, LastName) AS ConcatWsName FROM dbo.DimEmployee WHERE FirstName IS NOT NULL AND LastName IS NOT NULL ORDER BY EmployeeKey;"
    );
    assert.ok(empRows.length > 0);
    const midNullRows = empRows.filter((r) => r[1] === null);
    assert.ok(midNullRows.length > 0, 'DW2019 DimEmployee must have MiddleName NULL rows');
    for (const r of empRows) {
      assert.strictEqual(r[2], r[3], `EmployeeKey ${r[0]} mismatch: ${r[2]} !== ${r[3]}`);
    }

    const nullLastRows = execOne(
      dwDb,
      "SELECT FirstName + ' ' + CAST(NULL AS NVARCHAR(50)) AS PlusNull, CONCAT_WS(' ', FirstName, CAST(NULL AS NVARCHAR(50))) AS ConcatWsNull FROM dbo.DimEmployee WHERE EmployeeKey = 1;"
    );
    assert.equal(nullLastRows[0][0], null, 'Synthetic NULL LastName must make + return NULL');
    assert.ok(typeof nullLastRows[0][1] === 'string' && nullLastRows[0][1].length > 0, 'CONCAT_WS skips NULL');
  } finally {
    awDb.close();
    dwDb.close();
  }
});

test('C.1 Error 2 & GD-SQL (CONVERT style 102 & 21/121): preserves string literals in 102, formats datetime as yyyy.mm.dd, and keeps .000 on 21/121', async () => {
  const sqlite3 = await getSqlite3();
  const db = new sqlite3.oo1.DB();
  registerSqliteFunctions(db);
  try {
    // Datetime values format yyyy.mm.dd under style 102
    assert.equal(execScalar(db, "SELECT CONVERT(NVARCHAR(30), CAST('2008-06-01 00:00:00' AS datetime), 102);"), '2008.06.01');
    assert.equal(execScalar(db, "SELECT CONVERT(VARCHAR(10), CAST('2020-02-29' AS date), 102);"), '2020.02.29');
    assert.equal(execScalar(db, "SELECT CONVERT(NVARCHAR(30), CAST(NULL AS NVARCHAR(30)), 102);"), null);
    // CV-08: SQL Server preserves string literal input unchanged on CONVERT(varchar, '...', 102)
    assert.equal(execScalar(db, "SELECT CONVERT(NVARCHAR(30), '2008-06-01 00:00:00', 102);"), '2008-06-01 00:00:00');
    assert.equal(execScalar(db, "SELECT CONVERT(VARCHAR(10), '2020-02-29', 102);"), '2020-02-29');

    // Styles 23 & 120 preserve existing behavior; styles 21 & 121 always emit .mmm (.000 when ms = 0)
    assert.equal(execScalar(db, "SELECT CONVERT(VARCHAR(10), '2008-06-01 00:00:00', 23);"), '2008-06-01');
    assert.equal(execScalar(db, "SELECT CONVERT(VARCHAR(19), '2008-06-01 00:00:00', 120);"), '2008-06-01 00:00:00');
    assert.equal(execScalar(db, "SELECT CONVERT(VARCHAR(23), '2008-06-01 00:00:00', 21);"), '2008-06-01 00:00:00.000');
    assert.equal(execScalar(db, "SELECT CONVERT(VARCHAR(23), '2008-06-01 00:00:00', 121);"), '2008-06-01 00:00:00.000');
    assert.equal(execScalar(db, "SELECT CONVERT(VARCHAR(23), '2008-06-01 00:00:00.123', 121);"), '2008-06-01 00:00:00.123');
  } finally {
    db.close();
  }
});

test('C.1 Error 3 & GD-SQL (DATEADD clamping & datetime return on string literals)', async () => {
  const sqlite3 = await getSqlite3();
  const db = new sqlite3.oo1.DB();
  registerSqliteFunctions(db);
  try {
    // String literal input returns full datetime (YYYY-MM-DD HH:MM:SS) matching SQL Server
    assert.equal(execScalar(db, "SELECT DATEADD(MONTH, 6, '2017-08-31');"), '2018-02-28 00:00:00');
    assert.equal(execScalar(db, "SELECT DATEADD(MONTH, 1, '2020-01-31');"), '2020-02-29 00:00:00');
    assert.equal(execScalar(db, "SELECT DATEADD(MONTH, 1, '2019-01-31');"), '2019-02-28 00:00:00');
    assert.equal(execScalar(db, "SELECT DATEADD(YEAR, 1, '2020-02-29');"), '2021-02-28 00:00:00');
    assert.equal(execScalar(db, "SELECT DATEADD(QUARTER, 1, '2019-11-30');"), '2020-02-29 00:00:00');
    assert.equal(execScalar(db, "SELECT DATEADD(MONTH, -1, '2020-03-31');"), '2020-02-29 00:00:00');
    assert.equal(execScalar(db, "SELECT DATEADD(MONTH, 6, '2017-08-31 14:30:00');"), '2018-02-28 14:30:00');
    assert.equal(execScalar(db, "SELECT DATEADD(HOUR, 2, '2018-03-10');"), '2018-03-10 02:00:00');
    // Typed CAST(... AS date) keeps pure YYYY-MM-DD
    assert.equal(execScalar(db, "SELECT DATEADD(YEAR, 1, CAST('2018-03-10' AS date));"), '2019-03-10');
  } finally {
    db.close();
  }
});

test('C.1 Error 4 (OFFSET ... FETCH): matches deterministic row set and order on adventureworks.sqlite', async () => {
  const sqlite3 = await getSqlite3();
  const awBytes = new Uint8Array(readFileSync(resolve(ROOT, '.local', 'sql-dbs', 'adventureworks.sqlite')));
  const awDb = openFromBytes(sqlite3, awBytes);

  try {
    const allOrdered = [];
    awDb.exec({ sql: 'SELECT ProductID FROM Product ORDER BY ProductID;', rowMode: 'array', callback: (r) => allOrdered.push(r) });

    const pageRows = execTranspiled(awDb, 'SELECT ProductID FROM SalesLT.Product ORDER BY ProductID OFFSET 10 ROWS FETCH NEXT 5 ROWS ONLY;');
    assert.deepEqual(pageRows, allOrdered.slice(10, 15));

    const firstRows = execTranspiled(awDb, 'SELECT ProductID FROM SalesLT.Product ORDER BY ProductID OFFSET 0 ROW FETCH FIRST 3 ROWS ONLY;');
    assert.deepEqual(firstRows, allOrdered.slice(0, 3));

    const offsetOnlyRows = execTranspiled(awDb, 'SELECT ProductID FROM SalesLT.Product ORDER BY ProductID OFFSET 10 ROWS;');
    assert.equal(offsetOnlyRows.length, allOrdered.length - 10);
    assert.deepEqual(offsetOnlyRows, allOrdered.slice(10));
  } finally {
    awDb.close();
  }
});

function formatLocalTimestampSec(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function assertLocalTimestampInRange(actual, beforeMs, afterMs, label) {
  assert.match(actual, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, `${label} must match YYYY-MM-DD HH:MM:SS`);
  const minStr = formatLocalTimestampSec(Math.floor(beforeMs / 1000) * 1000);
  const maxStr = formatLocalTimestampSec(Math.floor(afterMs / 1000) * 1000);
  assert.ok(
    actual >= minStr && actual <= maxStr,
    `${label} expected local time in [${minStr}, ${maxStr}], got ${actual}`
  );
}

test('GETDATE() and CURRENT_TIMESTAMP transpile to matching local timestamps and DiffDays === 0', async () => {
  const sqlite3 = await getSqlite3();
  const db = new sqlite3.oo1.DB();
  registerSqliteFunctions(db);
  try {
    const eqRows = execTranspiled(db, 'SELECT GETDATE() AS g, CURRENT_TIMESTAMP AS c, DATEDIFF(day, GETDATE(), CURRENT_TIMESTAMP) AS diffDays;');
    assert.equal(eqRows.length, 1);
    const [gVal, cVal, diffVal] = eqRows[0];
    assert.match(gVal, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    assert.strictEqual(gVal, cVal, `GETDATE() (${gVal}) must equal CURRENT_TIMESTAMP (${cVal})`);
    assert.strictEqual(diffVal, 0, `DATEDIFF(day, GETDATE(), CURRENT_TIMESTAMP) must be 0, got ${diffVal}`);
  } finally {
    db.close();
  }
});

test('Registered JS getdate() returns local time matching wall clock', async () => {
  const sqlite3 = await getSqlite3();
  const db = new sqlite3.oo1.DB();
  registerSqliteFunctions(db);
  try {
    const beforeDirect = Date.now();
    const directRows = [];
    db.exec({ sql: 'SELECT getdate() AS g;', rowMode: 'array', callback: (r) => directRows.push(r) });
    const afterDirect = Date.now();
    assertLocalTimestampInRange(directRows[0][0], beforeDirect, afterDirect, 'Registered getdate()');
  } finally {
    db.close();
  }
});

test('CREATE TABLE DEFAULT CURRENT_TIMESTAMP + INSERT omitting column uses local time', async () => {
  const sqlite3 = await getSqlite3();
  const db = new sqlite3.oo1.DB();
  registerSqliteFunctions(db);
  try {
    const ddlTr = transpileTsql('CREATE TABLE t_ts_local (id INT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);', {
      strictUnsupported: true,
    });
    assert.equal(ddlTr.error, null);
    db.exec(ddlTr.batches[0].translatedSql);

    const beforeIns = Date.now();
    db.exec('INSERT INTO t_ts_local (id) VALUES (1);');
    const afterIns = Date.now();
    const insRows = [];
    db.exec({ sql: 'SELECT created_at FROM t_ts_local WHERE id = 1;', rowMode: 'array', callback: (r) => insRows.push(r) });
    assertLocalTimestampInRange(insRows[0][0], beforeIns, afterIns, 'CREATE TABLE DEFAULT CURRENT_TIMESTAMP');
  } finally {
    db.close();
  }
});
