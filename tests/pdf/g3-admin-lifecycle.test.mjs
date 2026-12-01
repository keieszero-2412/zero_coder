import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createPdfWorkerFixture } from './pdf-worker-fixture.mjs';
import { createPdfApi } from '../../src/utils/pdfService.js';
import { SOLE_ADMIN_UID } from '../../src/utils/accessPolicy.js';
import { createFirestoreMetadata } from '../../workers/images/src/metadata.js';

const VALID_PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
const VALID_PDF_2 = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n%%EOF\n');

async function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function encodeMeta(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function createTransactionalMetaFixture(initialDocs = {}) {
  const store = new Map();
  let seq = 1;
  for (const [k, v] of Object.entries(initialDocs)) {
    store.set(k, { data: structuredClone(v), updateTime: `2026-11-24T00:00:0${seq++}Z` });
  }
  const activeTx = new Map();

  const encode = (v) =>
    v === null
      ? { nullValue: null }
      : Array.isArray(v)
        ? { arrayValue: { values: v.map(encode) } }
        : typeof v === 'string'
          ? { stringValue: v }
          : typeof v === 'boolean'
            ? { booleanValue: v }
            : typeof v === 'number'
              ? { integerValue: String(v) }
              : { mapValue: { fields: encodeFields(v) } };
  const encodeFields = (obj) =>
    Object.fromEntries(Object.entries(obj).filter(([, val]) => val !== undefined).map(([k, val]) => [k, encode(val)]));
  const decode = (v) =>
    'stringValue' in v
      ? v.stringValue
      : 'integerValue' in v
        ? Number(v.integerValue)
        : 'booleanValue' in v
          ? v.booleanValue
          : 'arrayValue' in v
            ? (v.arrayValue.values || []).map(decode)
            : 'mapValue' in v
              ? decodeFields(v.mapValue.fields || {})
              : null;
  const decodeFields = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]));

  const fetcher = async (url, options) => {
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
        if (w.currentDocument?.updateTime && cur?.updateTime !== w.currentDocument.updateTime) {
          return Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 409 });
        }
        if (w.delete) store.delete(target);
        else store.set(target, { data: decodeFields(w.update.fields), updateTime: `2026-11-24T00:00:${String(seq++).padStart(2, '0')}Z` });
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
      return rec
        ? Response.json({ name: url, fields: encodeFields(rec.data), updateTime: rec.updateTime })
        : new Response(null, { status: 404 });
    }
    return new Response(null, { status: 404 });
  };

  return {
    store,
    repo: createFirestoreMetadata({ FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }, fetcher),
  };
}

test('G3: metadata.js exposes transactional commitPdfMetadata and lock-aware clearPdfOrphans', async () => {
  const { store, repo } = createTransactionalMetaFixture({
    'database_lectures/lec-meta-1': {
      lectureId: 'lec-meta-1',
      title: 'Original Title',
      description: 'Desc',
      term: 'mid-term',
      chapter: 'Ch 1',
      order: 1,
      status: 'draft',
      r2Key: 'pdfs/v1/database-lectures/lec-meta-1/v1-aaa.pdf',
      previousR2Key: null,
      version: 1,
      sha256: 'a'.repeat(64),
      byteSize: 120,
      mimeType: 'application/pdf',
      lockToken: null,
      lockExpiresAt: null,
      reconcileRequired: true,
      orphanR2Keys: ['pdfs/v1/database-lectures/lec-meta-1/v0-old.pdf'],
      lastOperationId: null,
      updatedBy: SOLE_ADMIN_UID,
      createdAt: 100,
      updatedAt: 100,
    },
  });

  assert.equal(typeof repo.commitPdfMetadata, 'function');
  const lockToken = 'lock-meta-001';
  await repo.acquirePdfLock('lec-meta-1', { lockToken });
  const updated = await repo.commitPdfMetadata('lec-meta-1', {
    lockToken,
    metadataPatch: { status: 'published', title: 'Published Title', order: 2 },
    operationId: 'op-pub-001',
  });
  assert.equal(updated.status, 'published');
  assert.equal(updated.title, 'Published Title');
  assert.equal(updated.order, 2);
  assert.equal(updated.version, 1);
  assert.equal(updated.lockToken, null);
  assert.equal(store.get('database_lectures/lec-meta-1').data.lastOperationId, 'op-pub-001');

  const lockReconcile = 'lock-rec-001';
  await repo.acquirePdfLock('lec-meta-1', { lockToken: lockReconcile });
  await repo.clearPdfOrphans('lec-meta-1', ['pdfs/v1/database-lectures/lec-meta-1/v0-old.pdf'], { releaseLockToken: lockReconcile });
  const cleaned = store.get('database_lectures/lec-meta-1').data;
  assert.deepEqual(cleaned.orphanR2Keys, []);
  assert.equal(cleaned.reconcileRequired, false);
  assert.equal(cleaned.lockToken, null);
});

