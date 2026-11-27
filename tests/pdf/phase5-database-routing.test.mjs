import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TOOLS_BY_TERM,
  getDestinationMeta,
  getDestinationUrl,
  getToolsForTerm,
  resolveValidTool,
} from '../../src/utils/termRouting.js';

test('TC-13 / TC-14: getToolsForTerm and resolveValidTool activate lectures for database while preserving programming', () => {
  assert.deepEqual(
    getToolsForTerm('mid', 'programming').map((t) => t.id),
    ['cheatsheet', 'tests']
  );
  assert.deepEqual(
    getToolsForTerm('final', 'programming').map((t) => t.id),
    ['cheatsheet', 'tests', 'interactive']
  );
  assert.deepEqual(TOOLS_BY_TERM.mid.map((t) => t.id), ['cheatsheet', 'tests']);

  assert.deepEqual(
    getToolsForTerm('mid', 'database').map((t) => t.id),
    ['lectures', 'cheatsheet', 'tests']
  );
  assert.deepEqual(
    getToolsForTerm('final', 'database').map((t) => t.id),
    ['lectures', 'cheatsheet', 'tests', 'interactive']
  );

  assert.equal(resolveValidTool('mid', 'lectures', 'database'), 'lectures');
  assert.equal(resolveValidTool('final', 'lectures', 'database'), 'lectures');
  assert.equal(resolveValidTool('mid', 'lectures', 'programming'), 'cheatsheet');
  assert.equal(resolveValidTool('mid', 'lectures'), 'cheatsheet');
});

test('TC-13: Database lectures destination metadata and URLs are Term-independent', () => {
  const midMeta = getDestinationMeta('database', 'mid', 'lectures');
  assert.equal(midMeta.course, 'database');
  assert.equal(midMeta.term, null);
  assert.equal(midMeta.tool, 'lectures');
  assert.equal(midMeta.pathLabel, 'Database / Lectures');
  assert.equal(midMeta.isEmptyScaffold, false);

  const finalMeta = getDestinationMeta('database', 'final', 'lectures');
  assert.equal(finalMeta.course, 'database');
  assert.equal(finalMeta.term, null);
  assert.equal(finalMeta.tool, 'lectures');
  assert.equal(finalMeta.pathLabel, 'Database / Lectures');
  assert.equal(finalMeta.isEmptyScaffold, false);

  assert.equal(getDestinationUrl('database', 'mid', 'lectures'), '/?course=database&tool=lectures');
  assert.equal(getDestinationUrl('database', 'final', 'lectures'), '/?course=database&tool=lectures');
});

test('Dashboard and DatabaseLecturesView wire shared database_lectures without Term filtering', () => {
  const dashSrc = readFileSync(new URL('../../src/pages/Dashboard.jsx', import.meta.url), 'utf8');
  const viewSrc = readFileSync(new URL('../../src/components/database/DatabaseLecturesView.jsx', import.meta.url), 'utf8');

  assert.match(dashSrc, /currentTool === 'lectures' \?\s*\(\s*<DatabaseLecturesView \/>/);
  assert.match(dashSrc, /\{currentTool === 'cheatsheet' && renderCheatsheetWorkspace\(\)\}/);
  assert.match(dashSrc, /\{currentTool === 'tests' && renderTestsWorkspace\(\)\}/);
  assert.match(dashSrc, /\{currentTool === 'interactive' && renderInteractiveLearningWorkspace\(\)\}/);
  assert.match(viewSrc, /term = null/);
  assert.match(viewSrc, /listPublishedDatabaseLectures/);
});
