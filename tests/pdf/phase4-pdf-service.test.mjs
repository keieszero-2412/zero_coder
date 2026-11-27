import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  MAX_PDF_BYTES,
  createPdfApi,
  encodePdfMetadataHeader,
  preparePdfPayload,
} from '../../src/utils/pdfService.js';

const SAMPLE_PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const SAMPLE_SHA = createHash('sha256').update(SAMPLE_PDF).digest('hex');

function makeAuth(uid = 'y2umaD5NGygETtZEnuuUzus6j4i2', token = 'tok-admin') {
  return {
    currentUser: {
      uid,
      getIdToken: async () => token,
    },
  };
}

test('preparePdfPayload validates %PDF- magic header, size cap, and SHA-256', async () => {
  await assert.rejects(() => preparePdfPayload(new Uint8Array(0)), /empty/);
  await assert.rejects(() => preparePdfPayload(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), /%PDF-/);
  await assert.rejects(() => preparePdfPayload(new Uint8Array(MAX_PDF_BYTES + 1)), /20 MiB/);

  const prepared = await preparePdfPayload(SAMPLE_PDF);
  assert.equal(prepared.byteSize, SAMPLE_PDF.byteLength);
  assert.equal(prepared.sha256, SAMPLE_SHA);
});

test('createPdfApi rejects insecure URLs and sends POST/PUT/DELETE/GET with progress & UTF-8 metadata', async () => {
  assert.throws(() => createPdfApi({ auth: makeAuth(), baseUrl: 'http://evil.example.com', enabled: true }), /HTTPS/);

  const calls = [];
  const stages = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    if (init.method === 'POST') {
      return new Response(JSON.stringify({ lectureId: 'db-01', title: 'Cơ sở dữ liệu', version: 1 }), { status: 201 });
    }
    if (init.method === 'PUT') {
      return new Response(JSON.stringify({ lectureId: 'db-01', title: 'Cơ sở dữ liệu', version: 2 }), { status: 200 });
    }
    if (init.method === 'DELETE') {
      return new Response(JSON.stringify({ lectureId: 'db-01', deleted: true }), { status: 200 });
    }
    return new Response(SAMPLE_PDF, {
      status: 200,
      headers: { 'x-pdf-version': '2', 'x-pdf-sha256': SAMPLE_SHA },
    });
  };

  const api = createPdfApi({
    auth: makeAuth(),
    baseUrl: 'https://worker.example.com/',
    enabled: true,
    fetcher,
  });

  const uploaded = await api.uploadPdf({
    file: SAMPLE_PDF,
    metadata: { lectureId: 'db-01', title: 'Cơ sở dữ liệu', term: 'mid-term', chapter: 'Ch 1', order: 1, status: 'published' },
    operationId: 'op-upload-001',
    onProgress: (p) => stages.push(p.stage),
  });
  assert.equal(uploaded.version, 1);
  assert.equal(calls[0].url, 'https://worker.example.com/v1/pdfs');
  assert.equal(calls[0].init.headers['X-PDF-SHA256'], SAMPLE_SHA);
  assert.equal(calls[0].init.headers['X-Operation-Id'], 'op-upload-001');
  assert.equal(
    calls[0].init.headers['X-PDF-Metadata'],
    encodePdfMetadataHeader({ lectureId: 'db-01', title: 'Cơ sở dữ liệu', term: 'mid-term', chapter: 'Ch 1', order: 1, status: 'published' })
  );
  assert.deepEqual(stages, ['preparing', 'uploading', 'done']);

  const replaced = await api.replacePdf('db-01', { file: SAMPLE_PDF, metadata: { status: 'published' }, operationId: 'op-replace-001' });
  assert.equal(replaced.version, 2);
  assert.equal(calls[1].url, 'https://worker.example.com/v1/pdfs/db-01');

  const downloaded = await api.downloadPdf('db-01');
  assert.equal(downloaded.version, 2);
  assert.equal(downloaded.sha256, SAMPLE_SHA);
  assert.deepEqual(downloaded.bytes, SAMPLE_PDF);

  const deleted = await api.deletePdf('db-01');
  assert.equal(deleted.deleted, true);
  assert.equal(calls[3].init.method, 'DELETE');
});

test('createPdfApi surfaces 409 Conflict and 503 Reconciliation errors clearly and guards account switches', async () => {
  const api409 = createPdfApi({
    auth: makeAuth(),
    baseUrl: 'https://worker.example.com',
    enabled: true,
    fetcher: async () => new Response(JSON.stringify({ error: 'PDF lecture is locked by another operation.' }), { status: 409 }),
  });
  await assert.rejects(
    () => api409.replacePdf('db-01', { file: SAMPLE_PDF }),
    (err) => err.status === 409 && err.code === 'CONFLICT_409' && /locked/.test(err.message)
  );

  const api503 = createPdfApi({
    auth: makeAuth(),
    baseUrl: 'https://worker.example.com',
    enabled: true,
    fetcher: async () => new Response(JSON.stringify({ error: 'R2 cleanup incomplete; retry.' }), { status: 503 }),
  });
  await assert.rejects(
    () => api503.deletePdf('db-01'),
    (err) => err.status === 503 && err.code === 'RECONCILE_503' && /incomplete/.test(err.message)
  );

  const switchingAuth = {
    currentUser: {
      uid: 'y2umaD5NGygETtZEnuuUzus6j4i2',
      getIdToken: async () => {
        switchingAuth.currentUser = { uid: 'other-user' };
        return 'tok';
      },
    },
  };
  const apiSwitch = createPdfApi({ auth: switchingAuth, baseUrl: 'https://worker.example.com', enabled: true });
  await assert.rejects(() => apiSwitch.deletePdf('db-01'), /Account changed/);
});

test('AdminPdfManager and AdminPanel enforce verified Sole Admin gate (TC-11 / TC-12 guard)', () => {
  const managerSrc = readFileSync(new URL('../../src/components/database/AdminPdfManager.jsx', import.meta.url), 'utf8');
  const panelSrc = readFileSync(new URL('../../src/components/AdminPanel.jsx', import.meta.url), 'utf8');

  assert.match(managerSrc, /currentUser\?\.uid === SOLE_ADMIN_UID/);
  assert.match(managerSrc, /currentUser\?\.role === 'Admin'/);
  assert.match(managerSrc, /currentUser\?\.adminClaimVerified === true/);
  assert.match(managerSrc, /if \(!isVerifiedSoleAdmin\) return null;/);
  assert.match(panelSrc, /isVerifiedSoleAdmin && \(\s*<TabButton[\s\S]*database-pdfs/);
  assert.match(panelSrc, /activeTab === 'database-pdfs' && isVerifiedSoleAdmin/);
});

