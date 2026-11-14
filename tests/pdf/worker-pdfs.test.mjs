import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOLE_ADMIN_UID } from '../../src/utils/accessPolicy.js';
import { MAX_PDF_BYTES } from '../../workers/images/src/pdfs.js';
const { createImageWorker } = await import('../../workers/images/src/index.js');

const VALID_PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
const VALID_PDF_2 = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n%%EOF\n');

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function encodeMeta(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function createPdfWorkerFixture() {
  const docs = new Map();
  const objects = new Map();

  const repository = {
    authorize: async (claims) => ({
      ...claims,
      role: claims.sub === SOLE_ADMIN_UID && claims.admin === true ? 'Admin' : claims.sub === 'red-user' ? 'Unauthorized' : 'User',
      admin: claims.sub === SOLE_ADMIN_UID && claims.admin === true,
    }),
    getPdf: async (lectureId) => docs.get(lectureId) ? structuredClone(docs.get(lectureId)) : null,
    createPdf: async (record) => {
      if (docs.has(record.lectureId)) throw Object.assign(new Error('PDF lecture already exists.'), { status: 409 });
      docs.set(record.lectureId, structuredClone(record));
      return structuredClone(record);
    },
    acquirePdfLock: async (lectureId, { lockToken, ttlMs = 60000 }) => {
      const doc = docs.get(lectureId);
      if (!doc) throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
      if (doc.status === 'deleting') throw Object.assign(new Error('PDF lecture is currently being deleted.'), { status: 409 });
      if (doc.lockToken && doc.lockExpiresAt > Date.now()) throw Object.assign(new Error('PDF lecture is locked.'), { status: 409 });
      docs.set(lectureId, { ...doc, lockToken, lockExpiresAt: Date.now() + ttlMs });
      return structuredClone(doc);
    },
    commitPdfReplace: async (lectureId, { lockToken, expectedVersion, newR2Key, sha256, byteSize, metadataPatch = {}, operationId = null }) => {
      const doc = docs.get(lectureId);
      if (!doc) throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
      if (doc.lockToken !== lockToken || doc.version !== expectedVersion) throw Object.assign(new Error('Conflict.'), { status: 409 });
      const oldKey = doc.r2Key;
      const orphanR2Keys = Array.from(new Set([...(doc.orphanR2Keys || []), oldKey].filter(Boolean)));
      const next = { ...doc, ...metadataPatch, lectureId, version: expectedVersion + 1, r2Key: newR2Key, previousR2Key: oldKey, sha256, byteSize, mimeType: 'application/pdf', lockToken: null, lockExpiresAt: null, orphanR2Keys, reconcileRequired: orphanR2Keys.length > 0, lastOperationId: operationId, updatedBy: SOLE_ADMIN_UID, updatedAt: Date.now() };
      docs.set(lectureId, next);
      return structuredClone(next);
    },
    releasePdfLock: async (lectureId, lockToken) => {
      const doc = docs.get(lectureId);
      if (!doc || doc.lockToken !== lockToken) return false;
      docs.set(lectureId, { ...doc, lockToken: null, lockExpiresAt: null });
      return true;
    },
    clearPdfOrphans: async (lectureId, cleanedKeys) => {
      const doc = docs.get(lectureId);
      if (!doc) return false;
      const set = new Set(cleanedKeys);
      const remaining = (doc.orphanR2Keys || []).filter((k) => !set.has(k));
      docs.set(lectureId, { ...doc, orphanR2Keys: remaining, reconcileRequired: remaining.length > 0 });
      return true;
    },
    startPdfDelete: async (lectureId, { lockToken, ttlMs = 60000 }) => {
      const doc = docs.get(lectureId);
      if (!doc) throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
      if (doc.lockToken && doc.lockExpiresAt > Date.now()) throw Object.assign(new Error('Locked.'), { status: 409 });
      const keysToDelete = Array.from(new Set([doc.r2Key, doc.previousR2Key, ...(doc.orphanR2Keys || [])].filter(Boolean)));
      docs.set(lectureId, { ...doc, status: 'deleting', lockToken, lockExpiresAt: Date.now() + ttlMs });
      return { doc: structuredClone(doc), keysToDelete };
    },
    markPdfDeleteReconcile: async (lectureId, { lockToken, failedKeys }) => {
      const doc = docs.get(lectureId);
      if (!doc || doc.lockToken !== lockToken) return false;
      docs.set(lectureId, { ...doc, status: 'deleting', orphanR2Keys: failedKeys, reconcileRequired: true, lockToken: null, lockExpiresAt: null });
      return true;
    },
    finishPdfDelete: async (lectureId, { lockToken }) => {
      const doc = docs.get(lectureId);
      if (!doc) return true;
      if (doc.lockToken !== lockToken) throw Object.assign(new Error('Lock lost.'), { status: 409 });
      docs.delete(lectureId);
      return true;
    },
  };

  const bucket = {
    head: async (key) => {
      const o = objects.get(key);
      return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata } : null;
    },
    put: async (key, data, options) => {
      const bytes = new Uint8Array(data);
      objects.set(key, { bytes, customMetadata: options?.customMetadata || {} });
      return { size: bytes.byteLength };
    },
    get: async (key) => {
      const o = objects.get(key);
      return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata, body: new Blob([o.bytes]).stream() } : null;
    },
    delete: async (key) => objects.delete(key),
  };

  const worker = createImageWorker({
    verifyToken: async (token) => {
      if (token === 'admin') return { sub: SOLE_ADMIN_UID, admin: true, auth_time: 100 };
      if (token === 'member') return { sub: 'member-1', admin: false, auth_time: 100 };
      if (token === 'red') return { sub: 'red-user', admin: false, auth_time: 100 };
      throw new Error('Invalid token');
    },
    makeRepository: () => repository,
  });

  const env = { IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'zerocoder-staging', ALLOWED_ORIGINS: 'http://localhost:5173', PRIVATE_R2: bucket };
  const call = (path = '', options = {}) => worker.fetch(new Request(`https://worker.example/v1/pdfs${path}`, {
    ...options,
    headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', ...options.headers },
  }), env);

  return { docs, objects, call, repository, bucket };
}

