import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { SOLE_ADMIN_UID } from '../../src/utils/accessPolicy.js';
const { createImageWorker } = await import('../../workers/images/src/index.js');

function sha256Upper(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function makeSqlDbFixture({ wrapObject } = {}) {
  const awBytes = new Uint8Array(Buffer.from('SQLite format 3\0adventureworks-payload'));
  const dw19Bytes = new Uint8Array(Buffer.from('SQLite format 3\0dw2019-payload'));
  const dw20Bytes = new Uint8Array(Buffer.from('SQLite format 3\0dw2020-payload'));

  const manifestObj = {
    schemaVersion: 1,
    generatedAt: '2026-11-28T00:00:00Z',
    sourceServer: '.\\SQLEXPRESS',
    databases: [
      {
        id: 'adventureworks',
        displayName: 'AdventureWorks LT',
        sqlServerDb: 'adventureworks',
        filename: 'adventureworks.sqlite',
        sha256: sha256Upper(awBytes),
        rawBytes: awBytes.byteLength,
        gzipEstimateBytes: 42,
        sizeTier: 'Green',
        isSubset: false,
        subsetDetails: null,
        integrityCheck: 'ok',
        foreignKeyCheckViolations: 0,
        sanitizedColumns: [],
        views: [],
        tables: [{ name: 'Product', rowCount: 295 }],
      },
      {
        id: 'adventureworksdw2019',
        displayName: 'AdventureWorks DW 2019',
        sqlServerDb: 'AdventureWorksDW2019',
        filename: 'AdventureWorksDW2019.sqlite',
        sha256: sha256Upper(dw19Bytes),
        rawBytes: dw19Bytes.byteLength,
        gzipEstimateBytes: 40,
        sizeTier: 'Yellow',
        isSubset: true,
        subsetDetails: { table: 'dbo.FactProductInventory', keptRows: 1000 },
        integrityCheck: 'ok',
        foreignKeyCheckViolations: 0,
        sanitizedColumns: [],
        views: [],
        tables: [{ name: 'FactInternetSales', rowCount: 60398 }],
      },
      {
        id: 'adventureworksdw2020',
        displayName: 'AdventureWorks DW 2020',
        sqlServerDb: 'AdventureWorksDW2020',
        filename: 'AdventureWorksDW2020.sqlite',
        sha256: sha256Upper(dw20Bytes),
        rawBytes: dw20Bytes.byteLength,
        gzipEstimateBytes: 38,
        sizeTier: 'Yellow',
        isSubset: true,
        subsetDetails: { table: 'dbo.FactProductInventory', keptRows: 1000 },
        integrityCheck: 'ok',
        foreignKeyCheckViolations: 0,
        sanitizedColumns: [],
        views: [],
        tables: [{ name: 'FactInternetSales', rowCount: 60398 }],
      },
    ],
  };

  const files = new Map([
    ['sql-dbs/manifest.json', Buffer.from(JSON.stringify(manifestObj), 'utf8')],
    ['sql-dbs/adventureworks.sqlite', Buffer.from(awBytes)],
    ['sql-dbs/AdventureWorksDW2019.sqlite', Buffer.from(dw19Bytes)],
    ['sql-dbs/AdventureWorksDW2020.sqlite', Buffer.from(dw20Bytes)],
  ]);

  const bucket = {
    async head(key) {
      const buf = files.get(key);
      return buf ? { size: buf.byteLength, customMetadata: {} } : null;
    },
    async get(key) {
      const buf = files.get(key);
      if (!buf) return null;
      const base = {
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
      return wrapObject ? wrapObject(key, base, buf) : base;
    },
  };

  const worker = createImageWorker({
    verifyToken: async (token) => {
      if (token === 'invalid') throw new Error('Bad token');
      if (token === 'red') return { sub: 'red-uid' };
      if (token === 'admin') return { sub: SOLE_ADMIN_UID, admin: true };
      return { sub: 'gray-uid' };
    },
    makeRepository: () => ({
      authorize: async (claims) => {
        if (claims.sub === 'red-uid') return { ...claims, role: 'Red' };
        return { ...claims, role: claims.admin ? 'Admin' : 'User' };
      },
    }),
  });

  const env = {
    IMAGES_ENABLED: 'true',
    FIREBASE_PROJECT_ID: 'demo-zerocoder-r2',
    ALLOWED_ORIGINS: 'https://app.example',
    PRIVATE_R2: bucket,
  };

  const request = (path, options = {}) =>
    worker.fetch(
      new Request(`https://worker.example${path}`, {
        ...options,
        headers: {
          Origin: 'https://app.example',
          Authorization: 'Bearer gray',
          ...(options.headers || {}),
        },
      }),
      env
    );

  return { awBytes, dw19Bytes, dw20Bytes, manifestObj, request, worker, env };
}

test('SQL DB routes enforce auth gate (401 missing/invalid, 403 denied role, 200 User & Admin)', async () => {
  const f = makeSqlDbFixture();

  assert.equal((await f.request('/v1/sql-dbs', { headers: { Authorization: '' } })).status, 401);
  assert.equal((await f.request('/v1/sql-dbs/adventureworks', { headers: { Authorization: 'Bearer invalid' } })).status, 401);
  assert.equal((await f.request('/v1/sql-dbs/adventureworks', { headers: { Authorization: 'Bearer red' } })).status, 403);

  const userRes = await f.request('/v1/sql-dbs', { headers: { Authorization: 'Bearer gray' } });
  assert.equal(userRes.status, 200);

  const adminRes = await f.request('/v1/sql-dbs', { headers: { Authorization: 'Bearer admin' } });
  assert.equal(adminRes.status, 200);
});

test('GET /v1/sql-dbs returns sanitized catalog without sourceServer and supports ETag/304', async () => {
  const f = makeSqlDbFixture();
  const res = await f.request('/v1/sql-dbs');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-cache');
  assert.equal(res.headers.get('vary'), 'Origin, Authorization');
  const etag = res.headers.get('etag');
  assert.match(etag || '', /^"[a-f0-9]{64}"$/);

  const body = await res.json();
  assert.equal('sourceServer' in body, false);
  assert.equal(body.databases.length, 3);
  assert.equal(body.databases[0].downloadPath, '/v1/sql-dbs/adventureworks');

  const notModified = await f.request('/v1/sql-dbs', {
    headers: { 'If-None-Match': etag },
  });
  assert.equal(notModified.status, 304);
  assert.equal(await notModified.text(), '');
});

test('GET and HEAD /v1/sql-dbs/:id stream exact bytes, headers, ETag, and 304 conditional requests', async () => {
  const f = makeSqlDbFixture();
  const expectedEtag = `"${f.manifestObj.databases[0].sha256.toLowerCase()}"`;

  const headRes = await f.request('/v1/sql-dbs/adventureworks', { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('content-type'), 'application/octet-stream');
  assert.equal(headRes.headers.get('content-length'), String(f.awBytes.byteLength));
  assert.equal(headRes.headers.get('etag'), expectedEtag);
  assert.equal(headRes.headers.get('cache-control'), 'private, no-cache');
  assert.equal(headRes.headers.get('vary'), 'Origin, Authorization');
  assert.match(headRes.headers.get('access-control-expose-headers') || '', /\bETag\b/);
  assert.equal((await headRes.arrayBuffer()).byteLength, 0);

  const getRes = await f.request('/v1/sql-dbs/adventureworks');
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get('etag'), expectedEtag);
  assert.deepEqual(new Uint8Array(await getRes.arrayBuffer()), f.awBytes);

  const nmStrong = await f.request('/v1/sql-dbs/adventureworks', {
    headers: { 'If-None-Match': expectedEtag },
  });
  assert.equal(nmStrong.status, 304);
  assert.equal((await nmStrong.arrayBuffer()).byteLength, 0);

  const nmWeak = await f.request('/v1/sql-dbs/adventureworks', {
    headers: { 'If-None-Match': `W/${expectedEtag}` },
  });
  assert.equal(nmWeak.status, 304);

  const nmMismatch = await f.request('/v1/sql-dbs/adventureworks', {
    headers: { 'If-None-Match': '"0000000000000000000000000000000000000000000000000000000000000000"' },
  });
  assert.equal(nmMismatch.status, 200);
});

test('SQL DB routes reject unknown ids, path traversal, and non-GET/HEAD methods', async () => {
  const f = makeSqlDbFixture();

  for (const badPath of [
    '/v1/sql-dbs/unknown',
    '/v1/sql-dbs/..%2Fmanifest.json',
    '/v1/sql-dbs/..%2E',
    '/v1/sql-dbs/adventureworks/extra',
    '/v1/sql-dbs/AdventureWorks',
  ]) {
    const res = await f.request(badPath);
    assert.equal(res.status, 404, `Expected 404 for ${badPath}`);
  }

  // Raw dot-segments normalized by WHATWG URL to /v1/ or /v1/secret are rejected before R2 lookup
  for (const dotPath of ['/v1/sql-dbs/..', '/v1/sql-dbs/../secret']) {
    const normalizedTraversal = await f.request(dotPath);
    assert.ok([400, 404].includes(normalizedTraversal.status), `Normalized traversal ${dotPath} must be rejected`);
  }

  for (const method of ['POST', 'PUT', 'DELETE']) {
    const res = await f.request('/v1/sql-dbs/adventureworks', { method });
    assert.equal(res.status, 405, `Expected 405 for ${method}`);
    assert.equal(res.headers.get('allow'), 'GET, HEAD, OPTIONS');
  }
});

test('GET /v1/sql-dbs/:id streams object.body directly with zero arrayBuffer/blob/text buffering', async () => {
  const f = makeSqlDbFixture({
    wrapObject(key, base, buf) {
      if (!key.endsWith('.sqlite')) return base;
      return {
        size: buf.byteLength,
        customMetadata: {},
        body: new Blob([buf]).stream(),
        arrayBuffer() {
          throw new Error('Must not call arrayBuffer() while streaming SQLite dataset');
        },
        blob() {
          throw new Error('Must not call blob() while streaming SQLite dataset');
        },
        text() {
          throw new Error('Must not call text() while streaming SQLite dataset');
        },
        bytes() {
          throw new Error('Must not call bytes() while streaming SQLite dataset');
        },
      };
    },
  });

  const res = await f.request('/v1/sql-dbs/adventureworksdw2019');
  assert.equal(res.status, 200);
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), f.dw19Bytes);
});

