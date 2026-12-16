import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMockTestStateUpdate,
  createEmptyMockTestPersistedState,
  createSqlMockTestStateManager,
  createSqlMockTestStorage,
  getSqlMockHelpUnlockState,
  sanitizeMockTestRecord,
  shouldCountFailedSqlCheck,
} from '../../src/utils/sql/sqlMockTestStore.js';

test('sqlMockTestStore isolates per UID, strips unknown fields/rows, rejects binary bytes, and handles QuotaExceededError', async () => {
  const store = createSqlMockTestStorage({ indexedDb: null });

  await store.save('uid-alice', {
    draftsByQuestion: { 'db-mock1-q01': 'SELECT 1;' },
    solvedByQuestion: { 'db-mock1-q01': true },
    flaggedByQuestion: { 'db-mock1-q02': true },
    rows: [['secret-row-must-be-stripped']],
  });

  const alice = await store.load('uid-alice');
  assert.equal(alice.uid, 'uid-alice');
  assert.equal(alice.draftsByQuestion['db-mock1-q01'], 'SELECT 1;');
  assert.equal(alice.solvedByQuestion['db-mock1-q01'], true);
  assert.equal(alice.flaggedByQuestion['db-mock1-q02'], true);
  assert.equal('rows' in alice, false, 'Result rows must never be persisted');

  // Zero cross-UID leakage
  const bob = await store.load('uid-bob');
  assert.equal(bob.uid, 'uid-bob');
  assert.deepEqual(bob.draftsByQuestion, {});
  assert.deepEqual(bob.solvedByQuestion, {});
  assert.deepEqual(bob.flaggedByQuestion, {});

  // Reject binary SQLite bytes
  assert.throws(
    () => sanitizeMockTestRecord('uid-alice', { dbBytes: new Uint8Array([1, 2, 3]) }),
    /Binary SQLite bytes/
  );

  // Graceful QuotaExceededError fallback
  const quotaDb = {
    open() {
      const req = {};
      queueMicrotask(() => {
        req.result = {
          objectStoreNames: { contains: () => true },
          transaction() {
            const tx = {
              objectStore() {
                return {
                  put() {
                    queueMicrotask(() => {
                      const err = new Error('Quota exceeded');
                      err.name = 'QuotaExceededError';
                      tx.error = err;
                      tx.onerror?.();
                    });
                  },
                };
              },
            };
            return tx;
          },
          close() {},
        };
        req.onsuccess?.();
      });
      return req;
    },
  };
  const fallbackStore = createSqlMockTestStorage({ indexedDb: quotaDb });
  const res = await fallbackStore.save('uid-alice', {
    draftsByQuestion: { 'db-mock1-q01': 'SELECT 2;' },
  });
  assert.equal(res.persistedToIdb, false);
  assert.equal(res.quotaExceeded, true);
  assert.equal(res.record.draftsByQuestion['db-mock1-q01'], 'SELECT 2;');
});

