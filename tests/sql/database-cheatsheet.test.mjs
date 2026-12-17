import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';

const data = JSON.parse(
  readFileSync(new URL('../../src/data/database/databaseCheatsheet.json', import.meta.url), 'utf8')
);

const EXPECTED_SECTION_IDS = [
  'lec01', 'lec02', 'lec03', 'lec04', 'lec05', 'lec06',
  'lec07', 'lec08', 'lec09', 'lec10', 'lec11', 'lec12',
];

const EXPECTED_LEGACY_SECTION_IDS = [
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

const EXPECTED_COMMAND_TABLE_COUNTS = {
  lec08: 25,
  lec09: 16,
  lec10: 1,
  lec11: 34,
  lec12: 25,
};

const EXPECTED_SOURCE_FILE = 'sql-commands-cheatsheet-by-lecture.md';
const EXPECTED_SOURCE_SHA256 = '03bd5db30a0e7a7bdad68da5de4ad47988f117ae40c8e03d2341523b3160aebc';

// Approved examples file (docs/database-cheatsheet/sql-commands-examples.md), updated for row (12, 7) in Dot 1 (§2A)
const EXPECTED_EXAMPLES_FILE = 'sql-commands-examples.md';
const EXPECTED_EXAMPLES_SHA256 = 'baaa639284893a7c3444124ccad49ff6006b26a715356abe31ec970e305c8861';
const SOURCE_ROW_KEYS = ['category', 'command', 'explain', 'no', 'notes'];
const EXAMPLE_KEYS = ['example', 'exampleKind', 'verification'];
const VALID_EXAMPLE_KINDS = new Set(['source_verbatim', 'authored_from_source', 'authored']);
const VALID_VERIFICATIONS = new Set(['sqlite_verified', 'sqlserver_verified', 'doc_only']);
// Rows whose example syntax differs from the source Command, plus the Lecture 10 practice row (prompt §3.4)
const ROWS_REQUIRING_EXAMPLE_NOTE = ['lec08:6', 'lec08:13', 'lec08:17', 'lec10:1', 'lec12:2', 'lec12:19'];

// Computed from baseline HEAD (ecab8af) /tmp/db-cheatsheet-HEAD.json via canonicalizeJson + SHA-256
const LEGACY_CARDS_CANONICAL_SHA256 = '1cfd118f11ae0b12c00f6b1c47e0f4c48c54af5437a698f34a2c88d9a6ecbce8';

function extractLegacyData(cheatsheet) {
  return {
    ...cheatsheet,
    sections: (cheatsheet.sections || [])
      .filter((section) => section.id !== 'lec12')
      .map((section) => {
        const copy = { ...section };
        delete copy.commandTable;
        return copy;
      }),
  };
}

function canonicalizeJson(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJson);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalizeJson(value[key]);
    }
    return sorted;
  }
  return value;
}

