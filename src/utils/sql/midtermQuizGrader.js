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
      reason: question?.inactiveReason || 'Câu hỏi này đang ở trạng thái chưa kích hoạt.',
    };
  }
  if (question.graded === false) {
    return {
      pass: false,
      ungraded: true,
      reason: 'Câu này không chấm điểm.',
      sampleAnswer: keyEntry?.sampleAnswer || '',
    };
  }
  if (!keyEntry) {
    return {
      pass: false,
      reason: 'Không tìm thấy khóa chấm cho câu hỏi này.',
    };
  }

  const type = question.type;
  if (type === 'single') {
    const selected = typeof submission === 'string' ? submission.trim() : '';
    if (!selected) {
      return { pass: false, reason: 'Bạn chưa chọn đáp án nào.' };
    }
    const pass = Array.isArray(keyEntry.correctIds) && keyEntry.correctIds[0] === selected;
    return {
      pass,
      reason: pass ? 'Chính xác!' : 'Đáp án chưa đúng.',
      correctDisplay: keyEntry.correctDisplay,
      explanation: keyEntry.explanation,
      explanationSource: keyEntry.explanationSource,
    };
  }

  if (type === 'multi') {
    const selectedArr = Array.isArray(submission) ? [...new Set(submission.filter(Boolean))].sort() : [];
    if (selectedArr.length === 0) {
      return { pass: false, reason: 'Bạn chưa chọn đáp án nào.' };
    }
    const expectedArr = Array.isArray(keyEntry.correctIds) ? [...keyEntry.correctIds].sort() : [];
    const pass =
      selectedArr.length === expectedArr.length &&
      selectedArr.every((val, idx) => val === expectedArr[idx]);
    return {
      pass,
      reason: pass ? 'Chính xác (đủ toàn bộ phương án đúng)!' : 'Chưa khớp hoàn toàn tập đáp án đúng (thiếu hoặc dư lựa chọn).',
      correctDisplay: keyEntry.correctDisplay,
      explanation: keyEntry.explanation,
      explanationSource: keyEntry.explanationSource,
    };
  }

  if (type === 'ordering') {
    const orderArr = Array.isArray(submission) ? submission.filter(Boolean) : [];
    const expected = Array.isArray(keyEntry.expectedOrder) ? keyEntry.expectedOrder : [];
    if (orderArr.length !== expected.length) {
      return { pass: false, reason: 'Thứ tự sắp xếp chưa đầy đủ.' };
    }
    const pass = orderArr.every((val, idx) => val === expected[idx]);
    return {
      pass,
      reason: pass ? 'Thứ tự chính xác 100%!' : 'Thứ tự các bước chưa khớp với đáp án chuẩn.',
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
      return { pass: false, reason: 'Vui lòng ghép đủ tất cả các ô trước khi nộp.' };
    }
    const usedValues = slotIds.map((sid) => mapObj[sid]);
    if (new Set(usedValues).size !== slotIds.length) {
      return { pass: false, reason: 'Mỗi lựa chọn chỉ được ghép cho một ô (không trùng lặp).' };
    }
    const pass = slotIds.every((sid) => mapObj[sid] === expectedMap[sid]);
    return {
      pass,
      reason: pass ? 'Ghép nối chính xác tất cả các cặp!' : 'Một hoặc nhiều cặp ghép nối chưa đúng.',
      correctDisplay: keyEntry.correctDisplay,
      explanation: keyEntry.explanation,
      explanationSource: keyEntry.explanationSource,
    };
  }

  if (type === 'text') {
    const val = String(submission || '').trim().toLowerCase();
    if (!val) {
      return { pass: false, reason: 'Vui lòng nhập câu trả lời trước khi nộp.' };
    }
    const accepted = Array.isArray(keyEntry.accepted) ? keyEntry.accepted.map((a) => String(a).trim().toLowerCase()) : [];
    const pass = accepted.includes(val);
    return {
      pass,
      reason: pass ? 'Chính xác!' : 'Câu trả lời chưa khớp với đáp án chuẩn.',
      correctDisplay: keyEntry.correctDisplay,
      explanation: keyEntry.explanation,
      explanationSource: keyEntry.explanationSource,
    };
  }

  return { pass: false, reason: 'Dạng câu hỏi chưa được hỗ trợ.' };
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