test('G3: Worker PUT JSON transitions draft -> published -> draft -> archived without re-uploading bytes', async () => {
  const f = createPdfWorkerFixture();
  f.repository.commitPdfMetadata = async (lectureId, { lockToken, metadataPatch = {}, operationId = null }) => {
    const doc = f.docs.get(lectureId);
    if (!doc) throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
    if (doc.status === 'deleting') throw Object.assign(new Error('Deleting'), { status: 409 });
    if (doc.lockToken !== lockToken) throw Object.assign(new Error('Lock mismatch'), { status: 409 });
    const next = {
      ...doc,
      ...metadataPatch,
      lectureId,
      lockToken: null,
      lockExpiresAt: null,
      lastOperationId: operationId,
      updatedBy: SOLE_ADMIN_UID,
      updatedAt: Date.now(),
    };
    f.docs.set(lectureId, next);
    return structuredClone(next);
  };

  const sha = await sha256Hex(VALID_PDF);
  const up = await f.call('', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/pdf',
      'X-PDF-SHA256': sha,
      'X-PDF-Metadata': encodeMeta({ lectureId: 'db-pub-01', title: 'Draft Lec', term: 'mid-term', chapter: 'Ch1', order: 1, status: 'draft' }),
    },
    body: VALID_PDF,
  });
  assert.equal(up.status, 201);
  const createdDoc = await up.json();

  // Member cannot GET draft yet
  const memberDraftGet = await f.call('/db-pub-01', { headers: { Authorization: 'Bearer member' } });
  assert.equal(memberDraftGet.status, 404);

  // Member cannot publish
  const memberPub = await f.call('/db-pub-01', {
    method: 'PUT',
    headers: { Authorization: 'Bearer member', 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'published', expectedUpdateTime: createdDoc.updateTime }),
  });
  assert.equal(memberPub.status, 403);

  // Admin publishes via JSON PUT (no binary bytes required)
  const pubRes = await f.call('/db-pub-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Operation-Id': 'op-publish-01' },
    body: JSON.stringify({ status: 'published', title: 'Published Lec', order: 3, expectedUpdateTime: createdDoc.updateTime }),
  });
  assert.equal(pubRes.status, 200);
  const pubDoc = await pubRes.json();
  assert.equal(pubDoc.status, 'published');
  assert.equal(pubDoc.title, 'Published Lec');
  assert.equal(pubDoc.order, 3);
  assert.equal(pubDoc.version, 1);

  // Member can now GET published lecture, and X-PDF-Version is exposed
  const memberGet = await f.call('/db-pub-01', { headers: { Authorization: 'Bearer member' } });
  assert.equal(memberGet.status, 200);
  assert.equal(memberGet.headers.get('x-pdf-version'), '1');
  assert.ok((memberGet.headers.get('access-control-expose-headers') || '').includes('X-PDF-Version'));

  // Idempotent retry returns 200
  const pubRetry = await f.call('/db-pub-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Operation-Id': 'op-publish-01' },
    body: JSON.stringify({ status: 'draft', expectedUpdateTime: pubDoc.updateTime }),
  });
  assert.equal(pubRetry.status, 200);
  assert.equal((await pubRetry.json()).status, 'published');

  // Empty patch rejected 400
  const emptyPatch = await f.call('/db-pub-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedUpdateTime: pubDoc.updateTime }),
  });
  assert.equal(emptyPatch.status, 400);

  // Unpublish back to draft -> member blocked 404 again
  const unpubRes = await f.call('/db-pub-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Operation-Id': 'op-unpublish-01' },
    body: JSON.stringify({ status: 'draft', expectedUpdateTime: pubDoc.updateTime }),
  });
  assert.equal(unpubRes.status, 200);
  const memberAfterUnpub = await f.call('/db-pub-01', { headers: { Authorization: 'Bearer member' } });
  assert.equal(memberAfterUnpub.status, 404);
});

