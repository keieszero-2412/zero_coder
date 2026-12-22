export const SQL_WORKSPACE_DB_NAME = 'zerocoder_sql_workspace_v1';
export const SQL_WORKSPACE_STORE = 'workspaces';
export const DEFAULT_ACTIVE_DB_ID = 'adventureworks';
export const MAX_QUERY_HISTORY = 50;
export const MAX_SAVED_QUERIES = 100;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const DB_ID_RE = /^[a-z0-9_-]{1,64}$/;
const MAX_SQL_LENGTH = 200_000;

function assertValidUid(uid) {
  if (typeof uid !== 'string' || !UID_RE.test(uid)) {
    throw new Error('A valid user UID is required for SQL workspace persistence.');
  }
  return uid;
}

function isBinaryValue(val) {
  return (
    val instanceof Uint8Array ||
    val instanceof ArrayBuffer ||
    (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(val))
  );
}

function sanitizeHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const dbId = DB_ID_RE.test(String(entry.dbId || '')) ? String(entry.dbId) : DEFAULT_ACTIVE_DB_ID;
  const sql = typeof entry.sql === 'string' ? entry.sql.slice(0, MAX_SQL_LENGTH) : '';
  if (!sql.trim()) return null;
  return {
    id: String(entry.id || `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`).slice(0, 80),
    dbId,
    sql,
    executedAt: Number.isFinite(Number(entry.executedAt)) ? Number(entry.executedAt) : Date.now(),
    durationMs: Number.isFinite(Number(entry.durationMs)) ? Number(entry.durationMs) : 0,
    rowCount: Number.isFinite(Number(entry.rowCount)) ? Number(entry.rowCount) : 0,
    status: entry.status === 'error' ? 'error' : 'ok',
  };
}

function sanitizeSavedQueryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const dbId = DB_ID_RE.test(String(entry.dbId || '')) ? String(entry.dbId) : DEFAULT_ACTIVE_DB_ID;
  const sql = typeof entry.sql === 'string' ? entry.sql.slice(0, MAX_SQL_LENGTH) : '';
  if (!sql.trim()) return null;
  const title = String(entry.title || 'Untitled Query').trim().slice(0, 120) || 'Untitled Query';
  return {
    id: String(entry.id || `saved-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`).slice(0, 80),
    dbId,
    title,
    sql,
    savedAt: Number.isFinite(Number(entry.savedAt)) ? Number(entry.savedAt) : Date.now(),
  };
}

export function sanitizeWorkspaceRecord(uid, raw = {}) {
  assertValidUid(uid);
  if (!raw || typeof raw !== 'object' || isBinaryValue(raw)) {
    throw new Error('Invalid SQL workspace payload.');
  }
  for (const val of Object.values(raw)) {
    if (isBinaryValue(val)) {
      throw new Error('Binary SQLite bytes must never be persisted in IndexedDB.');
    }
  }

  const activeDbId = DB_ID_RE.test(String(raw.activeDbId || ''))
    ? String(raw.activeDbId)
    : DEFAULT_ACTIVE_DB_ID;

  const editorTextByDb = {};
  if (raw.editorTextByDb && typeof raw.editorTextByDb === 'object' && !Array.isArray(raw.editorTextByDb)) {
    for (const [k, v] of Object.entries(raw.editorTextByDb)) {
      if (DB_ID_RE.test(k) && typeof v === 'string') {
        editorTextByDb[k] = v.slice(0, MAX_SQL_LENGTH);
      }
    }
  }

  const queryHistory = Array.isArray(raw.queryHistory)
    ? raw.queryHistory.map(sanitizeHistoryEntry).filter(Boolean).slice(0, MAX_QUERY_HISTORY)
    : [];

  const savedQueries = Array.isArray(raw.savedQueries)
    ? raw.savedQueries.map(sanitizeSavedQueryEntry).filter(Boolean).slice(0, MAX_SAVED_QUERIES)
    : [];

  return {
    uid,
    activeDbId,
    editorTextByDb,
    queryHistory,
    savedQueries,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now(),
  };
}

