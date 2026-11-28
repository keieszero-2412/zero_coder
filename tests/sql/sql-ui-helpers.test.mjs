import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCollationHint,
  buildCodeMirrorSchema,
  canSelectTop1000,
  serializeResultSetToCsv,
  SQL_CURATED_EXAMPLES,
} from '../../src/utils/sql/sqlUiHelpers.js';

test('analyzeCollationHint uses tokenizer (ignores comments/numbers) and gives non-assertive hint', () => {
  assert.equal(analyzeCollationHint('SELECT ProductID FROM SalesLT.Product WHERE ProductID = 680;', [{ rowCount: 1 }]), null);
  assert.equal(
    analyzeCollationHint("-- WHERE Color = 'red'\nSELECT COUNT(*) FROM SalesLT.Product;", [{ rowCount: 1 }]),
    null
  );

  const zeroMatchHint = analyzeCollationHint(
    "SELECT COUNT(*) FROM SalesLT.Product WHERE Color = 'red';",
    [{ rowCount: 0 }]
  );
  assert.match(zeroMatchHint || '', /case-sensitive by default/i);
  assert.match(zeroMatchHint || '', /LOWER\(/i);

  const likeHint = analyzeCollationHint(
    "SELECT Name FROM SalesLT.Product WHERE Name LIKE '%road%';",
    [{ rowCount: 5 }]
  );
  assert.match(likeHint || '', /case-sensitive by default/i);
});

test('canSelectTop1000 blocks deferred_tsql views and allows compiled views', () => {
  const deferred = canSelectTop1000({ qualifiedName: 'SalesLT.vGetAllCategories', sqliteViewStatus: 'deferred_tsql' });
  assert.equal(deferred.allowed, false);
  assert.match(deferred.reason || '', /deferred/i);

  const compiled = canSelectTop1000({ qualifiedName: 'dbo.vTimeSeries', sqliteViewStatus: 'compiled' });
  assert.equal(compiled.allowed, true);
  assert.equal(compiled.reason, null);
});

test('buildCodeMirrorSchema maps tables, qualifiedNames, and compiled views', () => {
  const schema = buildCodeMirrorSchema({
    tables: [
      {
        name: 'Product',
        qualifiedName: 'SalesLT.Product',
        columns: [{ name: 'ProductID' }, { name: 'Name' }],
      },
    ],
    views: [
      { name: 'vCompiled', qualifiedName: 'dbo.vCompiled', sqliteViewStatus: 'compiled' },
      { name: 'vDeferred', qualifiedName: 'dbo.vDeferred', sqliteViewStatus: 'deferred_tsql' },
    ],
  });
  assert.deepEqual(schema.Product, ['ProductID', 'Name']);
  assert.deepEqual(schema['SalesLT.Product'], ['ProductID', 'Name']);
  assert.ok('dbo.vCompiled' in schema);
  assert.equal('dbo.vDeferred' in schema, false);
});

test('serializeResultSetToCsv escapes quotes/commas and renders NULL as empty', () => {
  const csv = serializeResultSetToCsv({
    columns: ['ID', 'Name', 'Note'],
    rows: [
      [1, 'Road, "58"', null],
      [2, 'Normal', 'line1\nline2'],
    ],
  });
  assert.equal(csv, 'ID,Name,Note\r\n1,"Road, ""58""",\r\n2,Normal,"line1\nline2"');
});

test('SQL_CURATED_EXAMPLES provides non-PII examples across all 3 DBs', () => {
  for (const dbId of ['adventureworks', 'adventureworksdw2019', 'adventureworksdw2020']) {
    const items = SQL_CURATED_EXAMPLES[dbId];
    assert.ok(Array.isArray(items) && items.length >= 2, `Expected examples for ${dbId}`);
    for (const ex of items) {
      assert.ok(ex.title && ex.sql);
      assert.equal(/EmailAddress|Phone|AddressLine/i.test(ex.sql), false);
    }
  }
});