test('G3: Worker POST /v1/pdfs/:lectureId/reconcile cleans orphanR2Keys without deleting active r2Key and handles 503 retry', async () => {
  const f = createPdfWorkerFixture();
  const baseClear = f.repository.clearPdfOrphans;
  f.repository.clearPdfOrphans = async (lectureId, cleanedKeys, opts = {}) => {
    await baseClear(lectureId, cleanedKeys);
    if (opts?.releaseLockToken) {
      await f.repository.releasePdfLock(lectureId, opts.releaseLockToken);
    }
    return f.docs.get(lectureId);
  };

  const sha1 = await sha256Hex(VALID_PDF);
  const sha2 = await sha256Hex(VALID_PDF_2);
  await f.call('', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/pdf',
      'X-PDF-SHA256': sha1,
      'X-PDF-Metadata': encodeMeta({ lectureId: 'db-rec-02', title: 'Orphan Check', term: 'mid-term', status: 'published' }),
    },
    body: VALID_PDF,
  });

  // Simulate R2 delete outage during PUT replace -> leaves orphan v1 key + active v2
  const origDelete = f.bucket.delete;
  f.bucket.delete = async () => { throw new Error('R2 delete blip'); };
  const repRes = await f.call('/db-rec-02', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf', 'X-PDF-SHA256': sha2 },
    body: VALID_PDF_2,
  });
  assert.equal(repRes.status, 200);
  const repDoc = await repRes.json();
  assert.equal(repDoc.reconcileRequired, true);
  assert.equal(repDoc.orphanR2Keys.length, 1);
  assert.equal(f.objects.size, 2);

  // Member forbidden from reconcile
  const memberRec = await f.call('/db-rec-02/reconcile', {
    method: 'POST',
    headers: { Authorization: 'Bearer member' },
  });
  assert.equal(memberRec.status, 403);

  // If R2 is still failing, reconcile returns 503 and releases lock
  const failRec = await f.call('/db-rec-02/reconcile', { method: 'POST' });
  assert.equal(failRec.status, 503);
  assert.equal(f.docs.get('db-rec-02').lockToken, null);
  assert.equal(f.docs.get('db-rec-02').reconcileRequired, true);

  // Restore R2 delete -> reconcile succeeds 200, keeps active v2 object, removes orphan
  f.bucket.delete = origDelete;
  const okRec = await f.call('/db-rec-02/reconcile', { method: 'POST' });
  assert.equal(okRec.status, 200);
  const okDoc = await okRec.json();
  assert.equal(okDoc.reconcileRequired, false);
  assert.deepEqual(okDoc.orphanR2Keys, []);
  assert.equal(f.objects.size, 1);
  assert.ok(f.objects.has(okDoc.r2Key), 'Active R2 object must never be deleted during reconcile');
});

