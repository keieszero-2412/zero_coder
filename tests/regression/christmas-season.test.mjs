import assert from 'node:assert/strict';
import test from 'node:test';
import { christmasIntroDue, festiveDecorEnabled, isChristmasSeason, markChristmasIntroShown, resolveTheme } from '../../src/utils/christmasSeason.js';

const IN_SEASON = new Date(2026, 11, 25, 10);
const AFTER = new Date(2027, 0, 1);

test('christmas window opens 23 Dec 2026 and closes after 31 Dec 2026, local time', () => {
  assert.equal(isChristmasSeason(new Date(2026, 11, 22, 23, 59, 59)), false);
  assert.equal(isChristmasSeason(new Date(2026, 11, 23)), true);
  assert.equal(isChristmasSeason(new Date(2026, 11, 31, 23, 59, 59)), true);
  assert.equal(isChristmasSeason(AFTER), false);
  assert.equal(isChristmasSeason(new Date(2027, 11, 25)), false);
});

test('each saved theme maps to the matching light or dark christmas variant', () => {
  for (const theme of ['daylight', 'blush', 'amber']) {
    assert.equal(resolveTheme({ theme }, IN_SEASON), 'christmas-light');
  }
  for (const theme of ['midnight', 'oceanic', 'carbon']) {
    assert.equal(resolveTheme({ theme }, IN_SEASON), 'christmas-dark');
  }
});

test('an explicit choice wins during the season', () => {
  assert.equal(resolveTheme({ theme: 'amber', christmas: 'dark' }, IN_SEASON), 'christmas-dark');
  assert.equal(resolveTheme({ theme: 'carbon', christmas: 'light' }, IN_SEASON), 'christmas-light');
  assert.equal(resolveTheme({ theme: 'blush', christmas: 'off' }, IN_SEASON), 'blush');
});

test('the saved theme comes back after the season without being rewritten', () => {
  const settings = Object.freeze({ theme: 'amber', christmas: 'dark' });
  assert.equal(resolveTheme(settings, AFTER), 'amber');
  assert.equal(festiveDecorEnabled(settings, AFTER), false);
});

test('decorations are on by default and can be turned off', () => {
  assert.equal(festiveDecorEnabled({}, IN_SEASON), true);
  assert.equal(festiveDecorEnabled({ festiveDecor: false }, IN_SEASON), false);
});

test('the welcome visit happens once per account and only in season', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  try {
    assert.equal(christmasIntroDue('u1', AFTER), false);
    assert.equal(christmasIntroDue(undefined, IN_SEASON), false);
    assert.equal(christmasIntroDue('u1', IN_SEASON), true);
    markChristmasIntroShown('u1');
    assert.equal(christmasIntroDue('u1', IN_SEASON), false);
    assert.equal(christmasIntroDue('u2', IN_SEASON), true);
    assert.equal(store.size, 1);
  } finally {
    delete globalThis.localStorage;
  }
});

test('blocked storage never repeats the welcome within one visit', () => {
  assert.equal(christmasIntroDue('u3', IN_SEASON), true);
  markChristmasIntroShown('u3');
  assert.equal(christmasIntroDue('u3', IN_SEASON), false);
});
