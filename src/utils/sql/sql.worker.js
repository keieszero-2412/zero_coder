import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import sqlite3WasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { registerSqliteFunctions } from './sqliteFunctions.js';
import { splitSqlStatements, transpileTsql } from './tsqlTranspiler.js';

const SQLITE_DESERIALIZE_FREEONCLOSE = 1;
const SQLITE_DESERIALIZE_RESIZEABLE = 2;
const DEFAULT_MAX_ROWS = 1000;
const MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;

let sqlite3Promise = null;
let currentDb = null;
let currentManifestEntry = null;
let currentViewOutcomes = new Map();

async function getSqlite3() {
  if (!sqlite3Promise) {
    sqlite3Promise = sqlite3InitModule({
      locateFile: (file) => (file.endsWith('.wasm') ? sqlite3WasmUrl : file),
      print: () => {},
      printErr: () => {},
    });
  }
  return sqlite3Promise;
}

function closeCurrentDb() {
  if (currentDb) {
    try {
      currentDb.close();
    } catch {
      // ignore close errors
    }
    currentDb = null;
  }
}

function getWasmMemoryBytes(sqlite3) {
  try {
    if (typeof sqlite3?.wasm?.heap8u === 'function') {
      return sqlite3.wasm.heap8u().byteLength;
    }
    const buf = sqlite3?.wasm?.memory?.buffer || sqlite3?.wasm?.exports?.memory?.buffer;
    return typeof buf?.byteLength === 'number' ? buf.byteLength : null;
  } catch {
    return null;
  }
}

function sanitizeErrorMessage(err) {
  const raw = String(err?.message || err || 'Execution error');
  // Strip any local filesystem paths or stack lines
  const firstLine = raw.split(/\r?\n/)[0] || 'Execution error';
  return firstLine.replace(/[A-Za-z]:\\[^\s]+/g, '<path>').replace(/\/[^\s]+\.(?:js|mjs|ts|wasm)/g, '<module>');
}

function compileViewsBestEffort(db, manifestEntry) {
  const storedViews = [];
  db.exec({
    sql: "SELECT name, sql FROM sqlite_master WHERE type = 'view' AND sql IS NOT NULL ORDER BY rowid ASC",
    rowMode: 'object',
    callback: (r) => storedViews.push({ name: r.name, sql: r.sql }),
  });

  // Transpile & recreate pre-existing SQLite views so unquoted T-SQL arguments (e.g. DateDiff(yy, ...), Convert(Integer, ...)) execute cleanly
  for (const sv of storedViews) {
    const m = /^\s*CREATE\s+VIEW\s+(?:"[^"]+"|\[[^\]]+\]|[^\s(]+)\s+AS\s+([\s\S]+)$/i.exec(sv.sql);
    if (!m) continue;
    const transpiled = transpileTsql(m[1], { manifestEntry, strictUnsupported: false });
    const translatedBody = transpiled?.batches?.[0]?.translatedSql;
    if (transpiled.error || !translatedBody) continue;
    const safeName = `"${String(sv.name).replace(/"/g, '""')}"`;
    try {
      db.exec(`DROP VIEW IF EXISTS ${safeName}; CREATE VIEW ${safeName} AS ${translatedBody};`);
    } catch {
      try {
        db.exec(`DROP VIEW IF EXISTS ${safeName}; ${sv.sql};`);
      } catch {
        // leave fallback
      }
    }
  }

  const existingNames = new Set(storedViews.map((v) => v.name));
  const outcomes = [];
  for (const v of manifestEntry?.views || []) {
    if (existingNames.has(v?.name)) continue;
    const viewSql = v?.definition || v?.tsql || null;
    if (!viewSql) {
      outcomes.push({
        name: v?.name || 'unknown',
        status: v?.sqliteViewStatus === 'compiled' ? 'compiled' : 'deferred_tsql',
        reason: v?.sqliteViewStatus === 'compiled' ? null : 'T-SQL only — requires SQL Server',
      });
      continue;
    }
    const transpiled = transpileTsql(viewSql, { manifestEntry, strictUnsupported: true });
    if (transpiled.error) {
      outcomes.push({ name: v.name, status: 'deferred_tsql', reason: transpiled.error });
      continue;
    }
    try {
      for (const batch of transpiled.batches) {
        if (batch.translatedSql) db.exec(batch.translatedSql);
      }
      outcomes.push({ name: v.name, status: 'compiled', reason: null });
    } catch (err) {
      outcomes.push({ name: v.name, status: 'deferred_tsql', reason: sanitizeErrorMessage(err) });
    }
  }

  // Probe every compiled view in sqlite_master with LIMIT 1 so unrunnable views are marked deferred_tsql
  const allViews = [];
  db.exec({
    sql: "SELECT name FROM sqlite_master WHERE type = 'view' ORDER BY rowid ASC",
    rowMode: 'object',
    callback: (r) => allViews.push(r.name),
  });
  for (const vName of allViews) {
    const safeName = `"${String(vName).replace(/"/g, '""')}"`;
    let stmt = null;
    try {
      stmt = db.prepare(`SELECT * FROM ${safeName} LIMIT 1`);
      stmt.step();
      outcomes.push({ name: vName, status: 'compiled', reason: null });
    } catch (err) {
      outcomes.push({ name: vName, status: 'deferred_tsql', reason: sanitizeErrorMessage(err) });
    } finally {
      if (stmt) {
        try {
          stmt.finalize();
        } catch {
          // ignore
        }
      }
    }
  }

  return outcomes;
}