test('G3: pdfService supports updatePdfMetadata, reconcilePdf, and byte-level download SHA fallback', async () => {
  const sha = await sha256Hex(VALID_PDF);
  const calls = [];
  const api = createPdfApi({
    auth: { currentUser: { uid: SOLE_ADMIN_UID, getIdToken: async () => 'tok' } },
    baseUrl: 'https://worker.example.com',
    enabled: true,
    fetcher: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/reconcile')) {
        return Response.json({ lectureId: 'db-01', reconcileRequired: false, orphanR2Keys: [] });
      }
      if (init.method === 'PUT') {
        return Response.json({ lectureId: 'db-01', status: 'published', version: 2 });
      }
      return new Response(VALID_PDF, { status: 200, headers: { 'x-pdf-version': '2' } });
    },
  });

  assert.equal(typeof api.updatePdfMetadata, 'function');
  assert.equal(typeof api.reconcilePdf, 'function');

  const metaUpdated = await api.updatePdfMetadata('db-01', {
    expectedUpdateTime: '2026-11-26T00:00:01.123456Z',
    metadata: { status: 'published' },
    operationId: 'op-meta-001',
  });
  assert.equal(metaUpdated.status, 'published');
  assert.equal(calls[0].init.method, 'PUT');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');

  const recRes = await api.reconcilePdf('db-01');
  assert.equal(recRes.reconcileRequired, false);
  assert.equal(calls[1].url, 'https://worker.example.com/v1/pdfs/db-01/reconcile');

  const dl = await api.downloadPdf('db-01');
  assert.equal(dl.version, 2);
  assert.equal(dl.sha256, sha);
});

test('G3: AdminPdfManager, PdfAnnotationLayer, and CSS satisfy lifecycle & touch-action contracts', () => {
  const adminSrc = fs.readFileSync('src/components/database/AdminPdfManager.jsx', 'utf8');
  const layerSrc = fs.readFileSync('src/components/pdf/PdfAnnotationLayer.jsx', 'utf8');
  const cssSrc = fs.readFileSync('src/styles/pdf-workspace.css', 'utf8');

  assert.match(adminSrc, /updatePdfMetadata/);
  assert.match(adminSrc, /reconcilePdf/);
  assert.match(adminSrc, /Publish|Unpublish/);
  assert.match(adminSrc, /aria-label="Lecture ID"/);
  assert.match(adminSrc, /aria-label="Title"/);
  assert.equal(adminSrc.includes('aria-label="Term"'), false, 'Upload form must not expose redundant Term dropdown');
  assert.match(adminSrc, /DEFAULT_LECTURE_TERM = 'mid-term'/, 'Upload form must pass default mid-term silently');
  assert.match(adminSrc, /aria-label="Select PDF file"[\s\S]*multiple/, 'Upload file input must allow multi-PDF selection');
  assert.ok(adminSrc.includes('data-testid="admin-pdf-batch-list"'), 'AdminPdfManager must render batch queue preview');
  assert.equal(adminSrc.includes("color: '#fff'"), false);
  assert.equal(adminSrc.includes("color: '#10b981'"), false);

  assert.match(layerSrc, /onLostPointerCapture/);
  assert.match(layerSrc, /onBlur/);
  assert.match(cssSrc, /touch-action:\s*none/);
});

