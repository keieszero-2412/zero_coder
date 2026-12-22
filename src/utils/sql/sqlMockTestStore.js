/**
 * Per-UID persistence for Database Mock Tests (code drafts, solved flags, review flags).
 * Uses a dedicated IndexedDB store keyed strictly by UID with graceful in-memory fallback
 * on QuotaExceededError or private browsing. Never persists SQLite bytes or result rows.
 */

export const SQL_MOCK_TEST_DB_NAME = 'zerocoder_sql_mock_tests_v1';
export const SQL_MOCK_TEST_STORE = 'mock_tests';
export const SQL_MOCK_HINT_THRESHOLD = 1;
export const SQL_MOCK_ANSWER_THRESHOLD = 3;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const QID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_SQL_LEN = 50_000;
const MAX_FAILED_CHECKS = 10_000;
const USER_SQL_ERROR_PATTERNS = [
  /\bNot supported in this environment:/i,
  /\bGO repeat count must be an integer between 1 and \d+/i,
  /\bUnknown database "[^"]*"\.\s*Available databases:/i,
  /\bsyntax error\b/i,
  /\bno such (?:table|column|function|index|trigger|view|collation sequence):/i,
  /\bambiguous column name:/i,
  /\bincomplete input\b/i,
  /\bunrecognized token:/i,
  /\bmisuse of (?:aggregate|window function|aliased aggregate)\b/i,
  /\bwrong number of arguments to function\b/i,
  /\bnear\s+"[^"]*":\s*syntax error\b/i,
  /\bdatatype mismatch\b/i,
  /\b(?:ORDER BY|GROUP BY) term out of range\b/i,
  /\bSELECTs to the left and right of (?:UNION|EXCEPT|INTERSECT) do not have the same number of result columns\b/i,
  /\bsub-select returns \d+ columns - expected \d+\b/i,
  /\ba GROUP BY clause is required before HAVING\b/i,
  /\bHAVING clause on a non-aggregate query\b/i,
  /\bcircular reference:/i,
  /\btable\s+\S+\s+has\s+\d+\s+columns\s+but\s+\d+\s+values\s+were\s+supplied\b/i,
];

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

  const failedChecksByQuestion = {};
  if (
    raw.failedChecksByQuestion &&
    typeof raw.failedChecksByQuestion === 'object' &&
    !Array.isArray(raw.failedChecksByQuestion)
  ) {
    for (const [k, v] of Object.entries(raw.failedChecksByQuestion)) {
      if (QID_RE.test(k) && typeof v === 'number' && Number.isInteger(v) && v >= 0) {
        failedChecksByQuestion[k] = Math.min(v, MAX_FAILED_CHECKS);
      }
    }
  }

  return {
    uid,
    draftsByQuestion,
    solvedByQuestion,
    flaggedByQuestion,
    failedChecksByQuestion,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now(),
  };
}

export function emptyMockTestState(uid) {
  return sanitizeMockTestRecord(uid, {
    draftsByQuestion: {},
    solvedByQuestion: {},
    flaggedByQuestion: {},
    failedChecksByQuestion: {},
  });
}

export function createEmptyMockTestPersistedState() {
  return {
    draftsByQuestion: {},
    solvedByQuestion: {},
    flaggedByQuestion: {},
    failedChecksByQuestion: {},
  };
}

function normalizePersistedMaps(prev) {
  const src = prev && typeof prev === 'object' ? prev : {};
  return {
    draftsByQuestion: src.draftsByQuestion && typeof src.draftsByQuestion === 'object' ? src.draftsByQuestion : {},
    solvedByQuestion: src.solvedByQuestion && typeof src.solvedByQuestion === 'object' ? src.solvedByQuestion : {},
    flaggedByQuestion: src.flaggedByQuestion && typeof src.flaggedByQuestion === 'object' ? src.flaggedByQuestion : {},
    failedChecksByQuestion: src.failedChecksByQuestion && typeof src.failedChecksByQuestion === 'object' ? src.failedChecksByQuestion : {},
  };
}

/**
 * Pure immutable reducer for SQL mock test persistence maps.
 */
export function applyMockTestStateUpdate(prev, action = {}) {
  const base = normalizePersistedMaps(prev);
  const { type, questionId } = action || {};

  if (type === 'set_draft') {
    if (!questionId) return base;
    return {
      ...base,
      draftsByQuestion: {
        ...base.draftsByQuestion,
        [questionId]: action.value,
      },
    };
  }

  if (type === 'mark_solved') {
    if (!questionId) return base;
    return {
      ...base,
      solvedByQuestion: {
        ...base.solvedByQuestion,
        [questionId]: true,
      },
    };
  }

  if (type === 'apply_solved_batch') {
    const nextSolved = { ...base.solvedByQuestion };
    for (const id of action.markSolvedIds || []) {
      if (id) nextSolved[id] = true;
    }
    for (const id of action.unmarkSolvedIds || []) {
      if (id) delete nextSolved[id];
    }
    return {
      ...base,
      solvedByQuestion: nextSolved,
    };
  }

  if (type === 'reset_drafts') {
    const nextDrafts = { ...base.draftsByQuestion };
    for (const id of action.questionIds || []) {
      if (id) delete nextDrafts[id];
    }
    return {
      ...base,
      draftsByQuestion: nextDrafts,
    };
  }

  if (type === 'toggle_flag') {
    if (!questionId) return base;
    const nextFlags = { ...base.flaggedByQuestion };
    if (nextFlags[questionId]) delete nextFlags[questionId];
    else nextFlags[questionId] = true;
    return {
      ...base,
      flaggedByQuestion: nextFlags,
    };
  }

  if (type === 'increment_failed_check') {
    if (!questionId) return base;
    const prevCount = Number(base.failedChecksByQuestion[questionId]) || 0;
    const nextCount = Math.min(Math.max(0, Math.floor(prevCount)) + 1, MAX_FAILED_CHECKS);
    return {
      ...base,
      failedChecksByQuestion: {
        ...base.failedChecksByQuestion,
        [questionId]: nextCount,
      },
    };
  }

  return base;
}

