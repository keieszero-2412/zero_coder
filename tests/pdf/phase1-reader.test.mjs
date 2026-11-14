import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDF_LIMITS, validatePdfBytes, computeSafeOutputScale } from '../../src/utils/pdf/pdfConfig.js';
import { buildNormalizedTextMap, searchWithOffsetMapping } from '../../src/utils/pdf/pdfUnicodeSearch.js';

test('PDF input validation: accepts valid %PDF- header and rejects invalid/oversized inputs', () => {
  const valid = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj');
  assert.equal(validatePdfBytes(valid).byteLength, valid.byteLength);

  assert.throws(() => validatePdfBytes(new Uint8Array(0)), /rỗng/i);
  assert.throws(() => validatePdfBytes(new TextEncoder().encode('<html>not a pdf</html>')), /chữ ký PDF/i);

  const oversized = new Uint8Array(PDF_LIMITS.MAX_FILE_BYTES + 1);
  oversized.set([0x25, 0x50, 0x44, 0x46, 0x2d], 0);
  assert.throws(() => validatePdfBytes(oversized), /vượt quá giới hạn/i);
});

test('Canvas pixel cap: clamps outputScale so total pixels never exceed MAX_CANVAS_PIXELS', () => {
  assert.equal(computeSafeOutputScale(800, 1000, 2), 2);
  const clamped = computeSafeOutputScale(5000, 5000, 2);
  assert.ok(5000 * clamped * 5000 * clamped <= PDF_LIMITS.MAX_CANVAS_PIXELS + 1);
});

test('Vietnamese Unicode search: maps NFC, NFD, and mixed text offsets back to original raw spans', () => {
  const nfcText = 'Cơ sở dữ liệu quan hệ';
  const nfcMatches = searchWithOffsetMapping(nfcText, 'dữ liệu');
  assert.equal(nfcMatches.length, 1);
  assert.equal(nfcText.slice(nfcMatches[0].origStart, nfcMatches[0].origEnd), 'dữ liệu');

  // NFD decomposed: "Tiê\u0301ng Viê\u0323t" (using combining acute \u0301 and dot below \u0323)
  const nfdText = 'Học Tiê\u0301ng Viê\u0323t chuẩn hóa.';
  const nfdQueryNfc = 'tiếng việt';
  const nfdMatches = searchWithOffsetMapping(nfdText, nfdQueryNfc);
  assert.equal(nfdMatches.length, 1);
  assert.equal(
    nfdText.slice(nfdMatches[0].origStart, nfdMatches[0].origEnd),
    'Tiê\u0301ng Viê\u0323t'
  );

  // Mixed NFC + NFD with punctuation
  const mixed = 'Bài 1: Khái niê\u0323m SQL & Đại số!';
  const mixedMatches = searchWithOffsetMapping(mixed, 'khái niệm');
  assert.equal(mixedMatches.length, 1);
  assert.equal(mixed.slice(mixedMatches[0].origStart, mixedMatches[0].origEnd), 'Khái niê\u0323m');

  const mapInfo = buildNormalizedTextMap('');
  assert.equal(mapInfo.normalized, '');
  assert.deepEqual(mapInfo.spans, []);
});