test('G3 deep verification: partial R2 reconcile failure, stale lock takeover, Firestore 503 lock release, and Gray access', async () => {
  const f = createPdfWorkerFixture();
  const baseClear = f.repository.clearPdfOrphans;
  f.repository.clearPdfOrphans = async (lectureId, cleanedKeys, opts = {}) => {
    const cur = f.docs.get(lectureId);
    if (opts?.releaseLockToken && cur?.lockToken !== opts.releaseLockToken) {
      throw Object.assign(new Error('PDF lecture lock was lost or taken over.'), { status: 409 });
    }
    await baseClear(lectureId, cleanedKeys);
    if (opts?.releaseLockToken) {
      await f.repository.releasePdfLock(lectureId, opts.releaseLockToken);
    }
    return f.docs.get(lectureId);
  };
  f.repository.commitPdfMetadata = async (lectureId, { lockToken, metadataPatch = {}, operationId = null }) => {
    const doc = f.docs.get(lectureId);
    if (!doc) throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
    if (doc.status === 'deleting') throw Object.assign(new Error('Deleting'), { status: 409 });
    if (doc.lockToken !== lockToken) throw Object.assign(new Error('Lock mismatch'), { status: 409 });
    const next = { ...doc, ...metadataPatch, lectureId, lockToken: null, lockExpiresAt: null, lastOperationId: operationId, updatedAt: Date.now() };
    f.docs.set(lectureId, next);
    return structuredClone(next);
  };

  const sha = await sha256Hex(VALID_PDF);
  await f.call('', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/pdf',
      'X-PDF-SHA256': sha,
      'X-PDF-Metadata': encodeMeta({ lectureId: 'db-deep-01', title: 'Deep', term: 'mid-term', status: 'published' }),
    },
    body: VALID_PDF,
  });

  // Seed 2 orphan keys (one deletes, one fails) + verify active r2Key is never touched
  const activeKey = f.docs.get('db-deep-01').r2Key;
  f.objects.set('pdfs/v1/orphan-ok.pdf', { bytes: VALID_PDF, customMetadata: {} });
  f.objects.set('pdfs/v1/orphan-fail.pdf', { bytes: VALID_PDF, customMetadata: {} });
  f.docs.get('db-deep-01').orphanR2Keys = ['pdfs/v1/orphan-ok.pdf', 'pdfs/v1/orphan-fail.pdf', activeKey];
  f.docs.get('db-deep-01').reconcileRequired = true;

  const origDelete = f.bucket.delete;
  f.bucket.delete = async (k) => {
    if (k === 'pdfs/v1/orphan-fail.pdf') throw new Error('Transient R2 error');
    return origDelete(k);
  };

  const partial = await f.call('/db-deep-01/reconcile', { method: 'POST' });
  assert.equal(partial.status, 503);
  const afterPartial = f.docs.get('db-deep-01');
  assert.deepEqual(afterPartial.orphanR2Keys, ['pdfs/v1/orphan-fail.pdf']);
  assert.equal(afterPartial.reconcileRequired, true);
  assert.equal(afterPartial.lockToken, null, 'Lock must be released on partial reconcile 503');
  assert.equal(f.objects.has('pdfs/v1/orphan-ok.pdf'), false);
  assert.equal(f.objects.has(activeKey), true, 'Active R2 object must remain intact');

  // Retry succeeds and clears remaining orphan without deleting activeKey
  f.bucket.delete = origDelete;
  const fullRec = await f.call('/db-deep-01/reconcile', { method: 'POST' });
  assert.equal(fullRec.status, 200);
  const afterFull = await fullRec.json();
  assert.deepEqual(afterFull.orphanR2Keys, []);
  assert.equal(afterFull.reconcileRequired, false);
  assert.equal(f.objects.has(activeKey), true);

  // Concurrent lock contention on PUT JSON and POST /reconcile -> 409
  const currentMeta = f.docs.get('db-deep-01');
  await f.repository.acquirePdfLock('db-deep-01', { lockToken: 'other-worker-lock' });
  const lockedPut = await f.call('/db-deep-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'draft', expectedUpdateTime: currentMeta.updateTime }),
  });
  assert.equal(lockedPut.status, 409);
  const lockedRec = await f.call('/db-deep-01/reconcile', { method: 'POST' });
  assert.equal(lockedRec.status, 409);
  await f.repository.releasePdfLock('db-deep-01', 'other-worker-lock');

  // Firestore commit failure during PUT JSON releases lock
  const origCommit = f.repository.commitPdfMetadata;
  f.repository.commitPdfMetadata = async () => { throw Object.assign(new Error('FS 503'), { status: 503 }); };
  const fsFailPut = await f.call('/db-deep-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'draft', expectedUpdateTime: f.docs.get('db-deep-01').updateTime }),
  });
  assert.equal(fsFailPut.status, 503);
  assert.equal(f.docs.get('db-deep-01').lockToken, null);
  f.repository.commitPdfMetadata = origCommit;

  // Member (Blue/Gray) reads published (200), cannot mutate (403), Red denied (403)
  const memberGet = await f.call('/db-deep-01', { headers: { Authorization: 'Bearer member' } });
  assert.equal(memberGet.status, 200);
  const redGet = await f.call('/db-deep-01', { headers: { Authorization: 'Bearer red' } });
  assert.equal(redGet.status, 403);
});

