import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TEST_MODE_STAGING_POLICY,
  canStageEditInMode,
  computeLineDiff,
  detectPartialSnippet,
  extractStagedCodeBlock,
  prepareStagedEdit,
} from '../../src/utils/aiCodeStaging.js';

test('extractStagedCodeBlock handles CRLF, prose, variant tags, multiple blocks, and rejections', () => {
  const missingFence = 'You should change WHERE Price > 100 to ListPrice > 100.';
  assert.equal(extractStagedCodeBlock(missingFence, { language: 'sql' }).found, false);

  const crlfMulti = [
    'Before prose:',
    '```js\r\nconsole.log("ignore");\r\n```',
    'Fixed SQL below:',
    '```tsql\r\nSELECT ProductID, Name\r\nFROM SalesLT.Product\r\nWHERE ListPrice > 500;\r\n```',
    'Trailing prose.',
  ].join('\r\n');
  const pickedSql = extractStagedCodeBlock(crlfMulti, { language: 'sql' });
  assert.equal(pickedSql.found, true);
  assert.equal(pickedSql.blockCount, 2);
  assert.equal(pickedSql.languageTag, 'tsql');
  assert.equal(
    pickedSql.code,
    'SELECT ProductID, Name\nFROM SalesLT.Product\nWHERE ListPrice > 500;'
  );

  const blankTag = 'Explanation:\n```\ndef solve(x):\n    return x + 1\n```';
  const pickedBlank = extractStagedCodeBlock(blankTag, { language: 'python' });
  assert.equal(pickedBlank.found, true);
  assert.equal(pickedBlank.code, 'def solve(x):\n    return x + 1');

  assert.equal(
    extractStagedCodeBlock('```python\nNo error to fix\n```', { language: 'python' }).found,
    false
  );
  assert.equal(extractStagedCodeBlock('```sql\n   \n```', { language: 'sql' }).found, false);
});

test('computeLineDiff calculates exact +N/-M stats and isDestructiveRewrite flag', () => {
  const orig = 'line1\r\nline2\r\nline3\r\nline4';
  const next = 'line1\nline2_fixed\nline3\nline4\nline5';
  const diff = computeLineDiff(orig, next);
  assert.equal(diff.isNoOp, false);
  assert.equal(diff.isDestructiveRewrite, false);
  assert.equal(diff.stats.added, 2);
  assert.equal(diff.stats.removed, 1);
  assert.equal(diff.stats.unchanged, 3);

  const bigOrig = ['a', 'b', 'c', 'd', 'e'].join('\n');
  const smallRepl = 'z';
  const destructive = computeLineDiff(bigOrig, smallRepl);
  assert.equal(destructive.isDestructiveRewrite, true);
});

test('detectPartialSnippet & prepareStagedEdit block partial snippets on multi-line Python & SQL files', () => {
  const multiLinePy = [
    'def compute_metrics(items):',
    '    total = 0',
    '    count = 0',
    '    for item in items:',
    '        if item > 0:',
    '            total += item',
    '            count += 1',
    '    avg = total / count if count else 0',
    '    variance = sum((x - avg) ** 2 for x in items)',
    '    return total, avg, variance',
  ].join('\n');
  const partialPy = '    avg = total / max(1, count)';
  const pyCheck = detectPartialSnippet(multiLinePy, partialPy, 'python');
  assert.equal(pyCheck.isPartialSnippet, true);

  const stagedPy = prepareStagedEdit({
    originalCode: multiLinePy,
    responseText: `Fix only the zero division line:\n\`\`\`py\n${partialPy}\n\`\`\``,
    language: 'python',
    mode: 'learn',
  });
  assert.equal(stagedPy.canStage, false);
  assert.equal(stagedPy.isPartialSnippet, true);

  const multiLineSql = [
    'WITH Base AS (',
    '  SELECT ProductID,',
    '         Name,',
    '         ListPrice,',
    '         Color',
    '  FROM SalesLT.Product',
    '  WHERE ListPrice > 100',
    ')',
    'SELECT TOP 10 ProductID, Name',
    'FROM Base',
    'ORDER BY ListPrice DESC;',
  ].join('\n');
  const partialSql = '  WHERE ListPrice >= 100';
  const stagedSql = prepareStagedEdit({
    originalCode: multiLineSql,
    responseText: `\`\`\`sql\n${partialSql}\n\`\`\``,
    language: 'sql',
    mode: 'learn',
  });
  assert.equal(stagedSql.canStage, false);
  assert.equal(stagedSql.isPartialSnippet, true);
});

test('TEST_MODE_STAGING_POLICY enforces empty-editor guard, change cap, and enabled toggle', () => {
  assert.equal(TEST_MODE_STAGING_POLICY.enabled, true);

  // Empty editor in test mode is blocked
  const emptyTest = canStageEditInMode('', 'SELECT * FROM SalesLT.Product;', 'test');
  assert.equal(emptyTest.allowed, false);

  // Localized fix within cap is allowed in test mode
  const origSql = [
    'SELECT ProductID, Name, ListPrice',
    'FROM SalesLT.Product',
    'WHERE ListPrice > 500',
    'ORDER BY ListPrice DESC;',
  ].join('\n');
  const localizedSql = [
    'SELECT ProductID, Name, ListPrice',
    'FROM SalesLT.Product',
    'WHERE ListPrice >= 500',
    'ORDER BY ListPrice DESC;',
  ].join('\n');
  const okTest = canStageEditInMode(origSql, localizedSql, 'test');
  assert.equal(okTest.allowed, true);
  assert.equal(okTest.changedLines, 1);

  // Oversized rewrite in test mode is blocked
  const largeRewrite = [
    'SELECT pc.Name,',
    '       COUNT(*) AS Total,',
    '       AVG(p.ListPrice) AS AvgPrice,',
    '       MAX(p.ListPrice) AS MaxPrice,',
    '       MIN(p.ListPrice) AS MinPrice',
    'FROM SalesLT.Product p',
    'JOIN SalesLT.ProductCategory pc ON p.ProductCategoryID = pc.ProductCategoryID',
    'GROUP BY pc.Name',
    'HAVING COUNT(*) > 2',
    'ORDER BY Total DESC;',
  ].join('\n');
  const blockedLarge = canStageEditInMode(origSql, largeRewrite, 'test');
  assert.equal(blockedLarge.allowed, false);

  // Disabling policy blocks all staging in test mode
  const disabledPolicy = canStageEditInMode(origSql, localizedSql, 'test', {
    ...TEST_MODE_STAGING_POLICY,
    enabled: false,
  });
  assert.equal(disabledPolicy.allowed, false);
});
