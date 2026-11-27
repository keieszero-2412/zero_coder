import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportWorkspaceJson,
  importWorkspaceAtomic,
  loadWorkspaceRecord,
  makeWorkspaceKey,
  migrateWorkspaceDb,
  PDF_WORKSPACE_STORE,
  requestPersistentStorage,
  saveWorkspaceWithRevision,
  validateWorkspaceImport
} from '../../src/utils/pdf/pdfWorkspaceDb.js';

/**
 * Minimal in-memory IndexedDB mock supporting composite keyPath ['userId', 'documentId'],
 * async request callbacks, and transaction abort/complete lifecycle.
 */
function createMockDbFactory(initialRecords = []) {
  const storeMap = new Map();
  for (const rec of initialRecords) {
    storeMap.set(`${rec.userId}\u0000${rec.documentId}`, structuredClone(rec));
  }

  return async function openMockDb() {
    return {
      close() {},
      transaction(_storeName, _mode) {
        let aborted = false;
        const snapshot = new Map(storeMap);
        const tx = {
          error: null,
          oncomplete: null,
          onabort: null,
          abort() {
            aborted = true;
            storeMap.clear();
            for (const [k, v] of snapshot.entries()) {
              storeMap.set(k, v);
            }
            queueMicrotask(() => tx.onabort?.());
          },
          objectStore() {
            return {
              get([userId, documentId]) {
                const req = { result: null, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  if (aborted) return;
                  const val = storeMap.get(`${userId}\u0000${documentId}`) || null;
                  req.result = val ? structuredClone(val) : null;
                  req.onsuccess?.();
                });
                return req;
              },
              put(record) {
                const req = { result: null, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  if (aborted) return;
                  storeMap.set(`${record.userId}\u0000${record.documentId}`, structuredClone(record));
                  req.result = [record.userId, record.documentId];
                  req.onsuccess?.();
                  queueMicrotask(() => {
                    if (!aborted) tx.oncomplete?.();
                  });
                });
                return req;
              }
            };
          }
        };
        return tx;
      }
    };
  };
}

test('makeWorkspaceKey validates composite identity and prevents collisions', () => {
  assert.deepEqual(makeWorkspaceKey('uid-1', 'doc-1'), ['uid-1', 'doc-1']);
  assert.notDeepEqual(makeWorkspaceKey('a_b', 'c'), makeWorkspaceKey('a', 'b_c'));
  assert.throws(() => makeWorkspaceKey('', 'doc-1'));
  assert.throws(() => makeWorkspaceKey('uid-1', '   '));
  assert.throws(() => makeWorkspaceKey(null, 'doc-1'));
});

test('migrateWorkspaceDb upgrades v1 records to v2 without deleting data', () => {
  const records = [
    { userId: 'u1', documentId: 'd1', annotations: [{ id: 'a1' }] }
  ];
  let createdStore = null;
  const mockDb = {
    objectStoreNames: { contains: () => false },
    createObjectStore(name, opts) {
      createdStore = { name, opts };
    }
  };
  const mockTx = {
    objectStore() {
      return {
        openCursor() {
          const req = { onsuccess: null };
          queueMicrotask(() => {
            let idx = 0;
            const step = () => {
              if (idx >= records.length) {
                req.onsuccess?.({ target: { result: null } });
                return;
              }
              const cursor = {
                value: records[idx],
                update(next) {
                  records[idx] = next;
                },
                continue() {
                  idx += 1;
                  step();
                }
              };
              req.onsuccess?.({ target: { result: cursor } });
            };
            step();
          });
          return req;
        }
      };
    }
  };

  migrateWorkspaceDb(mockDb, 1, mockTx);
  assert.deepEqual(createdStore, {
    name: PDF_WORKSPACE_STORE,
    opts: { keyPath: ['userId', 'documentId'] }
  });

  return new Promise((resolve) => {
    setTimeout(() => {
      assert.equal(records[0].schemaVersion, 3);
      assert.equal(records[0].revision, 1);
      assert.equal(records[0].annotations.length, 1);
      assert.equal(records[0].annotations[0].pageId, 'orig-1');
      resolve();
    }, 10);
  });
});

test('saveWorkspaceWithRevision increments revision and rejects stale revision with REVISION_CONFLICT', async () => {
  const dbFactory = createMockDbFactory();
  const ctx = { userId: 'user-a', documentId: 'db-lec-1' };

  const rev1 = await saveWorkspaceWithRevision({
    context: ctx,
    annotations: [{ id: 'n1', type: 'note', pageNumber: 1, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, text: 'Hi' }],
    baselineFingerprint: 'sha-123',
    expectedRevision: 0,
    dbFactory
  });
  assert.equal(rev1.revision, 1);

  await assert.rejects(
    () => saveWorkspaceWithRevision({
      context: ctx,
      annotations: [],
      baselineFingerprint: 'sha-123',
      expectedRevision: 0,
      dbFactory
    }),
    (err) => err.code === 'REVISION_CONFLICT' && err.currentRevision === 1
  );
});

