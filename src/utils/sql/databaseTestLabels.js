/**
 * Short display labels for Database Tests & Quiz sets.
 * Keeps underlying IDs, storage keys, and routes 100% unchanged.
 */

export const DATABASE_SET_SHORT_LABELS = Object.freeze({
  'database-mock-test-1': 'Mock test 1',
  'database-test-1': 'Test 1',
  'database-test-2': 'Test 2',
  'database-test-3': 'Test 3',
  'database-test-4': 'Test 4',
  'database-test-5': 'Test 5',
  'database-test-6': 'Test 6',
  'database-test-7': 'Test 7',
  'database-quiz-5': 'Quiz 5',
  'database-quiz-9': 'Quiz 9',
  'database-quiz-10': 'Quiz 10',
  'database-quiz-11': 'Quiz 11',
  'database-quiz-12': 'Quiz 12',
  'database-gen-quiz-9-12': 'Gen 1',
  'database-gen-quiz-9-12-2': 'Gen 2',
  'database-gen-quiz-9-12-3': 'Gen 3',
  'database-gen-quiz-9-12-4': 'Gen 4',
  'database-gen-quiz-9-12-5': 'Gen 5',
  'database-exercise-1': 'Exercise 1',
  'database-exercise-2': 'Exercise 2',
  'database-exercise-3': 'Exercise 3',
  'database-quiz-1': 'Quiz 1',
  'database-quiz-2': 'Quiz 2',
  'database-quiz-3': 'Quiz 3',
  'database-quiz-7': 'Quiz 7',
});

/**
 * Returns the concise display label for a Database test/quiz set without mutating its id.
 * @param {string} setId
 * @param {string} [fallbackTitle]
 * @returns {string}
 */
export function getShortDatabaseSetLabel(setId, fallbackTitle = '') {
  if (setId && DATABASE_SET_SHORT_LABELS[setId]) {
    return DATABASE_SET_SHORT_LABELS[setId];
  }
  const raw = String(fallbackTitle || setId || '').trim();
  if (!raw) return '';
  // Strip verbose suffixes like " — AdventureWorks..." or " - Lecture..."
  const stripped = raw.split(/\s+[—–-]\s+/)[0].trim();
  if (/^mock\s+test\s+(\d+)$/i.test(stripped)) {
    return stripped.replace(/^mock\s+test/i, 'Mock test');
  }
  return stripped;
}

// Final list only. Workspace AI context and Mid-term retain their short labels.
const finalLabels = {
  'database-mock-test-1': 'Mock Test 1',
  'database-test-3': 'Test 3 - Đề luyện 1',
  'database-test-4': 'Test 4 - Đề luyện 2',
  'database-test-5': 'Test 5 - Đề luyện 3',
  'database-test-6': 'Test 6 - Đề luyện 4',
  'database-test-7': 'Test 7 - Đề luyện 5',
  'database-quiz-5': 'Quiz 5 - Basic SELECT',
  'database-quiz-9': 'Quiz 9 - CTE',
  'database-quiz-10': 'Quiz 10 - JOIN',
  'database-quiz-11': 'Quiz 11 - Aggregate Functions',
  'database-quiz-12': 'Quiz 12 - Window Functions',
  'database-exercise-1': 'Exercise 1 - Basic SELECT',
  'database-lecture-10-exercises': 'Exercise Lecture 10',
  'database-lecture-11-exercises': 'Exercise Lecture 11 - JOIN',
  'database-lecture-12-exercises': 'Exercise Lecture 12',
};

export function finalSetLabel({ id, title }) {
  return finalLabels[id] ?? getShortDatabaseSetLabel(id, title);
}

const groupLabels = { mock: 'Mock Test', test: 'Test', quiz: 'Quiz', gen: 'Gen', exercise: 'Exercise' };

export function finalGroupId(setId) {
  const family = setId.split('-')[1];
  return family === 'lecture' ? 'exercise' : family;
}

export function finalGroups(sets) {
  const groups = new Map();
  for (const set of sets) {
    const id = finalGroupId(set.id);
    if (!groups.has(id)) groups.set(id, { id, label: groupLabels[id], firstId: set.id, count: 0 });
    groups.get(id).count += set.items.length;
  }
  return [...groups.values()];
}