test('G3 deep verification: downloadPdf reportedVersion & DatabaseLecturesView version guard', async () => {
  const apiNoHeader = createPdfApi({
    auth: { currentUser: { uid: SOLE_ADMIN_UID, getIdToken: async () => 'tok' } },
    baseUrl: 'https://worker.example.com',
    enabled: true,
    fetcher: async () => new Response(VALID_PDF, { status: 200 }),
  });
  const resNoHeader = await apiNoHeader.downloadPdf('db-01');
  assert.equal(resNoHeader.version, 1);
  assert.equal(resNoHeader.reportedVersion, null);

  const apiWithVersion = createPdfApi({
    auth: { currentUser: { uid: SOLE_ADMIN_UID, getIdToken: async () => 'tok' } },
    baseUrl: 'https://worker.example.com',
    enabled: true,
    fetcher: async () => new Response(VALID_PDF, { status: 200, headers: { 'x-pdf-version': '1' } }),
  });
  const resWithVersion = await apiWithVersion.downloadPdf('db-01');
  assert.equal(resWithVersion.reportedVersion, 1);

  const viewSrc = fs.readFileSync('src/components/database/DatabaseLecturesView.jsx', 'utf8');
  assert.match(viewSrc, /result\.reportedVersion/);
  assert.match(viewSrc, /Lecture PDF version mismatch/);
});

test('B2.1: PUT /v1/pdfs/:lectureId enforces expectedUpdateTime (a-f, concurrency, lock cleanup, auth before updateTime)', async () => {
  const f = createPdfWorkerFixture();
  const sha = await sha256Hex(VALID_PDF);
  const up = await f.call('', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/pdf',
      'X-PDF-SHA256': sha,
      'X-PDF-Metadata': encodeMeta({ lectureId: 'db-b21-01', title: 'Initial Title', term: 'mid-term', chapter: 'Ch1', order: 1, status: 'draft' }),
    },
    body: VALID_PDF,
  });
  assert.equal(up.status, 201);
  const created = await up.json();
  assert.equal(typeof created.updateTime, 'string');

  // Non-admin never receives currentUpdateTime in error payload
  const memberGetMeta = await f.call('/db-b21-01?metadata=1', { headers: { Authorization: 'Bearer member' } });
  assert.equal(memberGetMeta.status, 403);
  const memberPut = await f.call('/db-b21-01', {
    method: 'PUT',
    headers: { Authorization: 'Bearer member', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Hack', expectedUpdateTime: '2026-01-01T00:00:00.000000Z' }),
  });
  assert.equal(memberPut.status, 403);
  const memberErr = await memberPut.json();
  assert.equal(memberErr.currentUpdateTime, undefined);

  // (c) Missing or malformed expectedUpdateTime -> 400 with sanitized error code
  for (const badBody of [
    { title: 'No Timestamp' },
    { title: 'Empty', expectedUpdateTime: '' },
    { title: 'Bad Format', expectedUpdateTime: 'not-a-timestamp' },
    { title: 'Bad Date', expectedUpdateTime: '2026-02-30T12:00:00.000000Z' },
    { title: 'Non-UTC', expectedUpdateTime: '2026-11-26T00:00:01+07:00' },
  ]) {
    const res400 = await f.call('/db-b21-01', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(badBody),
    });
    assert.equal(res400.status, 400);
    const err400 = await res400.json();
    assert.equal(err400.code, 'INVALID_EXPECTED_UPDATE_TIME');
    assert.equal(f.docs.get('db-b21-01').lockToken, null);
  }

  // (a) Matching expectedUpdateTime -> 200 OK, updateTime advances
  const t0 = created.updateTime;
  const okRes = await f.call('/db-b21-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Updated B', status: 'published', expectedUpdateTime: t0 }),
  });
  assert.equal(okRes.status, 200);
  const okDoc = await okRes.json();
  assert.equal(okDoc.title, 'Updated B');
  assert.equal(okDoc.status, 'published');
  assert.notEqual(okDoc.updateTime, t0);
  const t1 = okDoc.updateTime;

  // (b) Stale expectedUpdateTime -> 409, zero document mutation, lock released
  const staleRes = await f.call('/db-b21-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Stale A', expectedUpdateTime: t0 }),
  });
  assert.equal(staleRes.status, 409);
  const staleBody = await staleRes.json();
  assert.equal(staleBody.code, 'STALE_UPDATE_TIME');
  assert.equal(staleBody.currentUpdateTime, t1);
  assert.equal(f.docs.get('db-b21-01').title, 'Updated B');
  assert.equal(f.docs.get('db-b21-01').lockToken, null);

  // (d) Well-formed but reformatted/truncated timestamp -> 409
  const truncatedTs = t1.replace(/\.\d+Z$/, 'Z');
  assert.notEqual(truncatedTs, t1);
  const truncRes = await f.call('/db-b21-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Truncated', expectedUpdateTime: truncatedTs }),
  });
  assert.equal(truncRes.status, 409);
  assert.equal((await truncRes.json()).code, 'STALE_UPDATE_TIME');
  assert.equal(f.docs.get('db-b21-01').lockToken, null);

  // (f) Lock proof: after 409, immediate valid PUT with fresh updateTime succeeds
  const after409Res = await f.call('/db-b21-01', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'After 409', expectedUpdateTime: t1 }),
  });
  assert.equal(after409Res.status, 200);
  const t2 = (await after409Res.json()).updateTime;

  // (e) Concurrency: two parallel PUTs with same valid expectedUpdateTime -> one 200, one 409
  const [p1, p2] = await Promise.all([
    f.call('/db-b21-01', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Winner One', expectedUpdateTime: t2 }),
    }),
    f.call('/db-b21-01', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Winner Two', expectedUpdateTime: t2 }),
    }),
  ]);
  const statuses = [p1.status, p2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);
  const winnerBody = p1.status === 200 ? await p1.json() : await p2.json();
  assert.equal(f.docs.get('db-b21-01').title, winnerBody.title);
  assert.equal(f.docs.get('db-b21-01').lockToken, null);
});

