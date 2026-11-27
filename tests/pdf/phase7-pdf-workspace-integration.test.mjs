import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createPdfApi } from '../../src/utils/pdfService.js';
import {
  PDF_WORKSPACE_STORE,
  computePdfSha256,
  makeWorkspaceKey,
} from '../../src/utils/pdf/pdfWorkspaceDb.js';

const ROOT = process.cwd();

test('pdfService.downloadPdf rejects empty PDFs and SHA-256 header mismatches', async () => {
  const validBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
  const validSha256 = await computePdfSha256(validBytes);

  const mockAuth = {
    currentUser: {
      uid: 'user-1',
      getIdToken: async () => 'token-user-1',
    },
  };

  const apiEmpty = createPdfApi({
    auth: mockAuth,
    baseUrl: 'https://api.zerocoder.example',
    enabled: true,
    fetcher: async () =>
      new Response(new Uint8Array(0), {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'x-pdf-sha256': validSha256,
        },
      }),
  });

  await assert.rejects(
    () => apiEmpty.downloadPdf('db-lec-1'),
    /Downloaded PDF is empty/i
  );

  const apiCorrupt = createPdfApi({
    auth: mockAuth,
    baseUrl: 'https://api.zerocoder.example',
    enabled: true,
    fetcher: async () =>
      new Response(validBytes, {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'x-pdf-sha256': '0'.repeat(64),
        },
      }),
  });

  await assert.rejects(
    () => apiCorrupt.downloadPdf('db-lec-1'),
    /Downloaded PDF integrity check failed/i
  );

  const apiValid = createPdfApi({
    auth: mockAuth,
    baseUrl: 'https://api.zerocoder.example',
    enabled: true,
    fetcher: async (url, init) => {
      assert.equal(url, 'https://api.zerocoder.example/v1/pdfs/db-lec-1');
      assert.equal(init.method, 'GET');
      assert.equal(init.headers.Authorization, 'Bearer token-user-1');
      return new Response(validBytes, {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'x-pdf-sha256': validSha256,
        },
      });
    },
  });

  const downloaded = await apiValid.downloadPdf('db-lec-1');
  assert.equal(downloaded.sha256, validSha256);
  assert.equal(downloaded.bytes.byteLength, validBytes.byteLength);
  assert.equal(downloaded.lectureId, 'db-lec-1');
  assert.equal(downloaded.version, 1);
});

test('IndexedDB workspace keys strictly isolate [userId, lectureId] across accounts (TC-16)', async () => {
  const keyA = makeWorkspaceKey('user-alpha', 'db-lec-01');
  const keyB = makeWorkspaceKey('user-beta', 'db-lec-01');

  assert.deepEqual(keyA, ['user-alpha', 'db-lec-01']);
  assert.deepEqual(keyB, ['user-beta', 'db-lec-01']);
  assert.notDeepEqual(keyA, keyB);
  assert.equal(PDF_WORKSPACE_STORE, 'workspaces');

  assert.throws(() => makeWorkspaceKey('', 'db-lec-01'));
  assert.throws(() => makeWorkspaceKey('user-alpha', ''));
});

test('DatabaseLecturesView wires authenticated download, SHA-256 check, lazy PdfWorkspace, and UID-scoped state', async () => {
  const source = await fs.readFile(
    path.join(ROOT, 'src/components/database/DatabaseLecturesView.jsx'),
    'utf8'
  );

  // Uses lazy PdfWorkspace inside Suspense so pdfjs-dist/pdf-lib stay code-split.
  assert.match(source, /lazy\(\(\)\s*=>\s*import\(['"]\.\.\/pdf\/PdfWorkspace['"]\)/);
  assert.match(source, /<Suspense/);
  assert.match(source, /<PdfWorkspaceLazy/);

  // Passes required isolation and auth props to PdfWorkspace.
  assert.match(source, /pdfBytes=\{activePdfBytes\}/);
  assert.match(source, /documentId=\{activeLecture\.lectureId\}/);
  assert.match(source, /userId=\{currentUid\}/);
  assert.match(source, /authLoading=\{authLoading\}/);

  // Verifies Firestore sha256 against downloaded sha256 and guards account switches.
  assert.match(source, /lecture\.sha256\s*&&\s*result\.sha256\s*&&\s*lecture\.sha256\s*!==\s*result\.sha256/);
  assert.match(source, /loadRequestRef\.current\s*!==\s*requestId\s*\|\|\s*capturedUid\s*!==\s*currentUid/);
  assert.match(source, /pdfState\.uid\s*===\s*currentUid/);
});