test('OPTIONS preflight allows HEAD and If-None-Match on allowed origin and rejects disallowed origin with 403', async () => {
  const f = makeSqlDbFixture();

  const okPreflight = await f.worker.fetch(
    new Request('https://worker.example/v1/sql-dbs/adventureworks', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://app.example',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'Authorization, If-None-Match',
      },
    }),
    f.env
  );
  assert.equal(okPreflight.status, 204);
  assert.equal(okPreflight.headers.get('access-control-allow-origin'), 'https://app.example');
  assert.match(okPreflight.headers.get('access-control-allow-methods') || '', /\bHEAD\b/);
  assert.match(okPreflight.headers.get('access-control-allow-headers') || '', /\bIf-None-Match\b/);

  const badPreflight = await f.worker.fetch(
    new Request('https://worker.example/v1/sql-dbs/adventureworks', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil.example',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'Authorization, If-None-Match',
      },
    }),
    f.env
  );
  assert.equal(badPreflight.status, 403);
});

test('/v1/sql-dbs/* rate limiter is completely isolated from /v1/images/* rate limiter', async () => {
  const f = makeSqlDbFixture();
  const dummyHash = 'a'.repeat(64);
  const ip1 = '203.0.113.99';

  // Exhaust /v1/images/* limit (60 reqs) for ip1
  for (let i = 0; i < 60; i++) {
    const res = await f.request(`/v1/images/${dummyHash}`, {
      headers: { 'CF-Connecting-IP': ip1 },
    });
    assert.notEqual(res.status, 429, `Image request #${i + 1} should not hit 429 yet`);
  }

  // 61st /v1/images/* request for ip1 hits 429 with image-specific message
  const imgBlocked = await f.request(`/v1/images/${dummyHash}`, {
    headers: { 'CF-Connecting-IP': ip1 },
  });
  assert.equal(imgBlocked.status, 429);
  const imgBlockedBody = await imgBlocked.json();
  assert.equal(imgBlockedBody.error, 'Too many image requests. Retry later.');

  // Same ip1 calling /v1/sql-dbs and /v1/sql-dbs/adventureworks must STILL return 200
  const sqlListAfterImgLimit = await f.request('/v1/sql-dbs', {
    headers: { 'CF-Connecting-IP': ip1 },
  });
  assert.equal(sqlListAfterImgLimit.status, 200);

  const sqlDbAfterImgLimit = await f.request('/v1/sql-dbs/adventureworks', {
    headers: { 'CF-Connecting-IP': ip1 },
  });
  assert.equal(sqlDbAfterImgLimit.status, 200);

  // Separate IP exhausting /v1/sql-dbs/* limit gets SQL-specific 429 without blocking /v1/images/*
  const ip2 = '203.0.113.100';
  for (let i = 0; i < 60; i++) {
    const res = await f.request('/v1/sql-dbs', {
      headers: { 'CF-Connecting-IP': ip2 },
    });
    assert.equal(res.status, 200, `SQL request #${i + 1} should return 200`);
  }

  const sqlBlocked = await f.request('/v1/sql-dbs', {
    headers: { 'CF-Connecting-IP': ip2 },
  });
  assert.equal(sqlBlocked.status, 429);
  const sqlBlockedBody = await sqlBlocked.json();
  assert.equal(sqlBlockedBody.error, 'Too many SQL database requests. Retry later.');

  const imgAfterSqlLimit = await f.request(`/v1/images/${dummyHash}`, {
    headers: { 'CF-Connecting-IP': ip2 },
  });
  assert.notEqual(imgAfterSqlLimit.status, 429);
});
