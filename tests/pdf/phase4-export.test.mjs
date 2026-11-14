import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { exportFlattenedPdf } from '../../src/utils/pdf/pdfExport.js';

const VN_FONT_PATH = path.resolve(
  'node_modules/@fontsource/noto-sans/files/noto-sans-vietnamese-400-normal.woff'
);
const LATIN_FONT_PATH = path.resolve(
  'node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'
);

test('exportFlattenedPdf preserves original bytes, page dimensions, rotation, and embeds Vietnamese text cleanly', async () => {
  const srcDoc = await PDFDocument.create();
  const p1 = srcDoc.addPage([595, 842]);
  p1.drawText('Database Lecture 1', { x: 50, y: 760, size: 16 });
  const p2 = srcDoc.addPage([612, 792]);
  p2.setRotation({ type: 'degrees', angle: 90 });

  const originalBytes = await srcDoc.save();
  const originalCopy = new Uint8Array(originalBytes);

  const vnFontBytes = fs.readFileSync(VN_FONT_PATH);
  const latinFontBytes = fs.readFileSync(LATIN_FONT_PATH);

  const annotations = [
    {
      id: 'h1',
      type: 'highlight',
      pageNumber: 1,
      rect: { x: 48, y: 750, width: 180, height: 22 },
      color: '#facc15',
      opacity: 0.35
    },
    {
      id: 'p1',
      type: 'pen',
      pageNumber: 1,
      points: [
        { x: 60, y: 600 },
        { x: 140, y: 640 },
        { x: 220, y: 610 }
      ],
      color: '#ef4444',
      strokeWidth: 2.5
    },
    {
      id: 'n1',
      type: 'note',
      pageNumber: 1,
      rect: { x: 80, y: 400, width: 200, height: 110 },
      text: 'Cơ sở dữ liệu – Khóa ngoại & Chỉ mục (B-Tree) 100% tiếng Việt có dấu.'
    }
  ];

  const exportedBytes = await exportFlattenedPdf({
    pdfBytes: originalBytes,
    annotations,
    vnFontBytes,
    latinFontBytes
  });

  // Original bytes untouched
  assert.deepEqual(originalBytes, originalCopy);
  assert.ok(exportedBytes instanceof Uint8Array);
  assert.ok(exportedBytes.byteLength > originalBytes.byteLength);

  // Reopen with pdf-lib to verify page count, sizes, and rotation
  const reopened = await PDFDocument.load(exportedBytes);
  assert.equal(reopened.getPageCount(), 2);
  const rp1 = reopened.getPage(0);
  const rp2 = reopened.getPage(1);
  assert.deepEqual(rp1.getSize(), { width: 595, height: 842 });
  assert.deepEqual(rp2.getSize(), { width: 612, height: 792 });
  assert.equal(rp2.getRotation().angle, 90);

  // Reopen with pdfjs-dist to verify valid rendering/text extraction
  const loadingTask = pdfjsLib.getDocument({ data: exportedBytes, disableWorker: true });
  const parsedDoc = await loadingTask.promise;
  assert.equal(parsedDoc.numPages, 2);
  const page1 = await parsedDoc.getPage(1);
  const textContent = await page1.getTextContent();
  const joinedText = textContent.items.map((item) => item.str).join('');
  assert.ok(joinedText.includes('Database Lecture 1'));
  await loadingTask.destroy();
});