test('loadWorkspaceRecord detects baseline_mismatch and baseline_unverified without deleting data', async () => {
  const dbFactory = createMockDbFactory([
    {
      userId: 'user-a',
      documentId: 'doc-1',
      schemaVersion: 2,
      revision: 3,
      baselineFingerprint: 'sha-old',
      annotations: [{ id: 'h1', type: 'highlight', pageNumber: 1, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.05 } }]
    }
  ]);

  const mismatch = await loadWorkspaceRecord({
    context: { userId: 'user-a', documentId: 'doc-1' },
    currentBaselineFingerprint: 'sha-new',
    dbFactory
  });
  assert.equal(mismatch.status, 'baseline_mismatch');
  assert.equal(mismatch.record.annotations.length, 1);

  const unverified = await loadWorkspaceRecord({
    context: { userId: 'user-a', documentId: 'doc-1' },
    currentBaselineFingerprint: null,
    dbFactory
  });
  assert.equal(unverified.status, 'baseline_unverified');
});

test('validateWorkspaceImport rejects cross-account, cross-document, baseline mismatch, NaN/out-of-bounds, and oversize inputs', () => {
  const validJson = exportWorkspaceJson({
    userId: 'user-a',
    documentId: 'doc-1',
    baselineFingerprint: 'sha-1',
    revision: 2,
    annotations: [
      { id: 'h1', type: 'highlight', pageNumber: 1, rect: { x: 0.1, y: 0.2, width: 0.3, height: 0.05 } },
      { id: 'n1', type: 'note', pageNumber: 1, rect: { x: 0.2, y: 0.2, width: 0.2, height: 0.2 }, text: 'Cơ sở dữ liệu' },
      { id: 'p1', type: 'pen', pageNumber: 1, points: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }] }
    ]
  });

  const ok = validateWorkspaceImport(validJson, {
    expectedUserId: 'user-a',
    expectedDocumentId: 'doc-1',
    currentBaselineFingerprint: 'sha-1',
    maxPageCount: 10
  });
  assert.equal(ok.annotations.length, 3);

  assert.throws(() => validateWorkspaceImport(validJson, {
    expectedUserId: 'user-b',
    expectedDocumentId: 'doc-1',
    currentBaselineFingerprint: 'sha-1'
  }));

  assert.throws(() => validateWorkspaceImport(validJson, {
    expectedUserId: 'user-a',
    expectedDocumentId: 'doc-2',
    currentBaselineFingerprint: 'sha-1'
  }));

  assert.throws(() => validateWorkspaceImport(validJson, {
    expectedUserId: 'user-a',
    expectedDocumentId: 'doc-1',
    currentBaselineFingerprint: 'sha-different'
  }));

  const badCoords = JSON.stringify({
    format: 'zerocoder-pdf-workspace-backup',
    schemaVersion: 2,
    userId: 'user-a',
    documentId: 'doc-1',
    annotations: [{ id: 'bad', type: 'highlight', pageNumber: 1, rect: { x: -5, y: 0.1, width: 200000, height: 10 } }]
  });
  assert.throws(() => validateWorkspaceImport(badCoords, {
    expectedUserId: 'user-a',
    expectedDocumentId: 'doc-1'
  }));

  const tooMany = JSON.stringify({
    format: 'zerocoder-pdf-workspace-backup',
    schemaVersion: 2,
    userId: 'user-a',
    documentId: 'doc-1',
    annotations: Array.from({ length: 5001 }, (_, i) => ({
      id: `a-${i}`,
      type: 'highlight',
      pageNumber: 1,
      rect: { x: 0.1, y: 0.1, width: 0.1, height: 0.1 }
    }))
  });
  assert.throws(() => validateWorkspaceImport(tooMany, {
    expectedUserId: 'user-a',
    expectedDocumentId: 'doc-1'
  }));

  const huge = ' '.repeat(10 * 1024 * 1024 + 10);
  assert.throws(() => validateWorkspaceImport(huge, {
    expectedUserId: 'user-a',
    expectedDocumentId: 'doc-1'
  }));
});

test('importWorkspaceAtomic requires explicit overwrite confirmation when non-empty', async () => {
  const dbFactory = createMockDbFactory([
    {
      userId: 'user-a',
      documentId: 'doc-1',
      schemaVersion: 2,
      revision: 1,
      baselineFingerprint: 'sha-1',
      annotations: [{ id: 'existing', type: 'highlight', pageNumber: 1, rect: { x: 0.1, y: 0.1, width: 0.1, height: 0.1 } }]
    }
  ]);

  const rawJson = exportWorkspaceJson({
    userId: 'user-a',
    documentId: 'doc-1',
    baselineFingerprint: 'sha-1',
    revision: 1,
    annotations: [{ id: 'imported', type: 'note', pageNumber: 1, rect: { x: 0.2, y: 0.2, width: 0.2, height: 0.2 }, text: 'Mới' }]
  });

  await assert.rejects(
    () => importWorkspaceAtomic({
      context: { userId: 'user-a', documentId: 'doc-1' },
      rawJson,
      currentBaselineFingerprint: 'sha-1',
      allowOverwrite: false,
      dbFactory
    }),
    (err) => err.code === 'CONFIRM_OVERWRITE_REQUIRED'
  );

  const overwritten = await importWorkspaceAtomic({
    context: { userId: 'user-a', documentId: 'doc-1' },
    rawJson,
    currentBaselineFingerprint: 'sha-1',
    allowOverwrite: true,
    dbFactory
  });
  assert.equal(overwritten.revision, 2);
  assert.equal(overwritten.annotations[0].id, 'imported');
});

