export const TEST_MODE_STAGING_POLICY = {
  enabled: true,
  maxChangedLinesFloor: 3,
  maxChangedRatio: 0.4,
  requireNonEmptyUserCode: true,
};

export const TEST_MODE_MANUAL_APPLY_POLICY = {
  enabled: true,
  enforceLineLimit: false,
  requireNonEmptyUserCode: true,
};

export function normalizeLineEndings(text) {
  if (text === null || text === undefined) return '';
  return String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Returns true if the SQL editor contains any statement/token beyond
 * whitespace, single-line (`--`) comments, and block comments.
 */
export function hasExecutableSql(sql) {
  const cleaned = normalizeLineEndings(sql)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--[^\n]*/g, '')
    .trim();
  return cleaned.length > 0;
}

const LANG_ALIASES = {
  sql: new Set(['sql', 'tsql', 'mssql', 'sqlite', 'postgresql', 'mysql', '']),
  python: new Set(['python', 'py', 'python3', '']),
};

function matchesLanguage(tag, targetLanguage) {
  if (!targetLanguage || targetLanguage === 'any') return true;
  const normalizedTag = String(tag || '').trim().toLowerCase();
  const allowed = LANG_ALIASES[targetLanguage];
  if (!allowed) return normalizedTag === targetLanguage.toLowerCase() || normalizedTag === '';
  return allowed.has(normalizedTag);
}

/**
 * Extracts all fenced code blocks cleanly from markdown prose and selects the most
 * appropriate fix candidate for the target language.
 */
export function extractStagedCodeBlock(responseText, { language = 'any' } = {}) {
  const normalized = normalizeLineEndings(responseText);
  if (!normalized.trim()) {
    return { code: '', languageTag: '', blockCount: 0, found: false };
  }

  const fenceRegex = /```([a-zA-Z0-9_-]*)[ \t]*\n([\s\S]*?)```/g;
  const blocks = [];
  let match;
  while ((match = fenceRegex.exec(normalized)) !== null) {
    const tag = String(match[1] || '').trim().toLowerCase();
    const body = match[2].replace(/\n+$/, '');
    if (body.trim()) {
      blocks.push({ tag, code: body });
    }
  }

  if (blocks.length === 0) {
    return { code: '', languageTag: '', blockCount: 0, found: false };
  }

  let selected = null;
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    if (blocks[i].tag && matchesLanguage(blocks[i].tag, language)) {
      selected = blocks[i];
      break;
    }
  }
  if (!selected) {
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      if (matchesLanguage(blocks[i].tag, language)) {
        selected = blocks[i];
        break;
      }
    }
  }
  if (!selected) {
    selected = blocks[blocks.length - 1];
  }

  const lower = selected.code.trim().toLowerCase();
  if (lower === 'no error to fix') {
    return { code: '', languageTag: selected.tag, blockCount: blocks.length, found: false };
  }

  return {
    code: selected.code,
    languageTag: selected.tag,
    blockCount: blocks.length,
    found: true,
  };
}

/**
 * Computes an LCS line-level diff with accurate line numbers and rewrite metrics.
 */
