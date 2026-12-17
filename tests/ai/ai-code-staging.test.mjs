import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TEST_MODE_MANUAL_APPLY_POLICY,
  TEST_MODE_STAGING_POLICY,
  canStageEditInMode,
  computeLineDiff,
  detectPartialSnippet,
  extractStagedCodeBlock,
  hasExecutableSql,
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

test('H2: TEST_MODE_MANUAL_APPLY_POLICY allows 1-line to 4-line SQL Apply Fix while Debug SQL keeps line cap with Vietnamese notice', () => {
  const oneLineSql = 'SELECT TOP 5 Name, Color, ListPrice FROM SalesLT.Product;';
  const fourLineSql = [
    'SELECT TOP 5 Name, Color, ListPrice',
    'FROM SalesLT.Product',
    "WHERE Color = 'Red'",
    'ORDER BY ListPrice DESC;',
  ].join('\n');

  // Auto-stage (Debug SQL) still enforces TEST_MODE_STAGING_POLICY (4 changed lines > limit 3) with Vietnamese message
  const debugBlocked = prepareStagedEdit({
    originalCode: oneLineSql,
    responseText: `\`\`\`sql\n${fourLineSql}\n\`\`\``,
    language: 'sql',
    mode: 'test',
    policy: TEST_MODE_STAGING_POLICY,
  });
  assert.equal(debugBlocked.canStage, false);
  assert.equal(debugBlocked.modeGuard.allowed, false);
  assert.equal(debugBlocked.modeGuard.changedLines, 4);
  assert.equal(debugBlocked.modeGuard.limit, 3);
  assert.equal(debugBlocked.blockedReason.includes('Test mode allows only'), false);
  assert.ok(/dòng/.test(debugBlocked.blockedReason), 'Blocked reason must be clear Vietnamese');

  // Manual Apply Fix button in SQL Mock Test relaxes line limit
  const manualAllowed = prepareStagedEdit({
    originalCode: oneLineSql,
    codeOverride: fourLineSql,
    language: 'sql',
    mode: 'test',
    policy: TEST_MODE_MANUAL_APPLY_POLICY,
  });
  assert.equal(manualAllowed.canStage, true);
  assert.equal(manualAllowed.modeGuard.allowed, true);
  assert.equal(manualAllowed.stagedCode, fourLineSql);

  // Empty editor still blocks Apply Fix with Vietnamese reason
  const manualEmptyBlocked = prepareStagedEdit({
    originalCode: '   ',
    codeOverride: fourLineSql,
    language: 'sql',
    mode: 'test',
    policy: TEST_MODE_MANUAL_APPLY_POLICY,
  });
  assert.equal(manualEmptyBlocked.canStage, false);
  assert.equal(manualEmptyBlocked.modeGuard.allowed, false);
  assert.ok(/trống/i.test(manualEmptyBlocked.blockedReason), 'Empty-editor reason must be Vietnamese');
});

test('PL6 K2: hasExecutableSql rejects empty and comment-only SQL and MANUAL_APPLY stages 1-to-5 line Debug fix', () => {
  assert.equal(hasExecutableSql(''), false);
  assert.equal(hasExecutableSql('   \n\t  '), false);
  assert.equal(hasExecutableSql('-- single-line SQL comment'), false);
  assert.equal(hasExecutableSql('/* block SQL comment */'), false);
  assert.equal(hasExecutableSql('-- top comment\n/* multi\nline */\n   '), false);
  assert.equal(hasExecutableSql('SELECT 1;'), true);
  assert.equal(hasExecutableSql('-- header\nSELECT 1;'), true);
  assert.equal(hasExecutableSql('/* note */ SELECT 1;'), true);

  const oneLine = 'SELECT ProductID FROM SalesLT.Product;';
  const fiveLines = [
    'SELECT ProductID, Name, Color, ListPrice',
    'FROM SalesLT.Product',
    "WHERE Color = 'Red'",
    '  AND ListPrice > 1000',
    'ORDER BY ProductID ASC;',
  ].join('\n');

  const staged = prepareStagedEdit({
    originalCode: oneLine,
    responseText: `Gợi ý: thiếu cột và điều kiện lọc.\n\`\`\`sql\n${fiveLines}\n\`\`\``,
    language: 'sql',
    mode: 'test',
    policy: TEST_MODE_MANUAL_APPLY_POLICY,
  });
  assert.equal(staged.canStage, true);
  assert.equal(staged.stagedCode, fiveLines);

  const emptyBlocked = prepareStagedEdit({
    originalCode: '',
    responseText: `\`\`\`sql\n${fiveLines}\n\`\`\``,
    language: 'sql',
    mode: 'test',
    policy: TEST_MODE_MANUAL_APPLY_POLICY,
  });
  assert.equal(emptyBlocked.canStage, false);
});
