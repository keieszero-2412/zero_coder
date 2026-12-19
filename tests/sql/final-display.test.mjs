import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { finalGroups, finalSetLabel } from '../../src/utils/sql/databaseTestLabels.js';
import { lectureParts } from '../../src/utils/sql/lectureHighlights.js';

const data = name => JSON.parse(readFileSync(new URL('../../src/data/database/' + name + '.json', import.meta.url)));
test('Final navigation groups retain all questions and follow surviving sections', () => {
  const sets = data('testsIndex').final.map(c => ({...c, items: c.questions}));
  assert.deepEqual(finalGroups(sets).map(g => [g.label,g.count]), [
    ['Mock Test',15], ['Test',10], ['Quiz',55], ['Gen',50], ['Exercise',82],
  ]);
  assert.deepEqual(sets.map(finalSetLabel), [
    'Mock Test 1', 'Test 1', 'Quiz 5 — Basic SELECT', 'Quiz 9 — CTE', 'Quiz 10 — JOIN',
    'Quiz 11 — Aggregate Functions', 'Quiz 12 — Window Functions',
    'Gen 1', 'Gen 2', 'Gen 3', 'Gen 4', 'Gen 5', 'Exercise 1 — Basic SELECT',
    'Exercise 2', 'Exercise 3', 'Exercise Lecture 10', 'Exercise Lecture 11 — JOIN', 'Exercise Lecture 12',
  ]);
  const filtered = finalGroups(sets.slice(-3));
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].firstId, sets.at(-3).id);
  assert.equal(filtered[0].count, 33);
});

test('33 bilingual prompts retain text, formulas and limited emphasis', () => {
  const questions = [10,11,12].flatMap(n => data('lecture'+n+'Exercises').questions);
  assert.equal(questions.length, 33);
  for (const q of questions) for (const lang of ['promptVn','promptEn']) {
    const parts = lectureParts(q.id,lang,q[lang]);
    assert.equal(parts.map(p => p.text).join(''),q[lang]);
    const bold = parts.filter(p => p.bold);
    assert.ok(bold.length >= 1 && bold.length <= 3,q.id);
    for (const p of bold) assert.doesNotMatch(p.text,/tăng dần|ascending/);
    assert.ok(parts.some(p => p.code),q.id);
    if (q.id === 'db-lec10-q01') assert.equal(parts.filter(p => p.code && p.text === 'BaseRate').length,3);
    if (q.id === 'db-lec12-q02') assert.ok(parts.some(p => p.code && p.bold && p.text === 'ProductID'));
  }
  assert.deepEqual(lectureParts('other','promptEn','ProductID'),[{text:'ProductID'}]);
});