export function computeLineDiff(originalCode = '', proposedCode = '') {
  const normOrig = normalizeLineEndings(originalCode);
  const normProp = normalizeLineEndings(proposedCode);

  const origTrimmed = normOrig.trim();
  const propTrimmed = normProp.trim();
  const isNoOp = origTrimmed === propTrimmed;

  const oldLines = normOrig === '' ? [] : normOrig.split('\n');
  const newLines = normProp === '' ? [] : normProp.split('\n');

  const n = oldLines.length;
  const m = newLines.length;

  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines = [];
  let i = 0;
  let j = 0;
  let oldNum = 1;
  let newNum = 1;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < n || j < m) {
    if (i < n && j < m && oldLines[i] === newLines[j]) {
      lines.push({ type: 'unchanged', text: oldLines[i], oldLine: oldNum, newLine: newNum });
      i += 1;
      j += 1;
      oldNum += 1;
      newNum += 1;
      unchanged += 1;
    } else if (i < n && (j === m || dp[i + 1][j] >= dp[i][j + 1])) {
      lines.push({ type: 'removed', text: oldLines[i], oldLine: oldNum, newLine: null });
      i += 1;
      oldNum += 1;
      removed += 1;
    } else if (j < m) {
      lines.push({ type: 'added', text: newLines[j], oldLine: null, newLine: newNum });
      j += 1;
      newNum += 1;
      added += 1;
    }
  }

  const originalNonEmpty = oldLines.filter((l) => l.trim().length > 0).length;
  const proposedNonEmpty = newLines.filter((l) => l.trim().length > 0).length;
  const removedNonEmpty = lines.filter((l) => l.type === 'removed' && l.text.trim().length > 0).length;
  const removedNonEmptyRatio = originalNonEmpty > 0 ? removedNonEmpty / originalNonEmpty : 0;

  return {
    lines,
    isNoOp,
    isDestructiveRewrite: originalNonEmpty >= 3 && removedNonEmptyRatio > 0.7,
    stats: {
      added,
      removed,
      unchanged,
      changedLines: Math.max(added, removed),
      totalChangedOps: added + removed,
      originalNonEmpty,
      proposedNonEmpty,
      removedNonEmptyRatio,
    },
  };
}

/**
 * Protects multi-line user files/queries from accidental truncation when the AI
 * returns only a small isolated snippet instead of the complete edited file.
 */
export function detectPartialSnippet(originalCode = '', proposedCode = '', language = 'any') {
  const origLines = normalizeLineEndings(originalCode)
    .split('\n')
    .filter((l) => l.trim().length > 0);
  const propLines = normalizeLineEndings(proposedCode)
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (origLines.length < 8 || propLines.length === 0) {
    return { isPartialSnippet: false, reason: null };
  }

  const ratio = propLines.length / origLines.length;
  if (ratio >= 0.5) {
    return { isPartialSnippet: false, reason: null };
  }

  const origFirst = origLines[0].trim();
  const origLast = origLines[origLines.length - 1].trim();
  const propFirst = propLines[0].trim();
  const propLast = propLines[propLines.length - 1].trim();

  const anchorsPreserved = origFirst === propFirst && origLast === propLast;
  if (anchorsPreserved) {
    return { isPartialSnippet: false, reason: null };
  }

  if (language === 'python') {
    const origHasDef = origLines.some((l) => /^def\s+\w+/.test(l.trim()));
    const propHasDef = propLines.some((l) => /^def\s+\w+/.test(l.trim()));
    if (!propHasDef || (origHasDef && propLines.length < origLines.length * 0.5)) {
      return {
        isPartialSnippet: true,
        reason: `Proposed Python block (${propLines.length} lines) looks like a partial snippet of your ${origLines.length}-line file; kept in chat to avoid truncating code.`,
      };
    }
  }

  return {
    isPartialSnippet: true,
    reason: `Proposed block (${propLines.length} lines) is much shorter than your ${origLines.length}-line buffer; kept in chat so unchanged code is not truncated.`,
  };
}

/**
 * Policy guard controlling inline diff staging during active Mock Test attempts.
 */
