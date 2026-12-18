import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { SOLE_ADMIN_UID } from '../../src/utils/accessPolicy.js';
import { createImageWorker } from '../../workers/images/src/index.js';
import { createSqlDatasetClient, SQL_DB_CACHE_NAME } from '../../src/utils/sql/sqlDatasetClient.js';

function sha256Upper(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function makeMemoryCaches() {
  const buckets = new Map();
  return {
    buckets,
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const store = buckets.get(name);
      return {
        async match(key) {
          const url = typeof key === 'string' ? key : key?.url;
          const res = store.get(url);
          return res ? res.clone() : undefined;
        },
        async put(key, res) {
          const url = typeof key === 'string' ? key : key?.url;
          const buf = Buffer.from(await res.arrayBuffer());
          store.set(url, new Response(buf, { headers: res.headers }));
        },
        async delete(key) {
          const url = typeof key === 'string' ? key : key?.url;
          return store.delete(url);
        },
        async keys() {
          return Array.from(store.keys()).map((u) => new Request(u));
        },
      };
    },
  };
}

function makeGzipWorkerFixture({ includeGzipFields = true } = {}) {
  const rawBytes = new Uint8Array(Buffer.from('SQLite format 3\0adventureworks-gzip-test-payload-repeated-repeated-repeated'));
  const gzBytes = new Uint8Array(zlib.gzipSync(rawBytes, { level: 9 }));
  const rawSha = sha256Upper(rawBytes);
  const gzSha = sha256Upper(gzBytes);

  const manifestObj = {
    schemaVersion: 1,
    generatedAt: '2026-12-18T00:00:00Z',
    databases: [
      {
        id: 'adventureworks',
        displayName: 'AdventureWorks LT',
        sqlServerDb: 'adventureworks',
        filename: 'adventureworks.sqlite',
        sha256: rawSha,
        rawBytes: rawBytes.byteLength,
        gzipEstimateBytes: gzBytes.byteLength,
        ...(includeGzipFields
          ? {
              gzipFilename: 'adventureworks.sqlite.gz',
              gzipBytes: gzBytes.byteLength,
              gzipSha256: gzSha,
            }
          : {}),
        sizeTier: 'Green',
        isSubset: false,
        integrityCheck: 'ok',
        foreignKeyCheckViolations: 0,
        sanitizedColumns: [],
        views: [],
        tables: [],
      },
    ],
  };

  const files = new Map([
    ['sql-dbs/manifest.json', Buffer.from(JSON.stringify(manifestObj), 'utf8')],
    ['sql-dbs/adventureworks.sqlite', Buffer.from(rawBytes)],
    ['sql-dbs/adventureworks.sqlite.gz', Buffer.from(gzBytes)],
  ]);

  const worker = createImageWorker({
    verifyToken: async () => ({ sub: SOLE_ADMIN_UID, admin: true }),
    makeRepository: () => ({ authorize: async (claims) => ({ ...claims, role: 'Admin' }) }),
  });

  const env = {
    IMAGES_ENABLED: 'true',
    FIREBASE_PROJECT_ID: 'demo-zerocoder-r2',
    ALLOWED_ORIGINS: 'https://app.example',
    PRIVATE_R2: {
      async head(key) {
        const buf = files.get(key);
        return buf ? { size: buf.byteLength, customMetadata: {} } : null;
      },
      async get(key) {
        const buf = files.get(key);
        if (!buf) return null;
        return {
          size: buf.byteLength,
          customMetadata: {},
          body: new Blob([buf]).stream(),
          async text() {
            return buf.toString('utf8');
          },
          async arrayBuffer() {
            return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
          },
        };
      },
    },
  };

  return { rawBytes, gzBytes, rawSha, gzSha, worker, env };
}

test('G2 Worker serves gzip on ?format=gzip with X-Sql-Encoding and raw sqlite otherwise', async () => {
  const f = makeGzipWorkerFixture({ includeGzipFields: true });
  const resGz = await f.worker.fetch(
    new Request('https://worker.example/v1/sql-dbs/adventureworks?format=gzip', {
      headers: { Origin: 'https://app.example', Authorization: 'Bearer tok' },
    }),
    f.env
  );
  assert.equal(resGz.status, 200);
  assert.equal(resGz.headers.get('x-sql-encoding'), 'gzip');
  assert.equal(resGz.headers.get('content-encoding'), null);
  assert.equal(resGz.headers.get('content-type'), 'application/gzip');
  assert.equal(resGz.headers.get('etag'), `"${f.gzSha.toLowerCase()}"`);
  assert.match(resGz.headers.get('access-control-expose-headers') || '', /X-Sql-Encoding/i);
  assert.deepEqual(new Uint8Array(await resGz.arrayBuffer()), f.gzBytes);

  // Catalog preserves gzip metadata
  const resCat = await f.worker.fetch(
    new Request('https://worker.example/v1/sql-dbs', {
      headers: { Origin: 'https://app.example', Authorization: 'Bearer tok' },
    }),
    f.env
  );
  const catJson = await resCat.json();
  assert.equal(catJson.databases[0].gzipFilename, 'adventureworks.sqlite.gz');
  assert.equal(catJson.databases[0].gzipSha256, f.gzSha);

  // Request without ?format=gzip returns raw sqlite without X-Sql-Encoding
  const resRaw = await f.worker.fetch(
    new Request('https://worker.example/v1/sql-dbs/adventureworks', {
      headers: { Origin: 'https://app.example', Authorization: 'Bearer tok' },
    }),
    f.env
  );
  assert.equal(resRaw.status, 200);
  assert.equal(resRaw.headers.get('x-sql-encoding'), null);
  assert.deepEqual(new Uint8Array(await resRaw.arrayBuffer()), f.rawBytes);
});

