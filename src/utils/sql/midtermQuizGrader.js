/**
 * A Mid-term question counts towards score, progress and Solved denominators only when it is
 * active and not flagged as shown-not-graded (`graded: false`, Phụ lục 5 Phần B mục B.5).
 */
export function isGradedMidtermQuestion(question) {
  return Boolean(question) && question.status === 'active' && question.graded !== false;
}

export function gradeMidtermQuestion(question, submission, keyEntry) {
  if (!question || question.status !== 'active') {
    return {
      pass: false,
      inactive: true,
      reason: question?.inactiveReason || 'This question is currently inactive.',
    };
  }
  if (question.graded === false) {
    return {
      pass: false,
      ungraded: true,
      reason: 'This question is not graded.',
      sampleAnswer: keyEntry?.sampleAnswer || '',
    };
  }
  if (!keyEntry) {
    return {
      pass: false,
      reason: 'No grading key found for this question.',
    };
  }

  const type = question.type;
  if (type === 'single') {
    const selected = typeof submission === 'string' ? submission.trim() : '';
    if (!selected) {
      return { pass: false, reason: 'No option selected.' };
    }
    const pass = Array.isArray(keyEntry.correctIds) && keyEntry.correctIds[0] === selected;
    return {
      pass,
      reason: pass ? 'Correct!' : 'Incorrect answer.',
      correctDisplay: keyEntry.correctDisplay,
      explanation: keyEntry.explanation,
      explanationSource: keyEntry.explanationSource,
    };
  }

  if (type === 'multi') {
    const selectedArr = Array.isArray(submission) ? [...new Set(submission.filter(Boolean))].sort() : [];
    if (selectedArr.length === 0) {
      return { pass: false, reason: 'No option selected.' };
    }
    const expectedArr = Array.isArray(keyEntry.correctIds) ? [...keyEntry.correctIds].sort() : [];
    const pass =
      selectedArr.length === expectedArr.length &&
      selectedArr.every((val, idx) => val === expectedArr[idx]);
    return {
      pass,
      reason: pass ? 'Correct (all correct options selected)!' : 'Selected options do not match the full correct answer set (missing or extra selection).',
      correctDisplay: keyEntry.correctDisplay,
      explanation: keyEntry.explanation,
      explanationSource: keyEntry.explanationSource,
    };
  }

  if (type === 'ordering') {
    const orderArr = Array.isArray(submission) ? submission.filter(Boolean) : [];
    const expected = Array.isArray(keyEntry.expectedOrder) ? keyEntry.expectedOrder : [];
    if (orderArr.length !== expected.length) {
      return { pass: false, reason: 'Incomplete ordering.' };
    }
    const pass = orderArr.every((val, idx) => val === expected[idx]);
    return {
      pass,
      reason: pass ? 'Exact order is correct!' : 'The step order does not match the expected answer.',
      correctDisplay: keyEntry.correctDisplay,
      explanation: keyEntry.explanation,
      explanationSource: keyEntry.explanationSource,
    };
  }

  if (type === 'matching') {
    const mapObj = submission && typeof submission === 'object' && !Array.isArray(submission) ? submission : {};
    const expectedMap = keyEntry.expectedMap || {};
    const slotIds = Object.keys(expectedMap);
    const hasEmpty = slotIds.some((sid) => !mapObj[sid]);
    if (hasEmpty) {
      return { pass: false, reason: 'Please match all slots before checking.' };
    }
    const usedValues = slotIds.map((sid) => mapObj[sid]);
    if (new Set(usedValues).size !== slotIds.length) {
      return { pass: false, reason: 'Each option can only be matched to one slot (no duplicates).' };
    }
    const pass = slotIds.every((sid) => mapObj[sid] === expectedMap[sid]);
    return {
      pass,
      reason: pass ? 'All pairs matched correctly!' : 'One or more matched pairs are incorrect.',
      correctDisplay: keyEntry.correctDisplay,
      explanation: keyEntry.explanation,
      explanationSource: keyEntry.explanationSource,
    };
  }

  if (type === 'text') {
    const val = String(submission || '').trim().toLowerCase();
    if (!val) {
      return { pass: false, reason: 'Please enter an answer before checking.' };
    }
    const accepted = Array.isArray(keyEntry.accepted) ? keyEntry.accepted.map((a) => String(a).trim().toLowerCase()) : [];
    const pass = accepted.includes(val);
    return {
      pass,
      reason: pass ? 'Correct!' : 'Your answer does not match the expected answer.',
      correctDisplay: keyEntry.correctDisplay,
      explanation: keyEntry.explanation,
      explanationSource: keyEntry.explanationSource,
    };
  }

  return { pass: false, reason: 'Unsupported question type.' };
}

export function reorderList(items, fromIndex, toIndex) {
  if (!Array.isArray(items)) return [];
  if (fromIndex < 0 || fromIndex >= items.length || toIndex < 0 || toIndex >= items.length || fromIndex === toIndex) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}
