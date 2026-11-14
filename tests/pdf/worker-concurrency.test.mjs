import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOLE_ADMIN_UID } from '../../src/utils/accessPolicy.js';
import { createFirestoreMetadata } from '../../workers/images/src/metadata.js';
const { createImageWorker } = await import('../../workers/images/src/index.js');

const PDF_A = new TextEncoder().encode('%PDF-1.4\n%A\n%%EOF\n');
const PDF_B = new TextEncoder().encode('%PDF-1.4\n%B\n%%EOF\n');

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function createTransactionalFirestoreSimulator(initialDocs = {}) {
  const store = new Map();
  let seq = 1;
  for (const [k, v] of Object.entries(initialDocs)) {
    store.set(k, { data: structuredClone(v), updateTime: `2026-11-15T00:00:0${seq++}Z` });
  }
  const activeTx = new Map();

  const encode = (v) => v === null ? { nullValue: null } : Array.isArray(v) ? { arrayValue: { values: v.map(encode) } } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { mapValue: { fields: encodeFields(v) } };
  const encodeFields = (obj) => Object.fromEntries(Object.entries(obj).filter(([, val]) => val !== undefined).map(([k, val]) => [k, encode(val)]));
  const decode = (v) => ('stringValue' in v) ? v.stringValue : ('integerValue' in v) ? Number(v.integerValue) : ('booleanValue' in v) ? v.booleanValue : ('arrayValue' in v) ? (v.arrayValue.values || []).map(decode) : ('mapValue' in v) ? decodeFields(v.mapValue.fields || {}) : null;
  const decodeFields = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]));

  const fetcher = async (url, options) => {
    if (url.includes('accounts:lookup')) {
      return Response.json({ users: [{ localId: SOLE_ADMIN_UID, validSince: '0', disabled: false, customAttributes: '{"admin":true}' }] });
    }
    if (url.endsWith(':beginTransaction')) {
      const txId = `tx-${seq++}`;
      activeTx.set(txId, new Map());
      return Response.json({ transaction: txId });
    }
    if (url.endsWith(':batchGet')) {
      const body = JSON.parse(options.body);
      const docPath = body.documents[0].split('/documents/')[1];
      const rec = store.get(docPath);
      if (body.transaction && activeTx.has(body.transaction)) {
        activeTx.get(body.transaction).set(docPath, rec?.updateTime || null);
      }
      if (!rec) return Response.json([{ missing: body.documents[0] }]);
      return Response.json([{ found: { name: body.documents[0], fields: encodeFields(rec.data), updateTime: rec.updateTime } }]);
    }
    if (url.endsWith(':commit')) {
      const body = JSON.parse(options.body);
      const reads = activeTx.get(body.transaction);
      activeTx.delete(body.transaction);
      if (reads) {
        for (const [docPath, seenTime] of reads.entries()) {
          if ((store.get(docPath)?.updateTime || null) !== seenTime) {
            return Response.json({ error: { status: 'ABORTED', message: 'Concurrent modification' } }, { status: 409 });
          }
        }
      }
      for (const w of body.writes || []) {
        const target = (w.update?.name || w.delete).split('/documents/')[1];
        const cur = store.get(target);
        if (w.currentDocument?.exists === false && cur) return Response.json({ error: { status: 'ALREADY_EXISTS' } }, { status: 409 });
        if (w.currentDocument?.updateTime && cur?.updateTime !== w.currentDocument.updateTime) return Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 409 });
        if (w.delete) store.delete(target);
        else store.set(target, { data: decodeFields(w.update.fields), updateTime: `2026-11-15T00:00:${String(seq++).padStart(2, '0')}Z` });
      }
      return Response.json({ writeResults: [] });
    }
    if (url.endsWith(':rollback')) {
      activeTx.delete(JSON.parse(options.body).transaction);
      return Response.json({});
    }
    if (url.includes('/documents/')) {
      const docPath = url.split('/documents/')[1];
      const rec = store.get(docPath);
      return rec ? Response.json({ name: url, fields: encodeFields(rec.data), updateTime: rec.updateTime }) : new Response(null, { status: 404 });
    }
    return new Response(null, { status: 404 });
  };

  return { store, repo: createFirestoreMetadata({ FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }, fetcher) };
}