test('H3: failedChecksByQuestion persists per UID/question, sanitizes bounds, preserves legacy records, and unlocks Hint/Answer thresholds', async () => {
  const store = createSqlMockTestStorage({ indexedDb: null });

  // Legacy record without failedChecksByQuestion defaults cleanly to {}
  const legacySanitized = sanitizeMockTestRecord('uid-legacy', {
    draftsByQuestion: { 'db-mock1-q01': 'SELECT 1;' },
    solvedByQuestion: { 'db-mock1-q01': true },
  });
  assert.deepEqual(legacySanitized.failedChecksByQuestion, {});

  // Bounds & type sanitization
  const dirtySanitized = sanitizeMockTestRecord('uid-dirty', {
    failedChecksByQuestion: {
      'db-mock1-q01': 2,
      'db-mock1-q02': 999999,
      'db-mock1-q03': -3,
      'db-mock1-q04': 1.5,
      'db-mock1-q05': '3',
      'bad key!': 4,
    },
  });
  assert.deepEqual(dirtySanitized.failedChecksByQuestion, {
    'db-mock1-q01': 2,
    'db-mock1-q02': 10000,
  });

  // Per-UID & per-question persistence
  await store.save('uid-alice', {
    failedChecksByQuestion: { 'db-mock1-q01': 3, 'db-mock1-q02': 1 },
  });
  const alice = await store.load('uid-alice');
  const bob = await store.load('uid-bob');
  assert.deepEqual(alice.failedChecksByQuestion, { 'db-mock1-q01': 3, 'db-mock1-q02': 1 });
  assert.deepEqual(bob.failedChecksByQuestion, {});

  // Thresholds: 0 -> none, 1..2 -> Hint only, >=3 -> Hint + Show Answer; practice (canCheck=false) -> none
  assert.deepEqual(getSqlMockHelpUnlockState(0, true), { showHintBlock: false, showAnswerButton: false });
  assert.deepEqual(getSqlMockHelpUnlockState(1, true), { showHintBlock: true, showAnswerButton: false });
  assert.deepEqual(getSqlMockHelpUnlockState(2, true), { showHintBlock: true, showAnswerButton: false });
  assert.deepEqual(getSqlMockHelpUnlockState(3, true), { showHintBlock: true, showAnswerButton: true });
  assert.deepEqual(getSqlMockHelpUnlockState(5, true), { showHintBlock: true, showAnswerButton: true });
  assert.deepEqual(getSqlMockHelpUnlockState(5, false), { showHintBlock: false, showAnswerButton: false });

  // Classification of failed check vs infra/pass/empty
  assert.equal(shouldCountFailedSqlCheck({ draftSql: 'SELECT 1;', result: { ok: true, resultSets: [] }, cmp: { pass: false } }), true);
  assert.equal(shouldCountFailedSqlCheck({ draftSql: 'SELECT bad FROM SalesLT.Product;', result: { ok: false, error: 'no such column: bad' }, cmp: null }), true);
  assert.equal(shouldCountFailedSqlCheck({ draftSql: 'SELECT 1;', result: { ok: true, resultSets: [] }, cmp: { pass: true } }), false);
  assert.equal(shouldCountFailedSqlCheck({ draftSql: '   ', result: null, cmp: null }), false);
  assert.equal(shouldCountFailedSqlCheck({ draftSql: 'SELECT 1;', result: null, cmp: null }), false);
  assert.equal(shouldCountFailedSqlCheck({ draftSql: 'SELECT 1;', result: { ok: false, error: 'SQLite worker error' }, cmp: null }), false);
  assert.equal(shouldCountFailedSqlCheck({ draftSql: 'SELECT 1;', result: { ok: false, error: 'no such column: bad' }, cmp: null, dbError: 'Failed to load SQL database.' }), false);
});

