import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DB_DATA_DIR = path.join(ROOT, 'src/data/database');

const SOURCE_FILES = [
  'mockTest1.json',
  'test1.json',
  'test2.json',
  'test3.json',
  'test4.json',
  'test5.json',
  'test6.json',
  'test7.json',
  'quiz5.json',
  'quiz9.json',
  'quiz10.json',
  'quiz11.json',
  'quiz12.json',
  'genQuiz9to12.json',
  'genQuiz9to12_2.json',
  'genQuiz9to12_3.json',
  'genQuiz9to12_4.json',
  'genQuiz9to12_5.json',
  'finalExercises.json',
  'lecture10Exercises.json',
  'lecture11Exercises.json',
  'lecture12Exercises.json',
  'midtermQuizzes.json',
];

test('G3 DatabaseTestsView uses React.lazy for workspaces and lightweight testsIndex.json', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/database/DatabaseTestsView.jsx'), 'utf8');
  assert.match(src, /const\s+SqlMockTestWorkspaceLazy\s*=\s*lazy\(/, 'SqlMockTestWorkspace must be React.lazy');
  assert.match(src, /const\s+MidtermQuizWorkspaceLazy\s*=\s*lazy\(/, 'MidtermQuizWorkspace must be React.lazy');
  assert.match(src, /testsIndex\.json/, 'DatabaseTestsView must load testsIndex.json');
  for (const file of SOURCE_FILES) {
    assert.equal(
      new RegExp(`^import\\s+.*${file}`, 'm').test(src),
      false,
      `DatabaseTestsView.jsx must not statically import ${file}`
    );
  }
});

test('G3 testsIndex.json matches all 23 source database JSON files 1:1 (253 Final / 24 groups + 49 Midterm)', () => {
  const idxPath = path.join(DB_DATA_DIR, 'testsIndex.json');
  assert.equal(fs.existsSync(idxPath), true, 'Missing src/data/database/testsIndex.json');
  const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));

  const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DB_DATA_DIR, f), 'utf8'));

  // Final categories parity
  const expectedFinalSets = [];
  for (const f of SOURCE_FILES.filter((source) => source !== 'midtermQuizzes.json')) {
    const data = readJson(f);
    for (const set of data.sets || [data]) {
      expectedFinalSets.push({ id: set.id, title: set.title, sourceKey: f, questions: set.questions || [] });
    }
  }

  assert.equal(idx.final.length, 24, 'Final must have 24 groups');
  assert.equal(idx.final.length, expectedFinalSets.length);
  let totalFinalQuestions = 0;
  for (let i = 0; i < expectedFinalSets.length; i += 1) {
    const exp = expectedFinalSets[i];
    const act = idx.final[i];
    assert.equal(act.id, exp.id);
    assert.equal(act.title, exp.title);
    assert.equal(act.sourceKey, exp.sourceKey);
    assert.equal(act.questions.length, exp.questions.length);
    for (let j = 0; j < exp.questions.length; j += 1) {
      totalFinalQuestions += 1;
      const eq = exp.questions[j];
      const aq = act.questions[j];
      assert.equal(aq.id, eq.id);
      assert.equal(aq.title, eq.title);
      assert.equal(aq.status, eq.status);
      assert.equal(aq.mode, eq.mode);
      assert.equal(aq.graded, eq.graded);
      assert.equal(Boolean(aq.isBonus), Boolean(eq.isBonus));
      assert.equal(aq.confidence, eq.confidence);
      assert.equal(aq.inactiveReason, eq.inactiveReason);
      assert.equal(aq.expectedResultSet, undefined, 'Index must not include expectedResultSet');
      assert.equal(aq.expectedResultSets, undefined, 'Index must not include expectedResultSets');
      assert.equal(aq.examples, undefined, 'Index must not include examples');
    }
  }
  assert.equal(totalFinalQuestions, 253, 'Final must total 253 questions');

  // Midterm parity
  const midData = readJson('midtermQuizzes.json');
  assert.equal(idx.mid.length, (midData.quizzes || []).length);
  let totalMidQuestions = 0;
  for (let i = 0; i < (midData.quizzes || []).length; i += 1) {
    const expQuiz = midData.quizzes[i];
    const actQuiz = idx.mid[i];
    assert.equal(actQuiz.id, expQuiz.id);
    assert.equal(actQuiz.title, expQuiz.title);
    assert.equal(actQuiz.questions.length, (expQuiz.questions || []).length);
    for (let j = 0; j < (expQuiz.questions || []).length; j += 1) {
      totalMidQuestions += 1;
      const eq = expQuiz.questions[j];
      const aq = actQuiz.questions[j];
      assert.equal(aq.id, eq.id);
      assert.equal(aq.status, eq.status);
      assert.equal(aq.graded, eq.graded);
    }
  }
  assert.equal(totalMidQuestions, 49, 'Midterm must total 49 questions');
});
