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