test('Điểm 3: shouldCountFailedSqlCheck uses strict whitelist for user SQL errors and rejects infra/unclassified errors', () => {
  // True cases: valid failed comparison & each verified user-query error group
  const trueCases = [
    {
      label: 'NOT MATCHED comparator failure',
      input: { draftSql: 'SELECT 1;', result: { ok: true, resultSets: [] }, cmp: { pass: false } },
    },
    {
      label: 'transpiler unsupported construct diagnostic',
      input: {
        draftSql: 'SELECT Name FROM SalesLT.Product ORDER BY ProductID OFFSET 0 ROWS FETCH NEXT 5 ROWS ONLY;',
        result: { ok: false, error: 'Not supported in this environment: OFFSET ... FETCH (line 4)' },
      },
    },
    {
      label: 'tokenizer invalid GO repeat count',
      input: {
        draftSql: 'SELECT 1;\nGO 99',
        result: { ok: false, error: 'GO repeat count must be an integer between 1 and 50 (line 2)' },
      },
    },
    {
      label: 'invalid USE database alias',
      input: {
        draftSql: 'USE FakeDB;\nSELECT 1;',
        result: { ok: false, error: 'Unknown database "FakeDB". Available databases: adventureworks (AdventureWorks LT).' },
      },
    },
    {
      label: 'SQLite syntax error with SQLITE_ERROR prefix',
      input: {
        draftSql: 'SELECT * FORM SalesLT.Product;',
        result: { ok: false, error: 'SQLITE_ERROR: sqlite3 result code 1: near "FORM": syntax error' },
      },
    },
    {
      label: 'SQLite near syntax error without prefix',
      input: {
        draftSql: 'SELECT SELECT;',
        result: { ok: false, error: 'near "SELECT": syntax error' },
      },
    },
    {
      label: 'SQLite missing column',
      input: {
        draftSql: 'SELECT bad_col FROM SalesLT.Product;',
        result: { ok: false, error: 'no such column: bad_col' },
      },
    },
    {
      label: 'SQLite missing table',
      input: {
        draftSql: 'SELECT * FROM SalesLT.Missing;',
        result: { ok: false, error: 'no such table: SalesLT.Missing' },
      },
    },
    {
      label: 'SQLite missing function',
      input: {
        draftSql: 'SELECT BOGUS_FN(1);',
        result: { ok: false, error: 'no such function: BOGUS_FN' },
      },
    },
    {
      label: 'SQLite ambiguous column name',
      input: {
        draftSql: 'SELECT Name FROM SalesLT.Product p JOIN SalesLT.ProductCategory pc ON p.ProductCategoryID = pc.ProductCategoryID;',
        result: { ok: false, error: 'ambiguous column name: Name' },
      },
    },
    {
      label: 'SQLite incomplete input',
      input: {
        draftSql: 'SELECT * FROM (',
        result: { ok: false, error: 'incomplete input' },
      },
    },
    {
      label: 'SQLite unrecognized token',
      input: {
        draftSql: "SELECT 'abc;",
        result: { ok: false, error: 'unrecognized token: "\'abc"' },
      },
    },
    {
      label: 'SQLite misuse of aggregate',
      input: {
        draftSql: 'SELECT * FROM SalesLT.Product WHERE COUNT(*) > 1;',
        result: { ok: false, error: 'misuse of aggregate: COUNT()' },
      },
    },
    {
      label: 'SQLite wrong number of arguments',
      input: {
        draftSql: 'SELECT ROUND() FROM SalesLT.Product;',
        result: { ok: false, error: 'wrong number of arguments to function ROUND()' },
      },
    },
    {
      label: 'SQLite datatype mismatch',
      input: {
        draftSql: 'SELECT 1;',
        result: { ok: false, error: 'datatype mismatch' },
      },
    },
    {
      label: 'SQLite ORDER BY term out of range',
      input: {
        draftSql: 'SELECT Name FROM SalesLT.Product ORDER BY 9;',
        result: { ok: false, error: '1st ORDER BY term out of range' },
      },
    },
    {
      label: 'SQLite UNION column count mismatch',
      input: {
        draftSql: 'SELECT 1 UNION SELECT 1, 2;',
        result: { ok: false, error: 'SELECTs to the left and right of UNION do not have the same number of result columns' },
      },
    },
    {
      label: 'SQLite HAVING requires GROUP BY',
      input: {
        draftSql: 'SELECT Name FROM SalesLT.Product HAVING COUNT(*) > 1;',
        result: { ok: false, error: 'a GROUP BY clause is required before HAVING' },
      },
    },
  ];

  for (const tc of trueCases) {
    assert.equal(shouldCountFailedSqlCheck(tc.input), true, `Expected true for ${tc.label}`);
  }

  // False cases: empty, null, dbError, pass, infra, bare prefixes, unclassified strings
  const falseCases = [
    { label: 'empty draftSql', input: { draftSql: '', result: { ok: false, error: 'no such column: x' } } },
    { label: 'whitespace draftSql', input: { draftSql: '   \n\t  ', result: { ok: false, error: 'syntax error' } } },
    { label: 'result === null', input: { draftSql: 'SELECT 1;', result: null, cmp: { pass: false } } },
    {
      label: 'non-empty dbError overrides SQLite error',
      input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'no such column: x' }, dbError: 'Catalog unavailable' },
    },
    { label: 'cmp.pass === true', input: { draftSql: 'SELECT 1;', result: { ok: true, resultSets: [] }, cmp: { pass: true } } },
    {
      label: 'cmp.pass === false while result.ok === false and infra error',
      input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'SQLite worker error' }, cmp: { pass: false } },
    },
    { label: 'infra: SQLite worker error', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'SQLite worker error' } } },
    { label: 'infra: Worker execution failed', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'Worker execution failed' } } },
    { label: 'infra: timeout', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'Query timed out after 15000ms; worker restarted.' } } },
    { label: 'infra: cancelled', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'Query cancelled by user' } } },
    { label: 'infra: no dataset loaded', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'No SQLite dataset loaded in worker.' } } },
    {
      label: 'infra: catalog missing db after USE',
      input: { draftSql: 'USE adventureworksdw2019; SELECT 1;', result: { ok: false, error: 'Database "adventureworksdw2019" is not available in catalog.' } },
    },
    { label: 'infra: load dataset failure', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'Failed to load SQL database.' } } },
    { label: 'infra: sqlite3_deserialize failed', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'sqlite3_deserialize failed with rc=1' } } },
    { label: 'bare prefix SQLITE_ERROR', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'SQLITE_ERROR' } } },
    {
      label: 'bare prefix SQLITE_ERROR code 1',
      input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'SQLITE_ERROR: sqlite3 result code 1' } },
    },
    { label: 'bare near fragment without syntax error', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'near "foo"' } } },
    { label: 'generic Execution error', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'Execution error' } } },
    { label: 'generic SQL execution failed', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'SQL execution failed.' } } },
    { label: 'unclassified HTTP/upstream message', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'Unexpected upstream error 503' } } },
    { label: 'arbitrary unknown failure string', input: { draftSql: 'SELECT 1;', result: { ok: false, error: 'Random unknown failure' } } },
  ];

  for (const tc of falseCases) {
    assert.equal(shouldCountFailedSqlCheck(tc.input), false, `Expected false for ${tc.label}`);
  }
});

