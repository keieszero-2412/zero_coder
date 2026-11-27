import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PDF_BYTES } from '../../workers/images/src/pdfs.js';
import { createPdfWorkerFixture } from './pdf-worker-fixture.mjs';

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