test('TC-20 & TC-21: concurrent replace and concurrent delete/replace enforce lockToken + precondition 409', async () => {
  const shaA = await sha256Hex(PDF_A);
  const shaB = await sha256Hex(PDF_B);
  const { store, repo } = createTransactionalFirestoreSimulator({
    'database_lectures/lec-conc': {
      lectureId: 'lec-conc', title: 'Concurrency', term: 'mid-term', chapter: 'Ch1', order: 1,
      status: 'published', r2Key: 'pdfs/v1/database-lectures/lec-conc/v1-init.pdf',
      previousR2Key: null, version: 1, sha256: shaA, byteSize: PDF_A.byteLength,
      mimeType: 'application/pdf', lockToken: null, lockExpiresAt: null,
      reconcileRequired: false, orphanR2Keys: [], updatedBy: SOLE_ADMIN_UID, createdAt: 1, updatedAt: 1,
    },
  });
  const objects = new Map([['pdfs/v1/database-lectures/lec-conc/v1-init.pdf', { bytes: PDF_A, customMetadata: { sha256: shaA } }]]);
  const bucket = {
    head: async (k) => { const o = objects.get(k); return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata } : null; },
    put: async (k, data, opts) => {
      await new Promise((r) => setTimeout(r, 25));
      objects.set(k, { bytes: new Uint8Array(data), customMetadata: opts.customMetadata });
      return { size: data.byteLength };
    },
    delete: async (k) => {
      await new Promise((r) => setTimeout(r, 10));
      return objects.delete(k);
    },
  };
  const worker = createImageWorker({
    verifyToken: async () => ({ sub: SOLE_ADMIN_UID, admin: true, auth_time: 100 }),
    makeRepository: () => repo,
  });
  const env = { IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', ALLOWED_ORIGINS: 'http://localhost:5173', PRIVATE_R2: bucket };

  const req1 = worker.fetch(new Request('https://worker.example/v1/pdfs/lec-conc', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaB }, body: PDF_B }), env);
  const req2 = worker.fetch(new Request('https://worker.example/v1/pdfs/lec-conc', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaA }, body: PDF_A }), env);
  const [res1, res2] = await Promise.all([req1, req2]);
  assert.deepEqual([res1.status, res2.status].sort(), [200, 409]);
  assert.equal(store.get('database_lectures/lec-conc').data.version, 2);

  // Concurrent PUT with identical SHA-256
  const same1 = worker.fetch(new Request('https://worker.example/v1/pdfs/lec-conc', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaB }, body: PDF_B }), env);
  const same2 = worker.fetch(new Request('https://worker.example/v1/pdfs/lec-conc', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaB }, body: PDF_B }), env);
  const [s1, s2] = await Promise.all([same1, same2]);
  assert.deepEqual([s1.status, s2.status].sort(), [200, 409]);
  assert.equal(store.get('database_lectures/lec-conc').data.version, 3);

  // Concurrent replace + delete
  const putReq = worker.fetch(new Request('https://worker.example/v1/pdfs/lec-conc', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaA }, body: PDF_A }), env);
  const delReq = worker.fetch(new Request('https://worker.example/v1/pdfs/lec-conc', { method: 'DELETE', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin' } }), env);
  const [pRes, dRes] = await Promise.all([putReq, delReq]);
  assert.deepEqual([pRes.status, dRes.status].sort(), [200, 409]);
});

test('TC-26: expired lock takeover rejects stale worker commit and prevents stale lock release', async () => {
  const { store, repo } = createTransactionalFirestoreSimulator({
    'database_lectures/lec-stale': {
      lectureId: 'lec-stale', title: 'Stale', term: 'mid-term', chapter: 'Ch1', order: 1,
      status: 'published', r2Key: 'pdfs/v1.pdf', previousR2Key: null, version: 1,
      sha256: 'a'.repeat(64), byteSize: 10, mimeType: 'application/pdf',
      lockToken: 'stale-lock', lockExpiresAt: Date.now() - 5000,
      reconcileRequired: false, orphanR2Keys: [], updatedBy: SOLE_ADMIN_UID, createdAt: 1, updatedAt: 1,
    },
  });

  // Worker B takes over expired lock
  await repo.acquirePdfLock('lec-stale', { lockToken: 'fresh-lock' });
  assert.equal(store.get('database_lectures/lec-stale').data.lockToken, 'fresh-lock');

  // Stale Worker A tries to commit -> 409
  await assert.rejects(
    () => repo.commitPdfReplace('lec-stale', { lockToken: 'stale-lock', expectedVersion: 1, newR2Key: 'pdfs/v2.pdf', sha256: 'b'.repeat(64), byteSize: 20 }),
    (err) => err.status === 409,
  );

  // Stale Worker A tries to release lock -> returns false and preserves fresh-lock
  const released = await repo.releasePdfLock('lec-stale', 'stale-lock');
  assert.equal(released, false);
  assert.equal(store.get('database_lectures/lec-stale').data.lockToken, 'fresh-lock');
});


test('concurrent POST same lectureId + same sha256 (different operationId) returns 409 without deleting winner R2 object', async () => {
  const shaA = await sha256Hex(PDF_A);
  const { store, repo } = createTransactionalFirestoreSimulator();
  const objects = new Map();
  let deletedWinner = false;
  const bucket = {
    head: async (k) => { const o = objects.get(k); return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata } : null; },
    put: async (k, data, opts) => {
      if (opts?.onlyIf?.get('If-None-Match') === '*' && objects.has(k)) return null;
      await new Promise((r) => setTimeout(r, 20));
      if (objects.has(k)) return null;
      objects.set(k, { bytes: new Uint8Array(data), customMetadata: opts.customMetadata });
      return { size: data.byteLength };
    },
    delete: async (k) => {
      if (objects.get(k)?.customMetadata?.operationId === 'op-win') deletedWinner = true;
      return objects.delete(k);
    },
  };
  const worker = createImageWorker({
    verifyToken: async () => ({ sub: SOLE_ADMIN_UID, admin: true, auth_time: 100 }),
    makeRepository: () => repo,
  });
  const env = { IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', ALLOWED_ORIGINS: 'http://localhost:5173', PRIVATE_R2: bucket };
  const meta = btoa(JSON.stringify({ lectureId: 'same-id', title: 'Same', term: 'mid-term', status: 'published' })).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  const p1 = worker.fetch(new Request('https://worker.example/v1/pdfs', { method: 'POST', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaA, 'X-PDF-Metadata': meta, 'X-Operation-Id': 'op-win-001' }, body: PDF_A }), env);
  const p2 = worker.fetch(new Request('https://worker.example/v1/pdfs', { method: 'POST', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaA, 'X-PDF-Metadata': meta, 'X-Operation-Id': 'op-lose-002' }, body: PDF_A }), env);
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);
  assert.equal(deletedWinner, false);
  assert.equal(objects.size, 1);
  assert.equal(store.get('database_lectures/same-id').data.version, 1);
});