test('Điểm 2: applyMockTestStateUpdate & createSqlMockTestStateManager handle rapid increments (+2), interleaved updates, out-of-order saves, and UID isolation', async () => {
  // 1. Pure state transition checks
  const init = createEmptyMockTestPersistedState();
  const s1 = applyMockTestStateUpdate(init, { type: 'increment_failed_check', questionId: 'db-mock1-q01' });
  const s2 = applyMockTestStateUpdate(s1, { type: 'set_draft', questionId: 'db-mock1-q01', value: 'SELECT 1;' });
  const s3 = applyMockTestStateUpdate(s2, { type: 'toggle_flag', questionId: 'db-mock1-q01' });
  const s4 = applyMockTestStateUpdate(s3, { type: 'mark_solved', questionId: 'db-mock1-q01' });
  const s5 = applyMockTestStateUpdate(s4, { type: 'reset_drafts', questionIds: ['db-mock1-q01'] });

  assert.deepEqual(init.failedChecksByQuestion, {}, 'Prev state must never be mutated');
  assert.equal(s5.failedChecksByQuestion['db-mock1-q01'], 1, 'reset_drafts must keep failedChecksByQuestion');
  assert.equal('db-mock1-q01' in s5.draftsByQuestion, false, 'reset_drafts removes draft');
  assert.equal(s5.flaggedByQuestion['db-mock1-q01'], true, 'toggle_flag preserved');
  assert.equal(s5.solvedByQuestion['db-mock1-q01'], true, 'mark_solved preserved');

  // 2. Back-to-back unawaited increments must yield +2 both in memory and persisted store
  const storeA = createSqlMockTestStorage({ indexedDb: null });
  const managerA = createSqlMockTestStateManager(storeA);
  managerA.hydrate('uid-a', await storeA.load('uid-a'));
  const r1 = managerA.update('uid-a', { type: 'increment_failed_check', questionId: 'db-mock1-q01' });
  const r2 = managerA.update('uid-a', { type: 'increment_failed_check', questionId: 'db-mock1-q01' });
  await Promise.all([r1.savePromise, r2.savePromise]);
  assert.equal(r2.next.failedChecksByQuestion['db-mock1-q01'], 2, 'Two rapid increments must yield +2');
  const loadedA = await storeA.load('uid-a');
  assert.equal(loadedA.failedChecksByQuestion['db-mock1-q01'], 2, 'Persisted record must keep +2');

  // 3. Interleaved unawaited draft / increment / flag / solved updates preserve every field
  const u1 = managerA.update('uid-a', { type: 'set_draft', questionId: 'db-mock1-q02', value: 'SELECT TOP 5 * FROM SalesLT.Product;' });
  const u2 = managerA.update('uid-a', { type: 'increment_failed_check', questionId: 'db-mock1-q02' });
  const u3 = managerA.update('uid-a', { type: 'toggle_flag', questionId: 'db-mock1-q02' });
  const u4 = managerA.update('uid-a', { type: 'increment_failed_check', questionId: 'db-mock1-q02' });
  const u5 = managerA.update('uid-a', { type: 'mark_solved', questionId: 'db-mock1-q02' });
  await Promise.all([u1.savePromise, u2.savePromise, u3.savePromise, u4.savePromise, u5.savePromise]);

  const reloadedA = await storeA.load('uid-a');
  assert.equal(reloadedA.draftsByQuestion['db-mock1-q02'], 'SELECT TOP 5 * FROM SalesLT.Product;');
  assert.equal(reloadedA.failedChecksByQuestion['db-mock1-q02'], 2);
  assert.equal(reloadedA.flaggedByQuestion['db-mock1-q02'], true);
  assert.equal(reloadedA.solvedByQuestion['db-mock1-q02'], true);
  assert.equal(reloadedA.failedChecksByQuestion['db-mock1-q01'], 2, 'Previous Q1 counter must remain intact');

  // 4. Out-of-order slow IndexedDB write guard: slow 1st save must NOT overwrite fast 2nd save
  const idbRows = new Map();
  let putSeq = 0;
  const delayedMockIndexedDb = {
    open() {
      const req = {};
      queueMicrotask(() => {
        req.result = {
          objectStoreNames: { contains: () => true },
          transaction(_storeName, mode) {
            const tx = {
              objectStore() {
                return {
                  get(key) {
                    const gReq = {};
                    queueMicrotask(() => {
                      gReq.result = idbRows.get(key) || null;
                      gReq.onsuccess?.();
                    });
                    return gReq;
                  },
                  put(record) {
                    const seq = ++putSeq;
                    const delay = seq === 1 ? 40 : 1;
                    setTimeout(() => {
                      if (mode === 'readwrite') {
                        idbRows.set(record.uid, structuredClone(record));
                      }
                      tx.oncomplete?.();
                    }, delay);
                  },
                };
              },
            };
            return tx;
          },
          close() {},
        };
        req.onsuccess?.();
      });
      return req;
    },
  };

  const delayedStore = createSqlMockTestStorage({ indexedDb: delayedMockIndexedDb });
  const delayedManager = createSqlMockTestStateManager(delayedStore);
  delayedManager.hydrate('uid-race', await delayedStore.load('uid-race'));
  const p1 = delayedManager.update('uid-race', { type: 'increment_failed_check', questionId: 'db-mock1-q01' });
  const p2 = delayedManager.update('uid-race', { type: 'increment_failed_check', questionId: 'db-mock1-q01' });
  await Promise.all([p1.savePromise, p2.savePromise]);

  const storedAfterRace = await delayedStore.load('uid-race');
  assert.equal(
    storedAfterRace.failedChecksByQuestion['db-mock1-q01'],
    2,
    'Slower 1st IDB write must not overwrite newer +2 record'
  );

  // 5. UID isolation & local mutation before hydrate resolves
  const pOther = delayedManager.update('uid-prehydrate', { type: 'increment_failed_check', questionId: 'db-mock1-q03' });
  const mergedPre = delayedManager.hydrate('uid-prehydrate', sanitizeMockTestRecord('uid-prehydrate', {
    failedChecksByQuestion: { 'db-mock1-q03': 2 },
    draftsByQuestion: { 'db-mock1-q04': 'SELECT 4;' },
  }));
  await pOther.savePromise;
  assert.equal(mergedPre.failedChecksByQuestion['db-mock1-q03'], 3, 'Local pre-hydrate increment merges cleanly with loaded count');
  assert.equal(mergedPre.draftsByQuestion['db-mock1-q04'], 'SELECT 4;');
  assert.equal(delayedManager.getState('uid-race').failedChecksByQuestion['db-mock1-q01'], 2, 'Other UID state remains isolated');
  delayedManager.clear();
  assert.deepEqual(delayedManager.getState('uid-race'), createEmptyMockTestPersistedState());
});
