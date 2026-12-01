import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';

const data = JSON.parse(
  readFileSync(new URL('../../src/data/database/databaseCheatsheet.json', import.meta.url), 'utf8')
);

const EXPECTED_SECTION_IDS = [
  'lec01', 'lec02', 'lec03', 'lec04', 'lec05', 'lec06',
  'lec07', 'lec08', 'lec09', 'lec10', 'lec11',
];

const EXPECTED_ITEM_IDS = [
  'lec01-oltp-olap',
  'lec01-relational-model',
  'lec02-entities-attrs',
  'lec02-cardinality-erd',
  'lec03-er-mapping',
  'lec03-1nf-2nf-3nf',
  'lec04-erd-workflow',
  'lec05-dw-star-schema',
  'lec06-4-steps',
  'lec06-factless-roleplaying',
  'lec07-practice',
  'lec08-dcl-tcl',
  'lec08-operators',
  'lec09-select-clauses',
  'lec09-temp-table',
  'lec09-cte',
  'lec10-practice-sets',
  'lec11-joins',
  'lec11-union-case',
  'lec11-string-date-fns',
  'lec11-patindex-tsql',
];

test('Database cheatsheet covers all 11 lectures with 100% source { file, pages } citations', () => {
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.lecturePdfCount, 11);
  assert.equal(data.sections.length, 11);
  assert.deepEqual(data.sections.map((s) => s.id), EXPECTED_SECTION_IDS);

  const validCompat = new Set(['sqlite_runnable', 'tsql_only', 'concept']);
  const actualItemIds = [];
  let runnableCount = 0;
  let tsqlOnlyCount = 0;
  let notVerifiedCount = 0;

  for (const section of data.sections) {
    assert.ok(section.id && section.shortLabel && section.title);
    assert.ok(section.source?.file?.endsWith('.pdf'), `Section ${section.id} must cite a PDF file`);
    assert.ok(section.source?.pages, `Section ${section.id} must cite page numbers`);
    assert.ok(Array.isArray(section.items) && section.items.length >= 1, `Section ${section.id} must have >= 1 item`);

    for (const item of section.items) {
      actualItemIds.push(item.id);
      assert.ok(item.id && item.categoryName && item.title && item.syntax && item.description && item.code);
      assert.ok(validCompat.has(item.compatibility), `Invalid compatibility on ${item.id}: ${item.compatibility}`);
      assert.ok(item.source?.file?.endsWith('.pdf'), `Item ${item.id} missing PDF source.file`);
      assert.ok(String(item.source?.pages || '').trim().length > 0, `Item ${item.id} missing source.pages`);
      if (item.compatibility === 'sqlite_runnable') runnableCount++;
      if (item.compatibility === 'tsql_only') tsqlOnlyCount++;
      if (item.visualStatus === 'NOT VERIFIED') notVerifiedCount++;
    }
  }

  assert.deepEqual(actualItemIds, EXPECTED_ITEM_IDS, 'Cheatsheet item IDs and order must remain unchanged');
  assert.equal(actualItemIds.length, 21);
  assert.ok(runnableCount >= 5, 'Expected runnable SQL Playground examples');
  assert.ok(tsqlOnlyCount >= 2, 'Expected explicit T-SQL only examples');
  assert.ok(notVerifiedCount >= 2, 'Expected explicit NOT VERIFIED diagram annotations');
});

test('P0g-3: Database cheatsheet aligns with sql-database-cheatsheet.md and runnable SQL snippets transpile cleanly', () => {
  const serialized = JSON.stringify(data);
  for (const stale of ['DimEmployee', 'PATINDEX', 'CHARINDEX', 'LEFT(', 'TotalProductCost', 'BEGIN TRAN', 'online shopping']) {
    assert.equal(serialized.includes(stale), false, `Out-of-source stale reference must be removed: ${stale}`);
  }
  for (const canonical of [
    '3NF', 'Batch ETL', 'Customer_Address', 'EMPLOYEE_SKILL', 'CERTIFICATE',
    'Nurse_in_Charge', 'FactResellerSales', 'DimOrganization', 'DATEPART',
    'DATEDIFF', 'DATEFROMPARTS', 'COALESCE', 'ISNUMERIC', 'NULLIF',
  ]) {
    assert.ok(serialized.includes(canonical), `Canonical MD term/example missing: ${canonical}`);
  }

  for (const section of data.sections) {
    for (const item of section.items) {
      if (item.compatibility !== 'sqlite_runnable') continue;
      const res = transpileTsql(item.code, { strictUnsupported: true });
      assert.equal(res.error, null, `Transpile error on ${item.id}: ${res.error}`);
      assert.ok(res.batches.length >= 1, `Expected >= 1 batch for ${item.id}`);
      assert.ok(res.batches[0].translatedSql.trim().length > 0, `Transpiled SQL empty for ${item.id}`);
    }
  }
});