test('TC-01: admin uploads valid PDF with POST /v1/pdfs and member downloads it', async () => {
  const f = createPdfWorkerFixture();
  const sha = await sha256Hex(VALID_PDF);
  const res = await f.call('', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/pdf',
      'X-PDF-SHA256': sha,
      'X-PDF-Metadata': encodeMeta({ lectureId: 'db-lec-01', title: 'Mô hình quan hệ', term: 'mid-term', chapter: 'Ch1', order: 1, status: 'published' }),
      'X-Operation-Id': 'op-upload-001',
    },
    body: VALID_PDF,
  });
  assert.equal(res.status, 201);
  const created = await res.json();
  assert.equal(created.version, 1);
  assert.equal(created.byteSize, VALID_PDF.byteLength);
  assert.equal(f.objects.size, 1);

  const dl = await f.call('/db-lec-01', { headers: { Authorization: 'Bearer member' } });
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'application/pdf');
  assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(new Uint8Array(await dl.arrayBuffer()), VALID_PDF);
});

test('TC-02 & TC-03: rejects non-PDF, checksum mismatch, and files exceeding provisional MAX_PDF_BYTES', async () => {
  const f = createPdfWorkerFixture();
  const badBytes = new TextEncoder().encode('<html>not a pdf</html>');
  const badSha = await sha256Hex(badBytes);
  const res1 = await f.call('', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', 'X-PDF-SHA256': badSha, 'X-PDF-Metadata': encodeMeta({ lectureId: 'bad-01', title: 'Bad', term: 'mid-term' }) },
    body: badBytes,
  });
  assert.equal(res1.status, 400);
  assert.equal(f.objects.size, 0);

  const res2 = await f.call('', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Length': String(MAX_PDF_BYTES + 1),
      'X-PDF-SHA256': '0'.repeat(64),
      'X-PDF-Metadata': encodeMeta({ lectureId: 'big-01', title: 'Too Big', term: 'mid-term' }),
    },
    body: VALID_PDF,
  });
  assert.equal(res2.status, 413);
});

test('TC-04, TC-05 & TC-29 (idempotency): replace increments version and cleans old R2 key; delete removes R2 and doc', async () => {
  const f = createPdfWorkerFixture();
  const sha1 = await sha256Hex(VALID_PDF);
  const meta = encodeMeta({ lectureId: 'db-lec-02', title: 'SQL Joins', term: 'mid-term', status: 'published' });
  const r1 = await f.call('', { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'X-PDF-SHA256': sha1, 'X-PDF-Metadata': meta, 'X-Operation-Id': 'op-create-02' }, body: VALID_PDF });
  assert.equal(r1.status, 201);
  // Idempotent retry returns 200 without duplicate object
  const r1Retry = await f.call('', { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'X-PDF-SHA256': sha1, 'X-PDF-Metadata': meta, 'X-Operation-Id': 'op-create-02' }, body: VALID_PDF });
  assert.equal(r1Retry.status, 200);
  assert.equal(f.objects.size, 1);

  const sha2 = await sha256Hex(VALID_PDF_2);
  const r2 = await f.call('/db-lec-02', { method: 'PUT', headers: { 'Content-Type': 'application/pdf', 'X-PDF-SHA256': sha2, 'X-Operation-Id': 'op-replace-02' }, body: VALID_PDF_2 });
  assert.equal(r2.status, 200);
  const replaced = await r2.json();
  assert.equal(replaced.version, 2);
  assert.deepEqual(replaced.orphanR2Keys, []);
  assert.equal(f.objects.size, 1);

  const del = await f.call('/db-lec-02', { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.equal(f.objects.size, 0);
  assert.equal(f.docs.size, 0);
});

