import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createSqlDatasetClient, SQL_DB_CACHE_NAME } from '../../src/utils/sql/sqlDatasetClient.js';
import {
  createSqlWorkspaceStorage,
  MAX_QUERY_HISTORY,
  sanitizeWorkspaceRecord,
} from '../../src/utils/sql/sqlWorkspaceDb.js';

function sha256Upper(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function makeMemoryCaches({ failPutWithQuota = false } = {}) {
  const buckets = new Map();
  return {
    buckets,
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const store = buckets.get(name);
      return {
        async match(key) {
          const url = typeof key === 'string' ? key : key?.url;
          return store.get(url) ? store.get(url).clone() : undefined;
        },
        async keys() {
          return Array.from(store.keys()).map((url) => ({ url }));
        },
        async delete(key) {
          const url = typeof key === 'string' ? key : key?.url;
          return store.delete(url);
        },
        async put(key, response) {
          if (failPutWithQuota) {
            const err = new Error('Storage quota exceeded');
            err.name = 'QuotaExceededError';
            throw err;
          }
          const url = typeof key === 'string' ? key : key?.url;
          store.set(url, response.clone());
        },
      };
    },
  };
}

test('sqlDatasetClient retries once with forced token refresh on 401 and stops on second 401', async () => {
  const tokensSeen = [];
  const authMock = {
    currentUser: {
      uid: 'uid-alice',
      async getIdToken(forceRefresh) {
        const tok = forceRefresh ? 'fresh-tok' : 'expired-tok';
        return tok;
      },
    },
  };

  let failAlways = false;
  const client = createSqlDatasetClient({
    auth: authMock,
    baseUrl: 'https://worker.example',
    enabled: true,
    cacheStorage: makeMemoryCaches(),
    fetcher: async (_url, options) => {
      tokensSeen.push(options.headers.Authorization);
      if (failAlways || options.headers.Authorization === 'Bearer expired-tok') {
        return Response.json({ error: 'Expired' }, { status: 401 });
      }
      return Response.json({ schemaVersion: 1, databases: [{ id: 'adventureworks' }] }, { status: 200 });
    },
  });

  const catalog = await client.fetchCatalog();
  assert.equal(catalog.databases.length, 1);
  assert.deepEqual(tokensSeen, ['Bearer expired-tok', 'Bearer fresh-tok']);

  tokensSeen.length = 0;
  failAlways = true;
  await assert.rejects(() => client.fetchCatalog(), (err) => err.status === 401 && tokensSeen.length === 2);
});

test('sqlDatasetClient verifies SHA-256, serves Cache API hits, and evicts stale sha entries on update', async () => {
  const bytesV1 = new Uint8Array(Buffer.from('SQLite format 3\0v1-data'));
  const shaV1 = sha256Upper(bytesV1);
  const bytesV2 = new Uint8Array(Buffer.from('SQLite format 3\0v2-data-updated'));
  const shaV2 = sha256Upper(bytesV2);

  let activeBytes = bytesV1;
  let activeSha = shaV1;
  let fetchCount = 0;
  const cacheStorage = makeMemoryCaches();

  const client = createSqlDatasetClient({
    auth: { currentUser: { uid: 'uid-bob', async getIdToken() { return 'valid-tok'; } } },
    baseUrl: 'https://worker.example',
    enabled: true,
    cacheStorage,
    fetcher: async () => {
      fetchCount += 1;
      return new Response(activeBytes, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(activeBytes.byteLength),
          ETag: `"${activeSha.toLowerCase()}"`,
        },
      });
    },
  });

  // First download misses cache and writes v1
  const first = await client.fetchDataset('adventureworks', { expectedSha256: shaV1 });
  assert.equal(first.fromCache, false);
  assert.equal(first.cacheBypassed, false);
  assert.equal(first.sha256, shaV1);
  assert.equal(fetchCount, 1);

  // Second request for same sha hits Cache API without network fetch
  const second = await client.fetchDataset('adventureworks', { expectedSha256: shaV1 });
  assert.equal(second.fromCache, true);
  assert.deepEqual(second.bytes, bytesV1);
  assert.equal(fetchCount, 1);

  // New sha256 evicts stale v1 entry from Cache API
  activeBytes = bytesV2;
  activeSha = shaV2;
  const third = await client.fetchDataset('adventureworks', { expectedSha256: shaV2 });
  assert.equal(third.fromCache, false);
  assert.equal(third.sha256, shaV2);
  assert.equal(fetchCount, 2);

  const cachedUrls = Array.from(cacheStorage.buckets.get(SQL_DB_CACHE_NAME).keys());
  assert.equal(cachedUrls.length, 1);
  assert.match(cachedUrls[0], new RegExp(shaV2.toLowerCase()));

  // Mismatch rejects cleanly
  await assert.rejects(
    () => client.fetchDataset('adventureworks', { expectedSha256: '0'.repeat(64) }),
    /SHA-256 mismatch/
  );
});

test('sqlDatasetClient falls back cleanly on QuotaExceededError without failing load', async () => {
  const bytes = new Uint8Array(Buffer.from('SQLite format 3\0quota-test'));
  const sha = sha256Upper(bytes);

  const client = createSqlDatasetClient({
    auth: { currentUser: { uid: 'uid-quota', async getIdToken() { return 'valid-tok'; } } },
    baseUrl: 'https://worker.example',
    enabled: true,
    cacheStorage: makeMemoryCaches({ failPutWithQuota: true }),
    fetcher: async () =>
      new Response(bytes, {
        status: 200,
        headers: { 'Content-Type': 'application/octet-stream', ETag: `"${sha.toLowerCase()}"` },
      }),
  });

  const res = await client.fetchDataset('adventureworks', { expectedSha256: sha });
  assert.equal(res.fromCache, false);
  assert.equal(res.cacheBypassed, true);
  assert.deepEqual(res.bytes, bytes);
  assert.equal(res.sha256, sha);
});

