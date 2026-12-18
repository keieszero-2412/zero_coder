/**
 * Short display labels for Database Tests & Quiz sets.
 * Keeps underlying IDs, storage keys, and routes 100% unchanged.
 */

export const DATABASE_SET_SHORT_LABELS = Object.freeze({
  'database-mock-test-1': 'Mock test 1',
  'database-test-1': 'Test 1',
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