test('stale PUT waking up after lock takeover and v2 commit with same sha256 never deletes winner v2 object', async () => {
  const shaA = await sha256Hex(PDF_A);
  const shaB = await sha256Hex(PDF_B);
  const { store, repo } = createTransactionalFirestoreSimulator({
    'database_lectures/lec-takeover': {
      lectureId: 'lec-takeover', title: 'Takeover', term: 'mid-term', chapter: 'Ch1', order: 1,
      status: 'published', r2Key: 'pdfs/v1/database-lectures/lec-takeover/v1-init.pdf',
      previousR2Key: null, version: 1, sha256: shaA, byteSize: PDF_A.byteLength,
      mimeType: 'application/pdf', lockToken: null, lockExpiresAt: null,
      reconcileRequired: false, orphanR2Keys: [], updatedBy: SOLE_ADMIN_UID, createdAt: 1, updatedAt: 1,
    },
  });
  const objects = new Map([['pdfs/v1/database-lectures/lec-takeover/v1-init.pdf', { bytes: PDF_A, customMetadata: { sha256: shaA } }]]);
  let pauseFirstPut = true;
  let resumeFirstPut;
  const firstPutGate = new Promise((r) => { resumeFirstPut = r; });

  const bucket = {
    head: async (k) => { const o = objects.get(k); return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata } : null; },
    put: async (k, data, opts) => {
      if (opts?.onlyIf?.get?.('If-None-Match') === '*' && objects.has(k)) return null;
      objects.set(k, { bytes: new Uint8Array(data), customMetadata: opts.customMetadata });
      if (pauseFirstPut) {
        pauseFirstPut = false;
        // Simulate lock expiry while Worker A is stalled after R2 put
        const cur = store.get('database_lectures/lec-takeover');
        cur.data.lockExpiresAt = Date.now() - 1000;
        await firstPutGate;
      }
      return { size: data.byteLength };
    },
    delete: async (k) => objects.delete(k),
  };
  const worker = createImageWorker({
    verifyToken: async () => ({ sub: SOLE_ADMIN_UID, admin: true, auth_time: 100 }),
    makeRepository: () => repo,
  });
  const env = { IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', ALLOWED_ORIGINS: 'http://localhost:5173', PRIVATE_R2: bucket };

  const staleReq = worker.fetch(new Request('https://worker.example/v1/pdfs/lec-takeover', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaB }, body: PDF_B }), env);
  await new Promise((r) => setTimeout(r, 20));
  const winnerRes = await worker.fetch(new Request('https://worker.example/v1/pdfs/lec-takeover', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaB }, body: PDF_B }), env);
  assert.equal(winnerRes.status, 200);
  const winnerBody = await winnerRes.json();
  resumeFirstPut();
  const staleRes = await staleReq;
  assert.equal(staleRes.status, 409);
  assert.ok(objects.has(winnerBody.r2Key), 'Stale worker must NEVER delete winner v2 object');
});