test('G2 Client requests ?format=gzip, decompresses, validates headers/magic/hashes, and rejects mismatches without caching', async () => {
  const rawBytes = new Uint8Array(Buffer.from('SQLite format 3\0dw2019-client-test-payload'));
  const gzBytes = new Uint8Array(zlib.gzipSync(rawBytes, { level: 9 }));
  const rawSha = sha256Upper(rawBytes);
  const gzSha = sha256Upper(gzBytes);

  // 1) Normal gzip download -> cached decompressed bytes, 0 fetches on reload
  {
    const caches = makeMemoryCaches();
    const seenUrls = [];
    const client = createSqlDatasetClient({
      auth: { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } },
      baseUrl: 'https://worker.example',
      enabled: true,
      cacheStorage: caches,
      fetcher: async (url) => {
        seenUrls.push(String(url));
        return new Response(gzBytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/gzip',
            'Content-Length': String(gzBytes.byteLength),
            'X-Sql-Encoding': 'gzip',
            ETag: `"${gzSha.toLowerCase()}"`,
          },
        });
      },
    });
    const r1 = await client.fetchDataset('adventureworksdw2019', {
      expectedSha256: rawSha,
      expectedGzipSha256: gzSha,
      gzipBytes: gzBytes.byteLength,
    });
    assert.match(seenUrls[0], /\?format=gzip$/);
    assert.equal(r1.sha256, rawSha);
    assert.deepEqual(r1.bytes, rawBytes);
    assert.equal(r1.fromCache, false);

    const r2 = await client.fetchDataset('adventureworksdw2019', { expectedSha256: rawSha });
    assert.equal(r2.fromCache, true);
    assert.equal(seenUrls.length, 1);
  }

  // 2) Corrupt gzip, wrong gzipSha256, wrong decompressed sha256, header/magic mismatch -> all fail without caching
  const badCases = [
    {
      name: 'corrupt .gz',
      headers: { 'X-Sql-Encoding': 'gzip' },
      body: new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xff, 0xff]),
    },
    {
      name: 'wrong gzipSha256 etag',
      headers: { 'X-Sql-Encoding': 'gzip', ETag: `"${'0'.repeat(64)}"` },
      body: gzBytes,
      expectedGzipSha256: gzSha,
    },
    {
      name: 'wrong decompressed sha256',
      headers: { 'X-Sql-Encoding': 'gzip', ETag: `"${gzSha.toLowerCase()}"` },
      body: new Uint8Array(zlib.gzipSync(Buffer.from('SQLite format 3\0tampered-content'))),
    },
    {
      name: 'X-Sql-Encoding gzip but SQLite magic bytes',
      headers: { 'X-Sql-Encoding': 'gzip' },
      body: rawBytes,
    },
    {
      name: 'No X-Sql-Encoding header but gzip magic bytes',
      headers: {},
      body: gzBytes,
    },
  ];

  for (const bc of badCases) {
    const caches = makeMemoryCaches();
    const client = createSqlDatasetClient({
      auth: { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } },
      baseUrl: 'https://worker.example',
      enabled: true,
      cacheStorage: caches,
      fetcher: async () => new Response(bc.body, { status: 200, headers: bc.headers }),
    });
    await assert.rejects(
      () =>
        client.fetchDataset('adventureworksdw2019', {
          expectedSha256: rawSha,
          expectedGzipSha256: bc.expectedGzipSha256 || '',
        }),
      (err) => err instanceof Error,
      `Expected failure for case: ${bc.name}`
    );
    const keys = caches.buckets.has(SQL_DB_CACHE_NAME)
      ? await (await caches.open(SQL_DB_CACHE_NAME)).keys()
      : [];
    assert.equal(keys.length, 0, `Must not cache failed case: ${bc.name}`);
  }

  // 3) Fallback when DecompressionStream is unavailable -> omits ?format=gzip and accepts .sqlite
  {
    const caches = makeMemoryCaches();
    const seenUrls = [];
    const client = createSqlDatasetClient({
      auth: { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } },
      baseUrl: 'https://worker.example',
      enabled: true,
      cacheStorage: caches,
      supportsGzipDecompression: false,
      fetcher: async (url) => {
        seenUrls.push(String(url));
        return new Response(rawBytes, {
          status: 200,
          headers: { ETag: `"${rawSha.toLowerCase()}"` },
        });
      },
    });
    const res = await client.fetchDataset('adventureworksdw2019', { expectedSha256: rawSha });
    assert.equal(seenUrls[0].includes('format=gzip'), false);
    assert.equal(res.sha256, rawSha);
  }
});