export function getSqlMockHelpUnlockState(failedChecks = 0, canCheck = true) {
  if (!canCheck) {
    return { showHintBlock: false, showAnswerButton: false };
  }
  const count = typeof failedChecks === 'number' && Number.isFinite(failedChecks) && failedChecks > 0
    ? Math.floor(failedChecks)
    : 0;
  return {
    showHintBlock: count >= SQL_MOCK_HINT_THRESHOLD,
    showAnswerButton: count >= SQL_MOCK_ANSWER_THRESHOLD,
  };
}

export function shouldCountFailedSqlCheck({ draftSql = '', result = null, cmp = null, dbError = '' } = {}) {
  if (String(dbError || '').trim()) return false;
  if (!String(draftSql || '').trim()) return false;
  if (!result || typeof result !== 'object') return false;
  if (cmp && !result.error && result.ok !== false) {
    return cmp.pass === false;
  }
  if (result.error) {
    const msg = String(result.error);
    return USER_SQL_ERROR_PATTERNS.some((re) => re.test(msg));
  }
  return false;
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
  const saveQueuesByUid = new Map();

  return {
    // strict: report an unreadable store instead of treating it as empty.
    async load(uid, { strict = false } = {}) {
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
      } catch (error) {
        if (strict) throw error;
        return memoryFallback.get(uid) || emptyMockTestState(uid);
      }
    },

    async save(uid, payload) {
      const clean = sanitizeMockTestRecord(uid, { ...payload, updatedAt: Date.now() });
      memoryFallback.set(uid, clean);
      if (!indexedDb) {
        return { record: clean, persistedToIdb: false, quotaExceeded: false };
      }

      const prevQueue = saveQueuesByUid.get(uid) || Promise.resolve();
      const writePromise = prevQueue
        .catch(() => {})
        .then(async () => {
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
        })
        .finally(() => {
          if (saveQueuesByUid.get(uid) === writePromise) {
            saveQueuesByUid.delete(uid);
          }
        });

      saveQueuesByUid.set(uid, writePromise);
      return writePromise;
    },

    clearMemory() {
      memoryFallback.clear();
    },
  };
}

/**
 * Synchronous per-UID state manager backing DatabaseTestsView so rapid or
 * interleaved updates always read latest state and serialize store.save calls.
 */
export function createSqlMockTestStateManager(store) {
  const stateByUid = new Map();
  const revisionByUid = new Map();
  const hydratedUids = new Set();

  const getState = (uid) => {
    if (!uid) return createEmptyMockTestPersistedState();
    return stateByUid.get(uid) || createEmptyMockTestPersistedState();
  };

  return {
    getState,

    hydrate(uid, record) {
      if (!uid) return createEmptyMockTestPersistedState();
      const loaded = normalizePersistedMaps({
        draftsByQuestion: { ...(record?.draftsByQuestion || {}) },
        solvedByQuestion: { ...(record?.solvedByQuestion || {}) },
        flaggedByQuestion: { ...(record?.flaggedByQuestion || {}) },
        failedChecksByQuestion: { ...(record?.failedChecksByQuestion || {}) },
      });
      const localRev = revisionByUid.get(uid) || 0;

      if (hydratedUids.has(uid) || localRev === 0) {
        hydratedUids.add(uid);
        stateByUid.set(uid, loaded);
        return loaded;
      }

      const local = getState(uid);
      const mergedFailed = { ...loaded.failedChecksByQuestion };
      for (const [qId, delta] of Object.entries(local.failedChecksByQuestion)) {
        const baseCount = Number(mergedFailed[qId]) || 0;
        mergedFailed[qId] = Math.min(baseCount + (Number(delta) || 0), MAX_FAILED_CHECKS);
      }
      const merged = {
        draftsByQuestion: { ...loaded.draftsByQuestion, ...local.draftsByQuestion },
        solvedByQuestion: { ...loaded.solvedByQuestion, ...local.solvedByQuestion },
        flaggedByQuestion: { ...loaded.flaggedByQuestion, ...local.flaggedByQuestion },
        failedChecksByQuestion: mergedFailed,
      };
      hydratedUids.add(uid);
      stateByUid.set(uid, merged);
      store?.save?.(uid, merged).catch(() => {});
      return merged;
    },

    update(uid, action) {
      const next = applyMockTestStateUpdate(getState(uid), action);
      if (!uid) {
        return { next, savePromise: Promise.resolve(null) };
      }
      stateByUid.set(uid, next);
      revisionByUid.set(uid, (revisionByUid.get(uid) || 0) + 1);
      const savePromise = store?.save
        ? store.save(uid, next).catch(() => null)
        : Promise.resolve(null);
      return { next, savePromise };
    },

    clear() {
      stateByUid.clear();
      revisionByUid.clear();
      hydratedUids.clear();
      store?.clearMemory?.();
    },
  };
}