export function canStageEditInMode(
  originalCode = '',
  proposedCode = '',
  mode = 'learn',
  policy = TEST_MODE_STAGING_POLICY
) {
  if (mode !== 'test') {
    return { allowed: true, reason: null };
  }
  if (!policy?.enabled) {
    return { allowed: false, reason: 'Áp dụng bản sửa trực tiếp đang bị tắt trong chế độ kiểm tra.' };
  }
  if (policy.requireNonEmptyUserCode && !String(originalCode || '').trim()) {
    return {
      allowed: false,
      reason: 'Trình soạn thảo đang trống. Hãy viết một câu SQL ban đầu trước khi áp dụng bản sửa trong chế độ kiểm tra.',
    };
  }

  const diff = computeLineDiff(originalCode, proposedCode);
  if (policy.enforceLineLimit === false) {
    return {
      allowed: true,
      reason: null,
      changedLines: diff.stats.changedLines,
      limit: null,
    };
  }

  const limit = Math.max(
    Number(policy.maxChangedLinesFloor) || 3,
    Math.ceil(diff.stats.originalNonEmpty * (Number(policy.maxChangedRatio) || 0.4))
  );

  if (diff.stats.changedLines > limit) {
    return {
      allowed: false,
      reason: `Bản sửa thay đổi quá nhiều dòng (${diff.stats.changedLines}/${limit} dòng) nên không tự áp dụng trong chế độ kiểm tra; gợi ý vẫn được giữ trong khung chat.`,
      changedLines: diff.stats.changedLines,
      limit,
    };
  }

  return {
    allowed: true,
    reason: null,
    changedLines: diff.stats.changedLines,
    limit,
  };
}

/**
 * Full staging pipeline combining extraction, no-op filtering, partial-snippet
 * protection, line diffing, and test-mode cap checks.
 */
export function prepareStagedEdit({
  originalCode = '',
  responseText = '',
  codeOverride = null,
  language = 'any',
  mode = 'learn',
  policy = TEST_MODE_STAGING_POLICY,
} = {}) {
  const normOrig = normalizeLineEndings(originalCode);
  let candidate = '';
  let languageTag = language;

  if (typeof codeOverride === 'string') {
    candidate = normalizeLineEndings(codeOverride).replace(/\n+$/, '');
  } else {
    const extracted = extractStagedCodeBlock(responseText, { language });
    if (!extracted.found) {
      return {
        canStage: false,
        stagedCode: '',
        diff: null,
        isNoOp: false,
        isPartialSnippet: false,
        isDestructiveRewrite: false,
        blockedReason: null,
        modeGuard: null,
        languageTag,
      };
    }
    candidate = extracted.code;
    languageTag = extracted.languageTag;
  }

  if (!candidate.trim()) {
    return {
      canStage: false,
      stagedCode: '',
      diff: null,
      isNoOp: false,
      isPartialSnippet: false,
      isDestructiveRewrite: false,
      blockedReason: null,
      modeGuard: null,
      languageTag,
    };
  }

  const diff = computeLineDiff(normOrig, candidate);
  if (diff.isNoOp) {
    return {
      canStage: false,
      stagedCode: candidate,
      diff,
      isNoOp: true,
      isPartialSnippet: false,
      isDestructiveRewrite: false,
      blockedReason: 'Proposed code matches your current editor buffer.',
      modeGuard: null,
      languageTag,
    };
  }

  const partial = detectPartialSnippet(normOrig, candidate, language);
  if (partial.isPartialSnippet) {
    return {
      canStage: false,
      stagedCode: candidate,
      diff,
      isNoOp: false,
      isPartialSnippet: true,
      isDestructiveRewrite: diff.isDestructiveRewrite,
      blockedReason: partial.reason,
      modeGuard: null,
      languageTag,
    };
  }

  const modeGuard = canStageEditInMode(normOrig, candidate, mode, policy);
  if (!modeGuard.allowed) {
    return {
      canStage: false,
      stagedCode: candidate,
      diff,
      isNoOp: false,
      isPartialSnippet: false,
      isDestructiveRewrite: diff.isDestructiveRewrite,
      blockedReason: modeGuard.reason,
      modeGuard,
      languageTag,
    };
  }

  return {
    canStage: true,
    stagedCode: candidate,
    diff,
    isNoOp: false,
    isPartialSnippet: false,
    isDestructiveRewrite: diff.isDestructiveRewrite,
    blockedReason: null,
    modeGuard,
    languageTag,
  };
}