function openFromBytes(sqlite3, rawBytes, manifestEntry = null) {
  closeCurrentDb();
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  const db = new sqlite3.oo1.DB(':memory:', 'c');
  if (bytes.byteLength > 0) {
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
      try {
        sqlite3.wasm.dealloc(ptr);
      } catch {
        // ignore
      }
      db.close();
      throw new Error(`sqlite3_deserialize failed with rc=${rc}`);
    }
  }
  registerSqliteFunctions(db);
  db.exec('PRAGMA foreign_keys = ON;');
  currentDb = db;
  currentManifestEntry = manifestEntry;
  const viewOutcomes = compileViewsBestEffort(db, manifestEntry);
  currentViewOutcomes = new Map(viewOutcomes.map((o) => [o.name, o]));
  return {
    sqliteVersion: sqlite3.version?.libVersion || null,
    viewOutcomes,
  };
}

function listObjectsFromDb(db) {
  const rows = [];
  db.exec({
    sql: "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name",
    rowMode: 'object',
    callback: (r) => {
      const outcome = r.type === 'view' ? currentViewOutcomes.get(r.name) : null;
      rows.push({
        name: r.name,
        type: r.type,
        ...(outcome ? { viewStatus: outcome.status, viewError: outcome.reason || null } : {}),
      });
    },
  });
  return rows;
}