test('PUT pre-put stall after lock expiry cannot overwrite or delete Worker B committed v2 object', async () => {
  const shaA = await sha256Hex(PDF_A);
  const shaB = await sha256Hex(PDF_B);
  const { store, repo } = createTransactionalFirestoreSimulator({
    'database_lectures/lec-preput': {
      lectureId: 'lec-preput', title: 'PrePut', term: 'mid-term', chapter: 'Ch1', order: 1,
      status: 'published', r2Key: 'pdfs/v1/database-lectures/lec-preput/v1-init.pdf',
      previousR2Key: null, version: 1, sha256: shaA, byteSize: PDF_A.byteLength,
      mimeType: 'application/pdf', lockToken: null, lockExpiresAt: null,
      reconcileRequired: false, orphanR2Keys: [], updatedBy: SOLE_ADMIN_UID, createdAt: 1, updatedAt: 1,
    },
  });

  const objects = new Map([['pdfs/v1/database-lectures/lec-preput/v1-init.pdf', { bytes: PDF_A, customMetadata: { sha256: shaA } }]]);
  let releaseWorkerA;
  const workerAGate = new Promise((r) => { releaseWorkerA = r; });
  let pauseFirstPut = true;
  const bucket = {
    head: async (k) => { const o = objects.get(k); return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata } : null; },
    get: async (k) => { const o = objects.get(k); return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata, body: new Blob([o.bytes]).stream() } : null; },
    put: async (k, data, opts) => {
      assert.equal(opts?.onlyIf?.get?.('If-None-Match'), '*', 'PUT must use conditional If-None-Match: *');
      if (pauseFirstPut) {
        pauseFirstPut = false;
        // Worker A acquired lock and stalled BEFORE writing to R2; expire its lock
        store.get('database_lectures/lec-preput').data.lockExpiresAt = Date.now() - 1000;
        await workerAGate;
      }
      if (objects.has(k)) return null;
      objects.set(k, { bytes: new Uint8Array(data), customMetadata: opts.customMetadata });
      return { size: data.byteLength };
    },
    delete: async (k) => objects.delete(k),
  };

  const worker = createImageWorker({
    verifyToken: async () => ({ sub: SOLE_ADMIN_UID, admin: true, auth_time: 100 }),
    makeRepository: () => repo,
  });
  const env = { IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', ALLOWED_ORIGINS: 'http://localhost:5173', PRIVATE_R2: bucket };

  const workerAReq = worker.fetch(new Request('https://worker.example/v1/pdfs/lec-preput', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaB }, body: PDF_B }), env);
  await new Promise((r) => setTimeout(r, 20));
  const workerBRes = await worker.fetch(new Request('https://worker.example/v1/pdfs/lec-preput', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaB }, body: PDF_B }), env);
  assert.equal(workerBRes.status, 200);
  const committed = await workerBRes.json();

  releaseWorkerA();
  const workerARes = await workerAReq;
  assert.equal(workerARes.status, 409);

  const doc = store.get('database_lectures/lec-preput').data;
  assert.equal(doc.version, 2);
  assert.equal(doc.r2Key, committed.r2Key);
  assert.equal(doc.sha256, shaB);
  assert.ok(objects.has(doc.r2Key), 'Committed R2 object must still exist');
  const stored = objects.get(doc.r2Key);
  assert.equal(stored.customMetadata.sha256, shaB);
  assert.ok(doc.r2Key.includes(stored.customMetadata.operationId), 'Owner metadata must remain Worker B lockToken');

  const getRes = await worker.fetch(new Request('https://worker.example/v1/pdfs/lec-preput', { method: 'GET', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin' } }), env);
  assert.equal(getRes.status, 200);
  assert.deepEqual(new Uint8Array(await getRes.arrayBuffer()), PDF_B);
});

test('PUT R2 conditional write null stops before Firestore commit; Firestore commit failure cleans orphan and releases lock', async () => {
  const shaA = await sha256Hex(PDF_A);
  const shaB = await sha256Hex(PDF_B);
  const { store, repo } = createTransactionalFirestoreSimulator({
    'database_lectures/lec-cond': {
      lectureId: 'lec-cond', title: 'Cond', term: 'mid-term', chapter: 'Ch1', order: 1,
      status: 'published', r2Key: 'pdfs/v1/database-lectures/lec-cond/v1-init.pdf',
      previousR2Key: null, version: 1, sha256: shaA, byteSize: PDF_A.byteLength,
      mimeType: 'application/pdf', lockToken: null, lockExpiresAt: null,
      reconcileRequired: false, orphanR2Keys: [], updatedBy: SOLE_ADMIN_UID, createdAt: 1, updatedAt: 1,
    },
  });

  const objects = new Map([['pdfs/v1/database-lectures/lec-cond/v1-init.pdf', { bytes: PDF_A, customMetadata: { sha256: shaA } }]]);
  let commitCalled = false;
  const origCommit = repo.commitPdfReplace.bind(repo);
  repo.commitPdfReplace = async (...args) => { commitCalled = true; return origCommit(...args); };

  const worker = createImageWorker({
    verifyToken: async () => ({ sub: SOLE_ADMIN_UID, admin: true, auth_time: 100 }),
    makeRepository: () => repo,
  });

  // Case 1: R2 conditional put returns null -> 409 without calling commitPdfReplace or deleting objects
  const envNullPut = {
    IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', ALLOWED_ORIGINS: 'http://localhost:5173',
    PRIVATE_R2: {
      head: async (k) => { const o = objects.get(k); return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata } : null; },
      put: async () => null,
      delete: async () => { throw new Error('Must not delete when put returned null'); },
    },
  };
  const nullRes = await worker.fetch(new Request('https://worker.example/v1/pdfs/lec-cond', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaB }, body: PDF_B }), envNullPut);
  assert.equal(nullRes.status, 409);
  assert.equal(commitCalled, false);
  assert.equal(store.get('database_lectures/lec-cond').data.lockToken, null);

  // Case 2: R2 put succeeds, then commitPdfReplace fails 503 -> deletes newR2Key, preserves v1, releases lock
  repo.commitPdfReplace = async () => { throw Object.assign(new Error('Firestore 503'), { status: 503 }); };
  const envFailCommit = {
    IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', ALLOWED_ORIGINS: 'http://localhost:5173',
    PRIVATE_R2: {
      head: async (k) => { const o = objects.get(k); return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata } : null; },
      put: async (k, d, o) => { objects.set(k, { bytes: new Uint8Array(d), customMetadata: o.customMetadata }); return { size: d.byteLength }; },
      delete: async (k) => objects.delete(k),
    },
  };
  const failRes = await worker.fetch(new Request('https://worker.example/v1/pdfs/lec-cond', { method: 'PUT', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', 'Content-Type': 'application/pdf', 'X-PDF-SHA256': shaB }, body: PDF_B }), envFailCommit);
  assert.equal(failRes.status, 503);
  assert.equal(objects.size, 1);
  assert.ok(objects.has('pdfs/v1/database-lectures/lec-cond/v1-init.pdf'));
  assert.equal(store.get('database_lectures/lec-cond').data.version, 1);
  assert.equal(store.get('database_lectures/lec-cond').data.lockToken, null);
});