function emptyWorkspace(uid) {
  return sanitizeWorkspaceRecord(uid, {
    activeDbId: DEFAULT_ACTIVE_DB_ID,
    editorTextByDb: {},
    queryHistory: [],
    savedQueries: [],
  });
}

function openWorkspaceDb(indexedDb) {
  return new Promise((resolve, reject) => {
    const req = indexedDb.open(SQL_WORKSPACE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SQL_WORKSPACE_STORE)) {
        db.createObjectStore(SQL_WORKSPACE_STORE, { keyPath: 'uid' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed.'));
  });
}

export function createSqlWorkspaceStorage({
  indexedDb = typeof globalThis.indexedDB !== 'undefined' ? globalThis.indexedDB : null,
} = {}) {
  const memoryFallback = new Map();

  async function withStore(mode, work) {
    if (!indexedDb || typeof indexedDb.open !== 'function') {
      return null;
    }
    const db = await openWorkspaceDb(indexedDb);
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(SQL_WORKSPACE_STORE, mode);
        const store = tx.objectStore(SQL_WORKSPACE_STORE);
        const result = work(store, resolve, reject);
        tx.oncomplete = () => resolve(result?.value);
        tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
      });
    } finally {
      try {
        db.close();
      } catch {
        // ignore close error
      }
    }
  }

  // strict: report an unreadable store instead of treating it as empty.
  async function loadWorkspace(uid, { strict = false } = {}) {
    assertValidUid(uid);
    try {
      const dbResult = await withStore('readonly', (store, resolve, reject) => {
        const req = store.get(uid);
        const box = { value: null };
        req.onsuccess = () => {
          box.value = req.result ? sanitizeWorkspaceRecord(uid, req.result) : emptyWorkspace(uid);
        };
        req.onerror = () => reject(req.error);
        // Handle non-auto-tx mocks gracefully
        if (typeof store.transaction === 'undefined') {
          setTimeout(() => resolve(box.value), 0);
        }
        return box;
      });
      if (dbResult) return dbResult;
    } catch (error) {
      if (strict) throw error;
      // Fall back cleanly to per-UID memory store
    }
    const mem = memoryFallback.get(uid);
    return mem ? sanitizeWorkspaceRecord(uid, mem) : emptyWorkspace(uid);
  }

  async function saveWorkspace(uid, nextData) {
    const clean = sanitizeWorkspaceRecord(uid, { ...nextData, updatedAt: Date.now() });
    memoryFallback.set(uid, clean);
    try {
      await withStore('readwrite', (store) => {
        store.put(clean);
        return { value: clean };
      });
    } catch {
      // Non-fatal: memory fallback retains clean state
    }
    return clean;
  }

  return {
    loadWorkspace,
    saveWorkspace,

    async appendHistory(uid, entry) {
      const current = await loadWorkspace(uid);
      const cleanEntry = sanitizeHistoryEntry(entry);
      if (!cleanEntry) return current;
      const nextHistory = [cleanEntry, ...current.queryHistory].slice(0, MAX_QUERY_HISTORY);
      return saveWorkspace(uid, { ...current, queryHistory: nextHistory });
    },

    async saveNamedQuery(uid, entry) {
      const current = await loadWorkspace(uid);
      const cleanEntry = sanitizeSavedQueryEntry(entry);
      if (!cleanEntry) return current;
      const filtered = current.savedQueries.filter((q) => q.id !== cleanEntry.id);
      const nextSaved = [cleanEntry, ...filtered].slice(0, MAX_SAVED_QUERIES);
      return saveWorkspace(uid, { ...current, savedQueries: nextSaved });
    },

    async deleteSavedQuery(uid, queryId) {
      const current = await loadWorkspace(uid);
      const nextSaved = current.savedQueries.filter((q) => q.id !== queryId);
      return saveWorkspace(uid, { ...current, savedQueries: nextSaved });
    },

    async clearWorkspace(uid) {
      assertValidUid(uid);
      memoryFallback.delete(uid);
      try {
        await withStore('readwrite', (store) => {
          store.delete(uid);
          return { value: true };
        });
      } catch {
        // ignore
      }
    },
  };
}

export const sqlWorkspaceStorage = createSqlWorkspaceStorage();