function describeObjectFromDb(db, name) {
  const safe = '"' + String(name || '').replace(/"/g, '""') + '"';
  const columns = [];
  db.exec({
    sql: `PRAGMA table_info(${safe});`,
    rowMode: 'object',
    callback: (r) => {
      columns.push({
        cid: r.cid,
        name: r.name,
        type: r.type,
        notNull: Boolean(r.notnull),
        defaultValue: r.dflt_value,
        primaryKeyOrdinal: r.pk,
      });
    },
  });
  const foreignKeys = [];
  db.exec({
    sql: `PRAGMA foreign_key_list(${safe});`,
    rowMode: 'object',
    callback: (r) => {
      foreignKeys.push({
        id: r.id,
        from: r.from,
        table: r.table,
        to: r.to,
      });
    },
  });
  return { name, columns, foreignKeys };
}

function executeSqlInDb(db, sql, manifestEntry, { maxRows = DEFAULT_MAX_ROWS } = {}) {
  const totalStart = performance.now();
  const transpiled = transpileTsql(sql, { manifestEntry, strictUnsupported: true });
  if (transpiled.error) {
    return {
      ok: false,
      resultSets: [],
      messages: [{ type: 'error', text: transpiled.error, line: transpiled.diagnostics[0]?.line || 1 }],
      translatedSql: '',
      useDatabase: null,
      error: transpiled.error,
    };
  }

  const resultSets = [];
  const messages = [];
  const translatedChunks = [];
  let requestedUseDb = null;
  let totalPayloadBytes = 0;

  for (const batch of transpiled.batches) {
    if (batch.useDatabase) {
      requestedUseDb = batch.useDatabase;
      messages.push({ type: 'info', text: `USE ${batch.useDatabase} requested.` });
    }
    if (!batch.translatedSql) continue;
    translatedChunks.push(batch.translatedSql);
    const statements = splitSqlStatements(batch.translatedSql);
    const repeatCount = Math.max(1, batch.repeatCount || 1);

    for (let rep = 0; rep < repeatCount; rep += 1) {
      for (const stmtSql of statements) {
      const stmtStart = performance.now();
      let stmt = null;
      try {
        stmt = db.prepare(stmtSql);
        const colCount = stmt.columnCount;
        if (colCount > 0) {
          const columns = stmt.getColumnNames();
          const rows = [];
          let truncated = false;
          while (stmt.step()) {
            if (rows.length >= maxRows) {
              truncated = true;
              break;
            }
            const row = stmt.get([]);
            totalPayloadBytes += row.reduce((acc, v) => acc + (v === null ? 4 : String(v).length * 2), 0);
            if (totalPayloadBytes > MAX_PAYLOAD_BYTES) {
              truncated = true;
              messages.push({ type: 'warning', text: 'Result payload exceeded 8 MB guard; output truncated.' });
              break;
            }
            rows.push(row);
          }
          const elapsedMs = Number((performance.now() - stmtStart).toFixed(3));
          resultSets.push({
            columns,
            rows,
            rowCount: rows.length,
            truncated,
            elapsedMs,
          });
          messages.push({
            type: 'info',
            text: `(${rows.length} row${rows.length === 1 ? '' : 's'} returned${truncated ? ', truncated' : ''})`,
            elapsedMs,
          });
        } else {
          stmt.step();
          const changes = db.changes();
          const elapsedMs = Number((performance.now() - stmtStart).toFixed(3));
          messages.push({
            type: 'info',
            text: `(${changes} row${changes === 1 ? '' : 's'} affected)`,
            rowsAffected: changes,
            elapsedMs,
          });
        }
      } catch (err) {
        const cleanMsg = sanitizeErrorMessage(err);
        messages.push({ type: 'error', text: cleanMsg });
        return {
          ok: false,
          resultSets,
          messages,
          translatedSql: translatedChunks.join('\n\n'),
          useDatabase: requestedUseDb,
          error: cleanMsg,
        };
      } finally {
        if (stmt) {
          try {
            stmt.finalize();
          } catch {
            // ignore
          }
        }
      }
    }
    }
  }

  return {
    ok: true,
    resultSets,
    messages,
    translatedSql: translatedChunks.join('\n\n'),
    useDatabase: requestedUseDb,
    totalElapsedMs: Number((performance.now() - totalStart).toFixed(3)),
  };
}

self.onmessage = async (event) => {
  const { id, type, payload } = event.data || {};
  try {
    if (type === 'INIT') {
      const t0 = performance.now();
      const sqlite3 = await getSqlite3();
      const initMs = Number((performance.now() - t0).toFixed(3));
      self.postMessage({
        id,
        type: 'RESULT',
        ok: true,
        data: {
          initMs,
          sqliteVersion: sqlite3.version?.libVersion || null,
          crossOriginIsolated: Boolean(self.crossOriginIsolated),
          wasmMemoryBytes: getWasmMemoryBytes(sqlite3),
        },
      });
      return;
    }

    if (type === 'LOAD_DATASET') {
      const t0 = performance.now();
      const sqlite3 = await getSqlite3();
      const res = openFromBytes(sqlite3, payload.bytes, payload.manifestEntry || null);
      const loadMs = Number((performance.now() - t0).toFixed(3));
      self.postMessage({
        id,
        type: 'RESULT',
        ok: true,
        data: { ...res, loadMs, wasmMemoryBytes: getWasmMemoryBytes(sqlite3) },
      });
      return;
    }

    if (!currentDb) {
      throw new Error('No SQLite dataset loaded in worker.');
    }

    if (type === 'LIST_OBJECTS') {
      self.postMessage({ id, type: 'RESULT', ok: true, data: listObjectsFromDb(currentDb) });
      return;
    }

    if (type === 'DESCRIBE_OBJECT') {
      self.postMessage({ id, type: 'RESULT', ok: true, data: describeObjectFromDb(currentDb, payload?.name) });
      return;
    }

    if (type === 'EXECUTE') {
      const res = executeSqlInDb(currentDb, payload?.sql || '', currentManifestEntry, {
        maxRows: payload?.maxRows ?? DEFAULT_MAX_ROWS,
      });
      self.postMessage({ id, type: 'RESULT', ok: true, data: res });
      return;
    }

    throw new Error(`Unsupported worker command: ${String(type)}`);
  } catch (err) {
    self.postMessage({
      id,
      type: 'RESULT',
      ok: false,
      error: sanitizeErrorMessage(err),
    });
  }
};
