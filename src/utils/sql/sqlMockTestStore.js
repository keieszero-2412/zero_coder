/**
 * Per-UID persistence for Database Mock Tests (code drafts, solved flags, review flags).
 * Uses a dedicated IndexedDB store keyed strictly by UID with graceful in-memory fallback
 * on QuotaExceededError or private browsing. Never persists SQLite bytes or result rows.
 */

export const SQL_MOCK_TEST_DB_NAME = 'zerocoder_sql_mock_tests_v1';
export const SQL_MOCK_TEST_STORE = 'mock_tests';
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const QID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_SQL_LEN = 50_000;

function isBinaryValue(val) {
  return (
    val instanceof Uint8Array ||
    val instanceof ArrayBuffer ||
    (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(val))
  );
}

function assertValidUid(uid) {
  if (typeof uid !== 'string' || !UID_RE.test(uid)) {
    throw new Error('A valid user UID is required for SQL mock test persistence.');
  }
  return uid;
}

export function sanitizeMockTestRecord(uid, raw = {}) {
  assertValidUid(uid);
  if (!raw || typeof raw !== 'object' || isBinaryValue(raw)) {
    throw new Error('Invalid SQL mock test payload.');
  }
  for (const val of Object.values(raw)) {
    if (isBinaryValue(val)) {
      throw new Error('Binary SQLite bytes must never be persisted.');
    }
  }

  const draftsByQuestion = {};
  if (raw.draftsByQuestion && typeof raw.draftsByQuestion === 'object' && !Array.isArray(raw.draftsByQuestion)) {
    for (const [k, v] of Object.entries(raw.draftsByQuestion)) {
      if (QID_RE.test(k) && typeof v === 'string') {
        draftsByQuestion[k] = v.slice(0, MAX_SQL_LEN);
      }
    }
  }

  const solvedByQuestion = {};
  if (raw.solvedByQuestion && typeof raw.solvedByQuestion === 'object' && !Array.isArray(raw.solvedByQuestion)) {
    for (const [k, v] of Object.entries(raw.solvedByQuestion)) {
      if (QID_RE.test(k) && v === true) {
        solvedByQuestion[k] = true;
      }
    }
  }

  const flaggedByQuestion = {};
  if (raw.flaggedByQuestion && typeof raw.flaggedByQuestion === 'object' && !Array.isArray(raw.flaggedByQuestion)) {
    for (const [k, v] of Object.entries(raw.flaggedByQuestion)) {
      if (QID_RE.test(k) && v === true) {
        flaggedByQuestion[k] = true;
      }
    }
  }

  return {
    uid,
    draftsByQuestion,
    solvedByQuestion,
    flaggedByQuestion,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now(),
  };
}

export function emptyMockTestState(uid) {
  return sanitizeMockTestRecord(uid, {
    draftsByQuestion: {},
    solvedByQuestion: {},
    flaggedByQuestion: {},
  });
}

function openMockTestDb(indexedDb) {
  return new Promise((resolve, reject) => {
    const req = indexedDb.open(SQL_MOCK_TEST_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SQL_MOCK_TEST_STORE)) {
        db.createObjectStore(SQL_MOCK_TEST_STORE, { keyPath: 'uid' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed.'));
  });
}

export function createSqlMockTestStorage({ indexedDb = typeof indexedDB !== 'undefined' ? indexedDB : null } = {}) {
  const memoryFallback = new Map();

  return {
    async load(uid) {
      assertValidUid(uid);
      if (!indexedDb) {
        return memoryFallback.get(uid) || emptyMockTestState(uid);
      }
      try {
        const db = await openMockTestDb(indexedDb);
        const rec = await new Promise((resolve, reject) => {
          const tx = db.transaction(SQL_MOCK_TEST_STORE, 'readonly');
          const req = tx.objectStore(SQL_MOCK_TEST_STORE).get(uid);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error || new Error('Read failed'));
        });
        db.close();
        if (!rec) return memoryFallback.get(uid) || emptyMockTestState(uid);
        return sanitizeMockTestRecord(uid, rec);
      } catch {
        return memoryFallback.get(uid) || emptyMockTestState(uid);
      }
    },

    async save(uid, payload) {
      const clean = sanitizeMockTestRecord(uid, { ...payload, updatedAt: Date.now() });
      memoryFallback.set(uid, clean);
      if (!indexedDb) {
        return { record: clean, persistedToIdb: false, quotaExceeded: false };
      }
      try {
        const db = await openMockTestDb(indexedDb);
        await new Promise((resolve, reject) => {
          const tx = db.transaction(SQL_MOCK_TEST_STORE, 'readwrite');
          tx.objectStore(SQL_MOCK_TEST_STORE).put(clean);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('Write failed'));
          tx.onabort = () => reject(tx.error || new Error('Write aborted'));
        });
        db.close();
        return { record: clean, persistedToIdb: true, quotaExceeded: false };
      } catch (err) {
        const isQuota = err?.name === 'QuotaExceededError' || /quota/i.test(String(err?.message || ''));
        return { record: clean, persistedToIdb: false, quotaExceeded: isQuota };
      }
    },

    clearMemory() {
      memoryFallback.clear();
    },
  };
}
