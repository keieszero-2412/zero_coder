import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DATABASE_ANSWER_LOADERS,
  loadDatabaseTestAnswer,
} from '../../src/utils/sql/databaseAnswerLoaders.js';

test('Phase A: registry loads sample answers for Mock Test 1, Quiz 5, and Exercise 1-3 lazily', async () => {
  const samples = [
    { examId: 'database-mock-test-1', questionId: 'db-mock1-q01', expectedSnippet: 'FROM SalesLT.Product' },
    { examId: 'database-test-2', questionId: 'db-test2-q08', expectedSnippet: 'LEFT JOIN SalesLT.SalesOrderHeader' },
    { examId: 'database-test-3', questionId: 'db-test3-q04', expectedSnippet: 'LEFT JOIN SalesOrderHeader' },
    { examId: 'database-quiz-5', questionId: 'db-quiz5-q01', expectedSnippet: 'ORDER BY Color ASC, ListPrice DESC' },
    { examId: 'database-exercise-1', questionId: 'db-ex1-q01', expectedSnippet: 'FROM SalesLT.Customer' },
    { examId: 'database-exercise-2', questionId: 'db-ex2-q01', expectedSnippet: 'FROM dbo.DimProduct' },
    { examId: 'database-exercise-3', questionId: 'db-ex3-q01-v2', expectedSnippet: 'FROM dbo.DimEmployee' },
  ];

  for (const sample of samples) {
    assert.equal(typeof DATABASE_ANSWER_LOADERS[sample.examId], 'function', `Missing loader for ${sample.examId}`);
    const result = await loadDatabaseTestAnswer({ examId: sample.examId, questionId: sample.questionId });
    assert.equal(result.missing, false, `${sample.examId} ${sample.questionId} should not be missing`);
    assert.ok(result.sql.includes(sample.expectedSnippet), `Expected snippet in ${sample.examId}`);
  }
});

test('Phase A: unknown examId or questionId returns missing: true without throwing', async () => {
  const unknownExam = await loadDatabaseTestAnswer({
    examId: 'database-quiz-nonexistent',
    questionId: 'db-x-q01',
  });
  assert.deepEqual(unknownExam, { sql: '', missing: true });

  const unknownQid = await loadDatabaseTestAnswer({
    examId: 'database-quiz-5',
    questionId: 'db-quiz5-q999',
  });
  assert.deepEqual(unknownQid, { sql: '', missing: true });
});

test('Phase A: no answer module is statically imported in loaders, workspace, or DatabaseTestsView', () => {
  const files = [
    new URL('../../src/utils/sql/databaseAnswerLoaders.js', import.meta.url),
    new URL('../../src/components/database/SqlMockTestWorkspace.jsx', import.meta.url),
    new URL('../../src/components/database/DatabaseTestsView.jsx', import.meta.url),
  ];

  for (const fileUrl of files) {
    const src = readFileSync(fileUrl, 'utf8');
    const staticImportRe = /^\s*import\s+[^;]*?from\s+['"][^'"]*Answers(?:\.js)?['"]/m;
    assert.equal(staticImportRe.test(src), false, `Static answer import found in ${fileUrl.pathname}`);
  }
});
