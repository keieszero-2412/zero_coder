/**
 * Lazy exam-id -> answer-module loader registry for Database Tests.
 * Answer modules are dynamically imported ONLY when the user explicitly clicks
 * "Show answer" / "Xem đáp án tham khảo" — never statically imported or preloaded.
 */

const loadFinalExercisesAnswers = async () => {
  const { FINAL_EXERCISES_ANSWERS } = await import('../../data/database/finalExercisesAnswers.js');
  return FINAL_EXERCISES_ANSWERS;
};

export const DATABASE_ANSWER_LOADERS = Object.freeze({
  'database-mock-test-1': async () => {
    const { MOCK_TEST_1_ANSWERS } = await import('../../data/database/mockTest1Answers.js');
    return MOCK_TEST_1_ANSWERS;
  },
  'database-test-1': async () => {
    const { TEST_1_ANSWERS } = await import('../../data/database/test1Answers.js');
    return TEST_1_ANSWERS;
  },
  'database-test-2': async () => {
    const { TEST_2_ANSWERS } = await import('../../data/database/test2Answers.js');
    return TEST_2_ANSWERS;
  },
  'database-test-3': async () => {
    const { TEST_3_ANSWERS } = await import('../../data/database/test3Answers.js');
    return TEST_3_ANSWERS;
  },
  'database-test-4': async () => {
    const { TEST_4_ANSWERS } = await import('../../data/database/test4Answers.js');
    return TEST_4_ANSWERS;
  },
  'database-test-5': async () => {
    const { TEST_5_ANSWERS } = await import('../../data/database/test5Answers.js');
    return TEST_5_ANSWERS;
  },
  'database-test-6': async () => {
    const { TEST_6_ANSWERS } = await import('../../data/database/test6Answers.js');
    return TEST_6_ANSWERS;
  },
  'database-test-7': async () => {
    const { TEST_7_ANSWERS } = await import('../../data/database/test7Answers.js');
    return TEST_7_ANSWERS;
  },
  'database-quiz-5': async () => {
    const { QUIZ_5_ANSWERS } = await import('../../data/database/quiz5Answers.js');
    return QUIZ_5_ANSWERS;
  },
  'database-quiz-9': async () => {
    const { QUIZ_9_ANSWERS } = await import('../../data/database/quiz9Answers.js');
    return QUIZ_9_ANSWERS;
  },
  'database-quiz-10': async () => {
    const { QUIZ_10_ANSWERS } = await import('../../data/database/quiz10Answers.js');
    return QUIZ_10_ANSWERS;
  },
  'database-quiz-11': async () => {
    const { QUIZ_11_ANSWERS } = await import('../../data/database/quiz11Answers.js');
    return QUIZ_11_ANSWERS;
  },
  'database-quiz-12': async () => {
    const { QUIZ_12_ANSWERS } = await import('../../data/database/quiz12Answers.js');
    return QUIZ_12_ANSWERS;
  },
  'database-gen-quiz-9-12': async () => {
    const { GEN_QUIZ_9_12_ANSWERS } = await import('../../data/database/genQuiz9to12Answers.js');
    return GEN_QUIZ_9_12_ANSWERS;
  },
  'database-gen-quiz-9-12-2': async () => {
    const { GEN_QUIZ_9_12_2_ANSWERS } = await import('../../data/database/genQuiz9to12_2Answers.js');
    return GEN_QUIZ_9_12_2_ANSWERS;
  },
  'database-gen-quiz-9-12-3': async () => {
    const { GEN_QUIZ_9_12_3_ANSWERS } = await import('../../data/database/genQuiz9to12_3Answers.js');
    return GEN_QUIZ_9_12_3_ANSWERS;
  },
  'database-gen-quiz-9-12-4': async () => {
    const { GEN_QUIZ_9_12_4_ANSWERS } = await import('../../data/database/genQuiz9to12_4Answers.js');
    return GEN_QUIZ_9_12_4_ANSWERS;
  },
  'database-gen-quiz-9-12-5': async () => {
    const { GEN_QUIZ_9_12_5_ANSWERS } = await import('../../data/database/genQuiz9to12_5Answers.js');
    return GEN_QUIZ_9_12_5_ANSWERS;
  },
  'database-exercise-1': loadFinalExercisesAnswers,
  'database-exercise-2': async () => {
    const { EXERCISE_2_ANSWERS } = await import('../../data/database/exercise2Answers.js');
    return EXERCISE_2_ANSWERS;
  },
  'database-exercise-3': async () => {
    const { EXERCISE_3_ANSWERS } = await import('../../data/database/exercise3Answers.js');
    return EXERCISE_3_ANSWERS;
  },
  'database-lecture-10-exercises': async () => {
    const { LECTURE_10_EXERCISE_ANSWERS } = await import('../../data/database/lecture10ExerciseAnswers.js');
    return LECTURE_10_EXERCISE_ANSWERS;
  },
  'database-lecture-11-exercises': async () => {
    const { LECTURE_11_EXERCISE_ANSWERS } = await import('../../data/database/lecture11ExerciseAnswers.js');
    return LECTURE_11_EXERCISE_ANSWERS;
  },
  'database-lecture-12-exercises': async () => {
    const { LECTURE_12_EXERCISE_ANSWERS } = await import('../../data/database/lecture12ExerciseAnswers.js');
    return LECTURE_12_EXERCISE_ANSWERS;
  },
});

/**
 * Dynamically loads the reference SQL answer for a question by examId.
 * Returns { sql: '', missing: true } when examId is unknown or questionId has no entry.
 * @param {{ examId?: string, questionId?: string, registry?: Record<string, () => Promise<Record<string, string>>> }} params
 * @returns {Promise<{ sql: string, missing: boolean }>}
 */
export async function loadDatabaseTestAnswer({
  examId,
  questionId,
  registry = DATABASE_ANSWER_LOADERS,
} = {}) {
  const loader = examId && registry ? registry[examId] : null;
  if (typeof loader !== 'function' || !questionId) {
    return { sql: '', missing: true };
  }
  const answersMap = await loader();
  const sql = answersMap?.[questionId] || '';
  return { sql, missing: !sql };
}
