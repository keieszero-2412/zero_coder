import assert from 'node:assert/strict';
import test from 'node:test';
import { festiveDecorEnabled, isChristmasSeason, resolveTheme } from '../../src/utils/christmasSeason.js';

const IN_SEASON = new Date(2026, 11, 25, 10);
const AFTER = new Date(2027, 0, 2);

test('christmas window opens 23 Dec 2026 and closes after 1 Jan 2027, local time', () => {
  assert.equal(isChristmasSeason(new Date(2026, 11, 22, 23, 59, 59)), false);
  assert.equal(isChristmasSeason(new Date(2026, 11, 23)), true);
  assert.equal(isChristmasSeason(new Date(2027, 0, 1, 23, 59, 59)), true);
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
