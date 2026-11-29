import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const data = JSON.parse(
  readFileSync(new URL('../../src/data/database/databaseCheatsheet.json', import.meta.url), 'utf8')
);

test('Database cheatsheet covers all 11 lectures with 100% source { file, pages } citations', () => {
  assert.equal(data.lecturePdfCount, 11);
  assert.equal(data.sections.length, 11);

  const validCompat = new Set(['sqlite_runnable', 'tsql_only', 'concept']);
  let totalItems = 0;
  let runnableCount = 0;
  let tsqlOnlyCount = 0;
  let notVerifiedCount = 0;

  for (const section of data.sections) {
    assert.ok(section.id && section.shortLabel && section.title);
    assert.ok(section.source?.file?.endsWith('.pdf'), `Section ${section.id} must cite a PDF file`);
    assert.ok(section.source?.pages, `Section ${section.id} must cite page numbers`);
    assert.ok(Array.isArray(section.items) && section.items.length >= 1, `Section ${section.id} must have >= 1 item`);

    for (const item of section.items) {
      totalItems++;
      assert.ok(item.id && item.title && item.syntax && item.description && item.code);
      assert.ok(validCompat.has(item.compatibility), `Invalid compatibility on ${item.id}: ${item.compatibility}`);
      assert.ok(item.source?.file?.endsWith('.pdf'), `Item ${item.id} missing PDF source.file`);
      assert.ok(String(item.source?.pages || '').trim().length > 0, `Item ${item.id} missing source.pages`);
      if (item.compatibility === 'sqlite_runnable') runnableCount++;
      if (item.compatibility === 'tsql_only') tsqlOnlyCount++;
      if (item.visualStatus === 'NOT VERIFIED') notVerifiedCount++;
    }
  }

  assert.ok(totalItems >= 15, `Expected >= 15 cheatsheet cards, got ${totalItems}`);
  assert.ok(runnableCount >= 5, 'Expected runnable SQL Playground examples');
  assert.ok(tsqlOnlyCount >= 2, 'Expected explicit T-SQL only examples');
  assert.ok(notVerifiedCount >= 2, 'Expected explicit NOT VERIFIED diagram annotations');
});
