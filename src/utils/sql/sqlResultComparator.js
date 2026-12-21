/**
 * Pure SQL result-set comparator for Database Mock Tests.
 * Supports:
 * 1. Floating-point / DECIMAL numeric tolerance (default epsilon 1e-6)
 * 2. Case-insensitive column/alias matching (T-SQL convention)
 * 3. Multiset (bag) row comparison preserving duplicate counts when orderSensitive === false,
 *    and strict row-order comparison when orderSensitive === true
 * 4. NULL normalization (null, undefined, and 'None'/'NULL' sentinel alignment when enabled)
 */

function normalizeCell(val, { epsilon = 1e-6, treatNoneStringAsNull = true } = {}) {
  if (val === null || val === undefined) {
    return { kind: 'null', raw: null };
  }
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return { kind: 'null', raw: null };
    return { kind: 'number', value: val, epsilon };
  }
  const str = String(val).trim();
  if (treatNoneStringAsNull && (str === 'None' || str === 'NULL')) {
    return { kind: 'null', raw: null };
  }
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(str)) {
    const num = Number(str);
    if (Number.isFinite(num)) {
      return { kind: 'number', value: num, epsilon };
    }
  }
  return { kind: 'string', value: str };
}

function cellsEqual(a, b, epsilon = 1e-6) {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'null') return true;
  if (a.kind === 'number') {
    return Math.abs(a.value - b.value) <= epsilon;
  }
  return a.value === b.value;
}

function rowsEqual(rowA, rowB, epsilon = 1e-6) {
  if (rowA.length !== rowB.length) return false;
  for (let i = 0; i < rowA.length; i++) {
    if (!cellsEqual(rowA[i], rowB[i], epsilon)) return false;
  }
  return true;
}

// Ordered results need one pass. Avoid allocating two normalized matrices for large checks.
function orderedRowMatches(actual, expected, options) {
  if (actual.length !== expected.length) return false;
  for (let i = 0; i < actual.length; i++) {
    const a = actual[i];
    const b = expected[i];
    if (a === b && options.epsilon >= 0 && (a == null || typeof a === 'string' || Number.isFinite(a))) continue;
    if (!cellsEqual(normalizeCell(a, options), normalizeCell(b, options), options.epsilon)) return false;
  }
  return true;
}

export function compareSqlResultSets(
  actual,
  expected,
  { orderSensitive = false, epsilon = 1e-6, treatNoneStringAsNull = true } = {}
) {
  if (!actual || !Array.isArray(actual.columns) || !Array.isArray(actual.rows)) {
    return { pass: false, reason: 'No query result set was returned.' };
  }
  if (!expected || !Array.isArray(expected.columns) || !Array.isArray(expected.rows)) {
    return { pass: false, reason: 'Expected result set is unavailable.' };
  }

  const actualCols = actual.columns.map((c) => String(c || '').trim().toLowerCase());
  const expectedCols = expected.columns.map((c) => String(c || '').trim().toLowerCase());

  if (actualCols.length !== expectedCols.length) {
    return {
      pass: false,
      reason: `Column count mismatch: got ${actualCols.length} (${actual.columns.join(', ')}), expected ${expectedCols.length} (${expected.columns.join(', ')}).`,
    };
  }

  for (let i = 0; i < expectedCols.length; i++) {
    if (actualCols[i] !== expectedCols[i]) {
      return {
        pass: false,
        reason: `Column #${i + 1} mismatch: got "${actual.columns[i]}", expected "${expected.columns[i]}".`,
      };
    }
  }

  if (actual.rows.length !== expected.rows.length) {
    return {
      pass: false,
      reason: `Row count mismatch: got ${actual.rows.length} row(s), expected ${expected.rows.length} row(s).`,
    };
  }

  const normOpts = { epsilon, treatNoneStringAsNull };
  if (orderSensitive) {
    for (let i = 0; i < expected.rows.length; i++) {
      if (!orderedRowMatches(actual.rows[i], expected.rows[i], normOpts)) {
        return {
          pass: false,
          reason: `Row #${i + 1} differs from expected output (order-sensitive).`,
        };
      }
    }
    return { pass: true, reason: 'Result set matches expected output.' };
  }

  const normActual = actual.rows.map((r) => r.map((v) => normalizeCell(v, normOpts)));
  const normExpected = expected.rows.map((r) => r.map((v) => normalizeCell(v, normOpts)));

  // Multiset (bag) comparison preserving duplicate-row counts
  const used = new Array(normActual.length).fill(false);
  for (let eIdx = 0; eIdx < normExpected.length; eIdx++) {
    let matchedIdx = -1;
    for (let aIdx = 0; aIdx < normActual.length; aIdx++) {
      if (!used[aIdx] && rowsEqual(normActual[aIdx], normExpected[eIdx], epsilon)) {
        matchedIdx = aIdx;
        break;
      }
    }
    if (matchedIdx === -1) {
      return {
        pass: false,
        reason: `Expected row #${eIdx + 1} was not found (or duplicate count mismatch) in actual output.`,
      };
    }
    used[matchedIdx] = true;
  }

  return { pass: true, reason: 'Result set matches expected output.' };
}

export function compareSqlResultSequence(actual, expected) {
  if (actual.length !== expected.length) {
    let detail = '';
    // Name a missing part only if the remaining outputs agree in order.
    if (expected.length > 1 && actual.length === expected.length - 1) {
      const candidates = expected.flatMap((_, i) => {
        const remaining = expected.filter((_, j) => j !== i);
        return compareSqlResultSequence(actual, remaining).pass ? [i] : [];
      });
      if (candidates.length === 1) {
        const index = candidates[0];
        detail = ' Missing result ' + (index + 1) + ': ' + expected[index].columns.join(', ') + '.';
      }
    }
    return {
      pass: false,
      reason: `Expected ${expected.length} result sets, but received ${actual.length}.${detail}`,
    };
  }

  for (const [index, target] of expected.entries()) {
    const result = actual[index];
    const verdict = result?.truncated
      ? { pass: false, reason: 'Query output was truncated. Return only the rows requested.' }
      : compareSqlResultSets(result, target, { orderSensitive: Boolean(target.orderSensitive) });
    if (!verdict.pass) {
      return {
        pass: false,
        reason: expected.length > 1 ? `Result ${index + 1}: ${verdict.reason}` : verdict.reason,
      };
    }
  }
  return {
    pass: true,
    reason: expected.length > 1 ? 'All result sets match expected output.' : 'Result set matches expected output.',
  };
}
