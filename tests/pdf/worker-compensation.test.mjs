import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPdfWorkerFixture } from './worker-pdfs.test.mjs';

const VALID_PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function encodeMeta(obj) {
  return btoa(JSON.stringify(obj)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

test('TC-17: Firestore failure after R2 put triggers compensation R2 delete leaving 0 orphans', async () => {
  const f = createPdfWorkerFixture();
  f.repository.createPdf = async () => { throw Object.assign(new Error('Simulated Firestore 503'), { status: 503 }); };
  const sha = await sha256Hex(VALID_PDF);

  const res = await f.call('', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', 'X-PDF-SHA256': sha, 'X-PDF-Metadata': encodeMeta({ lectureId: 'comp-01', title: 'Comp', term: 'mid-term' }) },
    body: VALID_PDF,
  });
  assert.equal(res.status, 503);
  assert.equal(f.objects.size, 0, 'Compensation delete must remove R2 object on Firestore failure');
  assert.equal(f.docs.size, 0);
});

test('TC-19: interrupted upload (content-length mismatch / aborted body) writes nothing to R2 or Firestore', async () => {
  const f = createPdfWorkerFixture();
  const sha = await sha256Hex(VALID_PDF);

  const res = await f.call('', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Length': String(VALID_PDF.byteLength + 50),
      'X-PDF-SHA256': sha,
      'X-PDF-Metadata': encodeMeta({ lectureId: 'abort-01', title: 'Abort', term: 'mid-term' }),
    },
    body: VALID_PDF,
  });
  assert.equal(res.status, 400);
  assert.equal(f.objects.size, 0);
  assert.equal(f.docs.size, 0);
});

test('TC-22: R2 deletion failure keeps status=deleting + reconcileRequired=true and retry DELETE cleans up', async () => {
  const f = createPdfWorkerFixture();
  const sha = await sha256Hex(VALID_PDF);
  const up = await f.call('', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', 'X-PDF-SHA256': sha, 'X-PDF-Metadata': encodeMeta({ lectureId: 'rec-01', title: 'Reconcile', term: 'mid-term', status: 'published' }) },
    body: VALID_PDF,
  });
  assert.equal(up.status, 201);

  const originalDelete = f.bucket.delete;
  f.bucket.delete = async () => { throw new Error('Simulated R2 outage'); };

  const failDel = await f.call('/rec-01', { method: 'DELETE' });
  assert.equal(failDel.status, 503);
  const doc = f.docs.get('rec-01');
  assert.equal(doc.status, 'deleting');
  assert.equal(doc.reconcileRequired, true);
  assert.equal(doc.orphanR2Keys.length, 1);

  // Member GET must return 404 while deleting
  const memberGet = await f.call('/rec-01', { headers: { Authorization: 'Bearer member' } });
  assert.equal(memberGet.status, 404);

  // Retry DELETE after R2 recovers
  f.bucket.delete = originalDelete;
  const retryDel = await f.call('/rec-01', { method: 'DELETE' });
  assert.equal(retryDel.status, 200);
  assert.equal(f.objects.size, 0);
  assert.equal(f.docs.size, 0);
});