test('sqlWorkspaceStorage isolates per UID, rejects DB bytes, strips query result rows, and caps history', async () => {
  const storage = createSqlWorkspaceStorage({ indexedDb: null });

  await assert.rejects(() => storage.loadWorkspace(''), /valid user UID/i);
  assert.throws(
    () => sanitizeWorkspaceRecord('uid-a', { bytes: new Uint8Array([1, 2, 3]) }),
    /Binary SQLite bytes/i
  );

  await storage.saveWorkspace('uid-alice', {
    activeDbId: 'adventureworksdw2019',
    editorTextByDb: { adventureworksdw2019: 'SELECT TOP 10 * FROM dbo.DimProduct;' },
  });
  await storage.appendHistory('uid-alice', {
    dbId: 'adventureworksdw2019',
    sql: 'SELECT COUNT(*) FROM dbo.FactInternetSales;',
    durationMs: 12.5,
    rowCount: 1,
    status: 'ok',
    rows: [['SECRET_ROW_SHOULD_BE_STRIPPED']],
    resultSets: [{ columns: ['EmailAddress'], rows: [['pii@example.com']] }],
  });

  const alice = await storage.loadWorkspace('uid-alice');
  const bob = await storage.loadWorkspace('uid-bob');

  assert.equal(alice.activeDbId, 'adventureworksdw2019');
  assert.equal(alice.queryHistory.length, 1);
  assert.equal('rows' in alice.queryHistory[0], false);
  assert.equal('resultSets' in alice.queryHistory[0], false);
  assert.equal(bob.activeDbId, 'adventureworks');
  assert.equal(bob.queryHistory.length, 0);
  assert.deepEqual(bob.editorTextByDb, {});

  for (let i = 0; i < MAX_QUERY_HISTORY + 10; i++) {
    await storage.appendHistory('uid-alice', {
      id: `h-${i}`,
      dbId: 'adventureworks',
      sql: `SELECT ${i};`,
      rowCount: 1,
      status: 'ok',
    });
  }
  const aliceAfter = await storage.loadWorkspace('uid-alice');
  assert.equal(aliceAfter.queryHistory.length, MAX_QUERY_HISTORY);
});

test('workspace catalog coalesces StrictMode requests and reopens without hitting the Worker burst limit', async t => {
  const { createImageWorker } = await import('../../workers/images/src/index.js');
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  const worker = createImageWorker({
    verifyToken: async () => ({ sub: 'student' }),
    makeRepository: () => ({ authorize: async () => ({ role: 'User' }) }),
  });
  const db = { id: 'adventureworks', filename: 'adventureworks.sqlite', sha256: 'a'.repeat(64) };
  const env = {
    ALLOWED_ORIGINS: 'http://localhost', IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'demo-test',
    PRIVATE_R2: { get: async () => ({ text: async () => JSON.stringify({ databases: [db] }) }) },
  };
  const statuses = [];
  const client = createSqlDatasetClient({
    auth: { currentUser: { uid: 'student', getIdToken: async () => 'test' } },
    enabled: true, baseUrl: 'https://worker.invalid',
    fetcher: async (url, options) => {
      const response = await worker.fetch(new Request(url, options), env);
      statuses.push(response.status);
      return response;
    },
  });
  // Raw reads reproduce the old per-mount load path under double invocation.
  for (let i = 0; i < 31; i++) {
    await Promise.allSettled([client.fetchCatalog(), client.fetchCatalog()]);
  }
  assert.deepEqual(statuses, [...Array(60).fill(200), 429, 429]);
  t.mock.timers.tick(60000);
  statuses.length = 0;
  const load = () => client.getSessionCatalog('student');
  for (let i = 0; i < 31; i++) {
    const [a, b] = await Promise.all([load(), load()]);
    assert.equal(a.databases[0].id, db.id);
    assert.equal(a, b);
  }
  assert.deepEqual(statuses, [200]);
});

test('catalog errors do not stick, refresh refetches and login sessions never share a catalog', async () => {
  const user = uid => ({ uid, getIdToken: async () => 'test' });
  const auth = { currentUser: user('a') };
  let calls = 0;
  const client = createSqlDatasetClient({
    auth, enabled: true, baseUrl: 'https://worker.invalid',
    fetcher: async () => {
      calls++;
      if (calls === 1) return Response.json({ error: 'Too many requests' }, { status: 429 });
      if (calls === 2) return Response.json({ databases: [] });
      return Response.json({ databases: [{ id: 'adventureworks' }] });
    },
  });
  const read = () => client.getSessionCatalog(auth.currentUser.uid);
  const failures = await Promise.allSettled([read(), read()]);
  assert.deepEqual(failures.map(r => r.reason.status), [429, 429]);
  assert.equal(calls, 1);
  await assert.rejects(read, /adventureworks/i);
  await read();
  await read();
  assert.equal(calls, 3);
  client.invalidateCatalog();
  await read();
  assert.equal(calls, 4);
  auth.currentUser = user('b');
  await assert.rejects(() => client.getSessionCatalog('a'));
  await read();
  auth.currentUser = null;
  await assert.rejects(() => client.getSessionCatalog('b'));
  auth.currentUser = user('b');
  await read();
  assert.equal(calls, 6);
});