test('requestPersistentStorage returns safe result when navigator.storage is absent', async () => {
  const res = await requestPersistentStorage();
  assert.equal(typeof res.supported, 'boolean');
  assert.equal(typeof res.persisted, 'boolean');
});

test('Phase B2: normalizeWorkspacePages & exportFlattenedPdf preserve pageId, include blank pages, exclude hidden pages, and flatten UTF-8 text', async () => {
  const fs = await import('node:fs');
  const { PDFDocument } = await import('pdf-lib');
  const { normalizeWorkspacePages } = await import('../../src/utils/pdf/pdfWorkspaceDb.js');
  const { exportFlattenedPdf } = await import('../../src/utils/pdf/pdfExport.js');

  const srcDoc = await PDFDocument.create();
  srcDoc.addPage([595, 842]);
  srcDoc.addPage([595, 842]);
  srcDoc.addPage([595, 842]);
  const srcBytes = await srcDoc.save();

  const pages = normalizeWorkspacePages([
    { pageId: 'orig-1', kind: 'source', sourcePageIndex: 1, hidden: false },
    { pageId: 'blank-1', kind: 'blank', hidden: false },
    { pageId: 'orig-2', kind: 'source', sourcePageIndex: 2, hidden: true },
    { pageId: 'orig-3', kind: 'source', sourcePageIndex: 3, hidden: false },
  ], 3);
  assert.equal(pages.length, 4);

  const vnFontBytes = new Uint8Array(
    fs.readFileSync('node_modules/@fontsource/noto-sans/files/noto-sans-vietnamese-400-normal.woff')
  );
  const latinFontBytes = new Uint8Array(
    fs.readFileSync('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff')
  );

  const outBytes = await exportFlattenedPdf({
    pdfBytes: srcBytes,
    pages,
    annotations: [
      {
        id: 'txt-1',
        type: 'text',
        pageId: 'blank-1',
        pageNumber: 2,
        rect: { x: 50, y: 700, width: 220, height: 48 },
        text: 'Tiếng Việt: Cơ sở dữ liệu',
        fontSize: 12,
        color: '#111827',
      },
      {
        id: 'txt-hidden',
        type: 'text',
        pageId: 'orig-2',
        pageNumber: 2,
        rect: { x: 50, y: 650, width: 200, height: 40 },
        text: 'HIDDEN_UNIQUE_MARKER_991',
      },
      {
        id: 'note-hidden',
        type: 'note',
        pageId: 'orig-2',
        pageNumber: 2,
        rect: { x: 80, y: 500, width: 140, height: 90 },
        text: 'HIDDEN_STICKY_992',
      },
      {
        id: 'pen-hidden',
        type: 'pen',
        pageId: 'orig-2',
        pageNumber: 2,
        points: [{ x: 10, y: 10 }, { x: 90, y: 90 }],
        color: '#ef4444',
        strokeWidth: 3,
      },
    ],
    vnFontBytes,
    latinFontBytes,
  });

  const outDoc = await PDFDocument.load(outBytes);
  assert.equal(outDoc.getPageCount(), 3, 'Exported PDF should have 3 visible pages (orig-1, blank-1, orig-3)');

  const pdfjsLib = await import('../../node_modules/pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjsLib.getDocument({ data: new Uint8Array(outBytes), disableFontFace: true, useSystemFonts: true });
  const loadedOut = await task.promise;
  let allExtractedText = '';
  let compactExtractedText = '';
  for (let p = 1; p <= loadedOut.numPages; p += 1) {
    const pg = await loadedOut.getPage(p);
    const tc = await pg.getTextContent();
    allExtractedText += ' ' + tc.items.map((i) => i.str).join(' ');
    compactExtractedText += tc.items.map((i) => i.str).join('');
  }
  await task.destroy();
  assert.doesNotMatch(allExtractedText, /HIDDEN_UNIQUE_MARKER_991|HIDDEN_STICKY_992/);
  assert.doesNotMatch(compactExtractedText, /HIDDEN_UNIQUE_MARKER_991|HIDDEN_STICKY_992/);
  assert.match(compactExtractedText.normalize('NFC'), /Tiếng Việt: Cơ sở dữ liệu/);
});
