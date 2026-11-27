import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeNoteHtml, EMPTY_CONTENT } from '../../src/utils/notesStorage.js';

test('Phase A: sanitizeNoteHtml preserves <br>, <p>, and <div> multi-line breaks and Vietnamese diacritics', () => {
  const brInput = 'Dòng một: cơ sở dữ liệu<br>Dòng hai: ngôn ngữ SQL<br>Dòng ba: anh lướt qua';
  assert.equal(sanitizeNoteHtml(brInput), brInput);

  const pInput = '<p>Đoạn một: thuikhông mất dấu</p><p>Đoạn hai: khóa chính</p><p><br></p>';
  assert.equal(sanitizeNoteHtml(pInput), pInput);

  const divInput = 'Dòng một<div>Dòng hai: ngôn ngữ</div><div>Dòng ba: thuikhông</div><div><br></div>';
  assert.equal(sanitizeNoteHtml(divInput), divInput);

  const xssInput = '<div>An toàn<script>alert(1)</script></div><p onclick="evil()">Văn bản</p>';
  const cleaned = sanitizeNoteHtml(xssInput);
  assert.equal(cleaned.includes('<script'), false);
  assert.equal(cleaned.includes('onclick='), false);
  assert.match(cleaned, /<div>An toàn<\/div>/);

  assert.equal(sanitizeNoteHtml(''), EMPTY_CONTENT);
});
