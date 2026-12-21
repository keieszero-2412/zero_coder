import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCollationHint,
  buildCodeMirrorSchema,
  buildSqlAiContext,
  canSelectTop1000,
  filterRunnableViews,
  formatDatabaseDisplayName,
  sameSqlRows,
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

test('formatDatabaseDisplayName preserves exact original database names', () => {
  assert.equal(formatDatabaseDisplayName({ id: 'adventureworks', displayName: 'AdventureWorks LT' }), 'adventureworks');
  assert.equal(formatDatabaseDisplayName({ id: 'adventureworksdw2019' }), 'AdventureWorksDW2019');
  assert.equal(formatDatabaseDisplayName({ id: 'adventureworksdw2020' }), 'AdventureWorksDW2020');
});

test('canSelectTop1000 disables runtime deferred_tsql views', () => {
  assert.equal(canSelectTop1000({ name: 'vDMPrep', sqliteViewStatus: 'compiled' }, { viewStatus: 'deferred_tsql', viewError: 'bad' }).allowed, false);
  assert.equal(canSelectTop1000({ name: 'vDMPrep', sqliteViewStatus: 'compiled' }, { viewStatus: 'compiled' }).allowed, true);
});

test('buildSqlAiContext includes schema/SQL/error and strictly excludes result rows', () => {
  const ctx = buildSqlAiContext({
    activeDbId: 'adventureworks',
    activeDbEntry: {
      id: 'adventureworks',
      tables: [
        { qualifiedName: 'SalesLT.Product', columns: [{ name: 'ProductID', tsqlType: 'int' }, { name: 'Name', tsqlType: 'nvarchar(50)' }] },
      ],
      views: [{ qualifiedName: 'SalesLT.vGetAllCategories', columns: [] }],
    },
    activeSql: 'SELECT TOP 10 * FROM SalesLT.Product;',
    lastError: 'no such column: BadCol',
    resultSets: [{ columns: ['EmailAddress'], rows: [['secret@example.com']] }],
  });

  assert.equal(ctx.databaseName, 'adventureworks');
  assert.match(ctx.contextText, /SalesLT\.Product \(ProductID int, Name nvarchar\(50\)\)/);
  assert.match(ctx.contextText, /SELECT TOP 10 \* FROM SalesLT\.Product;/);
  assert.equal(ctx.errorText, 'no such column: BadCol');
  assert.equal(ctx.contextText.includes('secret@example.com'), false);
  assert.equal(ctx.errorText.includes('secret@example.com'), false);
});

test('filterRunnableViews hides manifest and runtime deferred_tsql views completely', () => {
  const manifestViews = [
    { name: 'vGetAllCategories', qualifiedName: 'SalesLT.vGetAllCategories', sqliteViewStatus: 'deferred_tsql' },
    { name: 'vDMPrep', qualifiedName: 'dbo.vDMPrep', sqliteViewStatus: 'compiled' },
    { name: 'vBrokenAtRuntime', qualifiedName: 'dbo.vBrokenAtRuntime', sqliteViewStatus: 'compiled' },
  ];
  const runtimeObjects = [
    { type: 'view', name: 'vDMPrep', viewStatus: 'compiled' },
    { type: 'view', name: 'vBrokenAtRuntime', viewStatus: 'deferred_tsql', viewError: 'no such function' },
  ];
  const visible = filterRunnableViews(manifestViews, runtimeObjects);
  assert.deepEqual(visible.map((v) => v.name), ['vDMPrep']);
  assert.deepEqual(filterRunnableViews([manifestViews[0]], []), []);
});

test('SQL question explains every disabled state, including silent catalog failures and pending reset', async () => {
  const { sqlQuestionStatus } = await import('../../src/utils/sql/sqlUiHelpers.js');
  const ready = { catalog: [{ id: 'adventureworks' }], loadedDbId: 'adventureworks' };
  const status = (changes, prepared = true) => sqlQuestionStatus({ ...ready, ...changes }, 'adventureworks', prepared);
  assert.equal(status({}), null);
  assert.equal(status({ catalogLoading: true }).message, 'Loading SQL dataset catalog...');
  const failure = status({ catalogError: 'Too many requests', loadedDbId: null });
  assert.ok(failure.retry);
  assert.match(failure.message, /Too many requests/);
  assert.ok(status({ catalog: [] }).retry);
  assert.ok(status({ dbError: 'Load failed' }).retry);
  assert.match(status({ isRunning: true }).message, /Running/);
  assert.match(status({ loadingDbId: 'adventureworks' }).message, /Loading/);
  assert.match(status({}, false).message, /Preparing/);
  assert.ok(status({ loadedDbId: null }).retry);
  assert.ok(status({ loadedDbId: 'adventureworksdw2019' }).retry);
});

test('preview reuse checks all visible cells exactly, including the bottom right corner', () => {
  const rows = Array.from({ length: 100 }, () => Array(26).fill(null));
  const fresh = structuredClone(rows);
  assert.equal(sameSqlRows(rows, fresh), true);
  for (const value of ['NULL', '', 0, 0.0000001]) {
    fresh[99][25] = value;
    assert.equal(sameSqlRows(rows, fresh), false);
  }
  fresh[99].pop();
  assert.equal(sameSqlRows(rows, fresh), false);
  assert.equal(sameSqlRows(rows, rows.slice(1)), false);
  assert.equal(sameSqlRows([[1]], [[1.0000001]]), false);
});
