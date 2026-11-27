import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHEATSHEETS, MIDTERM_CHEATSHEETS } from '../../src/data/cheatsheets.js';
import {
  DATABASE_FINAL_CHEATSHEETS,
  DATABASE_MIDTERM_CHEATSHEETS,
  flattenCheatsheetSource,
  getCheatsheetSource,
} from '../../src/data/databaseCheatsheets.js';

test('Phase 6: Database Cheatsheet registry stays empty (content BLOCKED) while Programming is unchanged', () => {
  assert.deepEqual(DATABASE_MIDTERM_CHEATSHEETS, {});
  assert.deepEqual(DATABASE_FINAL_CHEATSHEETS, {});
  assert.deepEqual(getCheatsheetSource('database', 'mid'), {});
  assert.deepEqual(getCheatsheetSource('database', 'final'), {});
  assert.equal(getCheatsheetSource('programming', 'mid'), MIDTERM_CHEATSHEETS);
  assert.equal(getCheatsheetSource('programming', 'final'), CHEATSHEETS);
});

test('Phase 6 (TC-15 generalization): custom fixture source resolves and flattens cleanly', () => {
  const fixture = {
    mid: {
      DbTopic1: {
        lectureId: 'DbTopic1',
        title: 'Fixture Topic 1',
        categories: [
          {
            id: 'cat-1',
            name: 'Fixture Category',
            items: [{ id: 'i-1', title: 'SELECT', syntax: 'SELECT ...', description: 'Fixture', code: 'SELECT 1;' }],
          },
        ],
      },
    },
  };
  const resolved = getCheatsheetSource('database', 'mid', fixture);
  const flat = flattenCheatsheetSource(resolved);
  assert.equal(flat.length, 1);
  assert.equal(flat[0].lectureId, 'DbTopic1');
  assert.equal(flat[0].categoryName, 'Fixture Category');
  assert.equal(flat[0].title, 'SELECT');
});

test('Phase 6: CheatsheetModal and Dashboard generalize course selection without hardcoded Topic1/Lecture5 lock-ins', () => {
  const modalSrc = readFileSync(new URL('../../src/components/CheatsheetModal.jsx', import.meta.url), 'utf8');
  const dashSrc = readFileSync(new URL('../../src/pages/Dashboard.jsx', import.meta.url), 'utf8');

  assert.match(modalSrc, /getCheatsheetSource\(course,\s*activeTerm,\s*cheatsheetSources\)/);
  assert.match(modalSrc, /flattenCheatsheetSource\(currentSource\)/);
  assert.doesNotMatch(modalSrc, /const defaultInitialId = isMidterm \? 'Topic1' : 'Lecture5';/);
  assert.match(dashSrc, /getCheatsheetSource\(courseId,\s*isMid \? 'mid' : 'final'\)/);
  assert.match(dashSrc, /course=\{currentCourse\}/);
});

