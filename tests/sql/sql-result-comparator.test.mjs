import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSqlResultSets } from '../../src/utils/sql/sqlResultComparator.js';

test('compareSqlResultSets handles float/DECIMAL tolerance, case-insensitive columns, and NULL normalization', () => {
  const expected = {
    columns: ['Name', 'ListPrice', 'TotalDue'],
    rows: [
      ['Road-150 Red, 62', 3578.27, null],
      ['HL Road Frame', '1431.5', 'None'],
    ],
  };
  const actual = {
    columns: ['name', 'LISTPRICE', 'totaldue'],
    rows: [
      ['Road-150 Red, 62', 3578.2700004, null],
      ['HL Road Frame', 1431.5, undefined],
    ],
  };
  const res = compareSqlResultSets(actual, expected, { orderSensitive: true });
  assert.equal(res.pass, true);
});

test('compareSqlResultSets preserves multiset duplicate counts when orderSensitive=false and enforces order when orderSensitive=true', () => {
  const expected = {
    columns: ['Color', 'Price'],
    rows: [
      ['Red', 100],
      ['Red', 100],
      ['Black', 200],
    ],
  };
  const reorderedSameBag = {
    columns: ['Color', 'Price'],
    rows: [
      ['Black', 200],
      ['Red', 100],
      ['Red', 100],
    ],
  };
  const wrongDuplicateCount = {
    columns: ['Color', 'Price'],
    rows: [
      ['Black', 200],
      ['Black', 200],
      ['Red', 100],
    ],
  };

  assert.equal(compareSqlResultSets(reorderedSameBag, expected, { orderSensitive: false }).pass, true);
  assert.equal(compareSqlResultSets(reorderedSameBag, expected, { orderSensitive: true }).pass, false);
  assert.equal(compareSqlResultSets(wrongDuplicateCount, expected, { orderSensitive: false }).pass, false);
});

test('compareSqlResultSets rejects missing column, wrong value, and extra row', () => {
  const expected = {
    columns: ['Name', 'Color'],
    rows: [['A', 'Red']],
  };
  assert.equal(compareSqlResultSets({ columns: ['Name'], rows: [['A']] }, expected).pass, false);
  assert.equal(compareSqlResultSets({ columns: ['Name', 'Color'], rows: [['A', 'Blue']] }, expected).pass, false);
  assert.equal(compareSqlResultSets({ columns: ['Name', 'Color'], rows: [['A', 'Red'], ['A', 'Red']] }, expected).pass, false);
});

test('every multi-output exercise rejects missing, swapped, extra and separately wrong results', async () => {
  const { compareSqlResultSequence } = await import('../../src/utils/sql/sqlResultComparator.js');
  const { default: exercises } = await import('../../src/data/database/finalExercises.json', { with: { type: 'json' } });
  const questions = exercises.sets.flatMap(s => s.questions).filter(q => q.expectedResultSets.length > 1);
  assert.equal(questions.length, 13);
  for (const {id, expectedResultSets: sets} of questions) {
    const check = actual => compareSqlResultSequence(actual, sets);
    assert.ok(check(sets).pass, id);
    assert.equal(check([...sets, sets[0]]).pass, false, id);
    for (const [i, set] of sets.entries()) {
      const missing = check(sets.filter((_, j) => j !== i));
      assert.equal(missing.pass, false, id);
      assert.ok(missing.reason.includes('Missing result ' + (i + 1) + ':'), id + ' ' + missing.reason);
      const wrong = check(sets.map((s,j) => j === i ? {...set, rows:set.rows.slice(1)} : s));
      assert.equal(wrong.pass, false, id);
      assert.ok(wrong.reason.includes('Result ' + (i + 1) + ':'), id);
      for (let j = i + 1; j < sets.length; j++) {
        const swapped = [...sets];
        [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
        assert.equal(check(swapped).pass, false, id);
      }
    }
  }
});

test('ordered checks stop reading at the first mismatch and still grade past the preview', () => {
  const expected = { columns: ['n'], rows: Array.from({ length: 4949 }, (_, i) => [i]) };
  const actual = structuredClone(expected);
  let lastRead = false;
  Object.defineProperty(actual.rows[4948], 0, { get() { lastRead = true; return -1; } });
  const check = () => compareSqlResultSets(actual, expected, { orderSensitive: true });
  actual.rows[0][0] = -1;
  assert.match(check().reason, /Row #1 differs/);
  assert.equal(lastRead, false);
  actual.rows[0][0] = '0.0000001';
  assert.match(check().reason, /Row #4949 differs/);
  assert.equal(lastRead, true);
});
