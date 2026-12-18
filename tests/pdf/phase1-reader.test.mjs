import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDF_LIMITS, validatePdfBytes, computeSafeOutputScale } from '../../src/utils/pdf/pdfConfig.js';
import { buildNormalizedTextMap, searchWithOffsetMapping } from '../../src/utils/pdf/pdfUnicodeSearch.js';

test('PDF input validation: accepts valid %PDF- header and rejects invalid/oversized inputs', () => {
  const valid = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj');
  assert.equal(validatePdfBytes(valid).byteLength, valid.byteLength);

  assert.throws(() => validatePdfBytes(new Uint8Array(0)), /empty or invalid/i);
  assert.throws(() => validatePdfBytes(new TextEncoder().encode('<html>not a pdf</html>')), /%PDF-/i);

  const oversized = new Uint8Array(PDF_LIMITS.MAX_FILE_BYTES + 1);
  oversized.set([0x25, 0x50, 0x44, 0x46, 0x2d], 0);
  assert.throws(() => validatePdfBytes(oversized), /exceeds/i);
});

test('Canvas pixel cap: clamps outputScale so DPR <= 2.5 and total pixels <= 8,000,000', () => {
  assert.equal(computeSafeOutputScale(800, 1000, 2), 2);
  assert.equal(computeSafeOutputScale(800, 1000, 4), 2.5);
  const clamped = computeSafeOutputScale(5000, 5000, 2);
  assert.ok(5000 * clamped * 5000 * clamped <= 8_000_000 + 1);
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


test('page search maps Vietnamese matches across item boundaries, newlines and empty items', async () => {
  const { searchPageItems } = await import('../../src/utils/pdf/pdfUnicodeSearch.js');
  const items = [{ str: 'x Dư' }, { str: '\u0303', hasEOL: true }, { str: '' }, { str: 'liệu y' }];
  assert.deepEqual(searchPageItems(items, 'DỮ liệu'), [
    [{ item: 0, start: 2, end: 4 }, { item: 1, start: 0, end: 1 }, { item: 3, start: 0, end: 4 }]
  ]);
  assert.equal(searchPageItems([{str:'data'}, {str:'base database'}], 'database').length, 2);
  assert.deepEqual(searchPageItems([], 'scan'), []);
});