test('B2.1: Firestore metadata.js passes currentDocument.updateTime precondition in acquirePdfLock', async () => {
  const { store, repo } = createTransactionalMetaFixture({
    'database_lectures/lec-precond': {
      lectureId: 'lec-precond',
      title: 'Precond',
      description: '',
      term: 'mid-term',
      chapter: 'Ch 1',
      order: 1,
      status: 'draft',
      r2Key: 'pdfs/v1/lec-precond.pdf',
      previousR2Key: null,
      version: 1,
      sha256: 'b'.repeat(64),
      byteSize: 100,
      mimeType: 'application/pdf',
      lockToken: null,
      lockExpiresAt: null,
      reconcileRequired: false,
      orphanR2Keys: [],
      lastOperationId: null,
      updatedBy: SOLE_ADMIN_UID,
      createdAt: 100,
      updatedAt: 100,
    },
  });
  const meta0 = await repo.getPdfWithMeta('lec-precond');
  assert.equal(typeof meta0.updateTime, 'string');

  await assert.rejects(
    () => repo.acquirePdfLock('lec-precond', { lockToken: 'tok-stale', expectedUpdateTime: '2026-11-24T00:00:00Z' }),
    (err) => err.status === 409 && err.code === 'STALE_UPDATE_TIME' && err.currentUpdateTime === meta0.updateTime
  );
  assert.equal(store.get('database_lectures/lec-precond').data.lockToken, null);

  await repo.acquirePdfLock('lec-precond', { lockToken: 'tok-ok', expectedUpdateTime: meta0.updateTime });
  const committed = await repo.commitPdfMetadata('lec-precond', {
    lockToken: 'tok-ok',
    metadataPatch: { title: 'Precond Updated' },
  });
  assert.equal(committed.title, 'Precond Updated');
  assert.notEqual(committed.updateTime, meta0.updateTime);
});