test('Database cheatsheet covers all 12 sections (11 PDF-cited + lec12 commandTable) with 21 legacy cards intact', () => {
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.lecturePdfCount, 11);
  assert.equal(data.sections.length, 12);
  assert.deepEqual(data.sections.map((s) => s.id), EXPECTED_SECTION_IDS);

  const validCompat = new Set(['sqlite_runnable', 'tsql_only', 'concept']);
  const actualItemIds = [];
  let runnableCount = 0;
  let tsqlOnlyCount = 0;
  let notVerifiedCount = 0;

  for (const section of data.sections) {
    assert.ok(section.id && section.shortLabel && section.title);

    if (section.id === 'lec12') {
      assert.deepEqual(section.items, [], 'lec12 must have empty items array');
      assert.equal(section.source?.file, EXPECTED_SOURCE_FILE, 'lec12 must cite sql-commands-cheatsheet-by-lecture.md');
      assert.ok(section.commandTable, 'lec12 must include commandTable');
      continue;
    }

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

test('P0g-3: Legacy cheatsheet cards remain byte-identical to HEAD snapshot and runnable SQL snippets transpile cleanly', () => {
  const legacyData = extractLegacyData(data);
  assert.deepEqual(legacyData.sections.map((s) => s.id), EXPECTED_LEGACY_SECTION_IDS);

  const canonicalHash = createHash('sha256')
    .update(JSON.stringify(canonicalizeJson(legacyData)))
    .digest('hex');
  assert.equal(
    canonicalHash,
    LEGACY_CARDS_CANONICAL_SHA256,
    'Legacy cards & lec01-lec11 metadata must match HEAD canonical SHA-256 snapshot'
  );

  const serialized = JSON.stringify(legacyData);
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

  for (const section of legacyData.sections) {
    for (const item of section.items) {
      if (item.compatibility !== 'sqlite_runnable') continue;
      const res = transpileTsql(item.code, { strictUnsupported: true });
      assert.equal(res.error, null, `Transpile error on ${item.id}: ${res.error}`);
      assert.ok(res.batches.length >= 1, `Expected >= 1 batch for ${item.id}`);
      assert.ok(res.batches[0].translatedSql.trim().length > 0, `Transpiled SQL empty for ${item.id}`);
    }
  }
});

test('Command reference tables (Lectures 08–12) satisfy schema, row counts, and source metadata invariants', () => {
  let totalRows = 0;

  for (const section of data.sections) {
    const expectedCount = EXPECTED_COMMAND_TABLE_COUNTS[section.id];
    if (!expectedCount) {
      assert.equal(section.commandTable, undefined, `Section ${section.id} must not have commandTable`);
      continue;
    }

    const table = section.commandTable;
    assert.ok(table, `Section ${section.id} must have commandTable`);
    assert.equal(table.source?.file, EXPECTED_SOURCE_FILE, `Unexpected source.file on ${section.id}`);
    assert.equal(table.source?.sha256, EXPECTED_SOURCE_SHA256, `Unexpected source.sha256 on ${section.id}`);
    assert.deepEqual(
      table.source?.examplesSource,
      { file: EXPECTED_EXAMPLES_FILE, sha256: EXPECTED_EXAMPLES_SHA256 },
      `Unexpected examplesSource on ${section.id}`
    );

    const lecNum = section.id.replace('lec', '');
    assert.match(
      String(table.source?.heading || ''),
      new RegExp(`^Lecture ${lecNum}: .+`),
      `Heading on ${section.id} must match "Lecture ${lecNum}: ..."`
    );

    assert.ok(Array.isArray(table.rows), `rows must be an array on ${section.id}`);
    assert.equal(table.rows.length, expectedCount, `Row count mismatch on ${section.id}`);
    totalRows += table.rows.length;

    table.rows.forEach((row, index) => {
      const expectedKeys = [...SOURCE_ROW_KEYS, ...EXAMPLE_KEYS, ...('exampleNote' in row ? ['exampleNote'] : [])].sort();
      assert.deepEqual(
        Object.keys(row).sort(),
        expectedKeys,
        `Row ${index + 1} on ${section.id} must have the 5 source keys plus example, exampleKind, verification and optional exampleNote`
      );
      assert.equal(typeof row.example, 'string', `${section.id} row ${row.no} example must be string`);
      assert.ok(row.example.trim().length > 0, `${section.id} row ${row.no} example must be non-empty`);
      assert.ok(VALID_EXAMPLE_KINDS.has(row.exampleKind), `${section.id} row ${row.no} invalid exampleKind: ${row.exampleKind}`);
      assert.ok(VALID_VERIFICATIONS.has(row.verification), `${section.id} row ${row.no} invalid verification: ${row.verification}`);
      if ('exampleNote' in row) {
        assert.equal(typeof row.exampleNote, 'string', `${section.id} row ${row.no} exampleNote must be string`);
        assert.ok(row.exampleNote.trim().length > 0, `${section.id} row ${row.no} exampleNote must be non-empty when present`);
      }
      if (ROWS_REQUIRING_EXAMPLE_NOTE.includes(`${section.id}:${index + 1}`)) {
        assert.ok(row.exampleNote, `${section.id} row ${index + 1} must carry an exampleNote`);
      }
      assert.equal(row.no, index + 1, `Row no must be consecutive 1..n on ${section.id}`);
      for (const col of ['category', 'command', 'explain', 'notes']) {
        assert.equal(typeof row[col], 'string', `${section.id} row ${row.no} ${col} must be string`);
        assert.ok(row[col].trim().length > 0, `${section.id} row ${row.no} ${col} must be non-empty`);
        assert.equal(row[col].includes('\\|'), false, `${section.id} row ${row.no} ${col} must unescape \\|`);
      }
    });
  }

  assert.equal(totalRows, 101, 'Total commandTable rows across Lectures 08–12 must equal 101');
});
