import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSqlMockTestStorage,
  sanitizeMockTestRecord,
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
