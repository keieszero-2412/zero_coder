import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COURSES,
  TOOLS_BY_TERM,
  getDestinationMeta,
  getDestinationUrl,
  getDestinationSearchEntries,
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
    ['lectures', 'cheatsheet', 'tests', 'interactive']
  );
  assert.deepEqual(
    getToolsForTerm('final', 'database').map((t) => t.id),
    ['lectures', 'cheatsheet', 'tests', 'interactive']
  );

  assert.equal(resolveValidTool('mid', 'lectures', 'database'), 'lectures');
  assert.equal(resolveValidTool('final', 'lectures', 'database'), 'lectures');
  assert.equal(resolveValidTool('mid', 'interactive', 'database'), 'interactive');
  assert.equal(resolveValidTool('final', 'interactive', 'database'), 'interactive');
  assert.equal(resolveValidTool('mid', 'learn', 'database'), 'interactive');
  assert.equal(resolveValidTool('mid', 'lectures', 'programming'), 'cheatsheet');
  assert.equal(resolveValidTool('mid', 'interactive', 'programming'), 'tests');
  assert.equal(resolveValidTool('mid', 'lectures'), 'cheatsheet');
});

test('TC-13: Database lectures and Database Learn destination metadata and URLs are Term-independent', () => {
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

  const learnMidMeta = getDestinationMeta('database', 'mid', 'interactive');
  assert.equal(learnMidMeta.course, 'database');
  assert.equal(learnMidMeta.term, null);
  assert.equal(learnMidMeta.tool, 'interactive');
  assert.equal(learnMidMeta.pathLabel, 'Database / Learn');
  assert.equal(learnMidMeta.isEmptyScaffold, false);

  const learnFinalMeta = getDestinationMeta('database', 'final', 'interactive');
  assert.equal(learnFinalMeta.course, 'database');
  assert.equal(learnFinalMeta.term, null);
  assert.equal(learnFinalMeta.tool, 'interactive');
  assert.equal(learnFinalMeta.pathLabel, 'Database / Learn');
  assert.equal(learnFinalMeta.isEmptyScaffold, false);

  assert.equal(getDestinationUrl('database', 'mid', 'interactive'), '/?course=database&tool=interactive');
  assert.equal(getDestinationUrl('database', 'final', 'interactive'), '/?course=database&tool=interactive');

  const csMidMeta = getDestinationMeta('database', 'mid', 'cheatsheet');
  assert.equal(csMidMeta.course, 'database');
  assert.equal(csMidMeta.term, null);
  assert.equal(csMidMeta.tool, 'cheatsheet');
  assert.equal(csMidMeta.pathLabel, 'Database / Cheatsheet');
  assert.equal(csMidMeta.isEmptyScaffold, false);

  const csFinalMeta = getDestinationMeta('database', 'final', 'cheatsheet');
  assert.equal(csFinalMeta.term, null);
  assert.equal(csFinalMeta.pathLabel, 'Database / Cheatsheet');
  assert.equal(csFinalMeta.isEmptyScaffold, false);

  assert.equal(getDestinationUrl('database', 'mid', 'cheatsheet'), '/?course=database&tool=cheatsheet');
  assert.equal(getDestinationUrl('database', 'final', 'cheatsheet'), '/?course=database&tool=cheatsheet');

  const finalTestsMeta = getDestinationMeta('database', 'final', 'tests');
  assert.equal(finalTestsMeta.term, 'final');
  assert.equal(finalTestsMeta.isEmptyScaffold, false);
  assert.equal(getDestinationUrl('database', 'final', 'tests'), '/?course=database&term=final&tool=tests');

  // Mid-term Database Tests is now active with Quizzes 1, 2, 3, and 7
  const midTestsMeta = getDestinationMeta('database', 'mid', 'tests');
  assert.equal(midTestsMeta.term, 'mid');
  assert.equal(midTestsMeta.isEmptyScaffold, false);
  assert.equal(getDestinationUrl('database', 'mid', 'tests'), '/?course=database&term=mid&tool=tests');
});

test('getDestinationSearchEntries deduplicates Database Cheatsheet into single dest:database:cheatsheet while preserving Programming dual mid/final cheatsheets', () => {
  const index = getDestinationSearchEntries();
  const dbCsEntries = index.filter((item) => item.course === 'database' && item.tool === 'cheatsheet' && item.isDestination);
  assert.equal(dbCsEntries.length, 1);
  assert.equal(dbCsEntries[0].id, 'dest:database:cheatsheet');
  assert.equal(dbCsEntries[0].path, '/?course=database&tool=cheatsheet');

  const progCsEntries = index.filter((item) => item.course === 'programming' && item.tool === 'cheatsheet' && item.isDestination);
  assert.deepEqual(progCsEntries.map((e) => e.id).sort(), ['dest:programming:final:cheatsheet', 'dest:programming:mid:cheatsheet']);
});

test('Dashboard, DatabaseLecturesView, and SqlPlaygroundView wire shared Database routes without Term filtering', () => {
  const dashSrc = readFileSync(new URL('../../src/pages/Dashboard.jsx', import.meta.url), 'utf8');
  const viewSrc = readFileSync(new URL('../../src/components/database/DatabaseLecturesView.jsx', import.meta.url), 'utf8');

  assert.match(dashSrc, /currentTool === 'lectures' \?\s*\(\s*<DatabaseLecturesView \/>/);
  assert.match(dashSrc, /currentTool === 'interactive' \?[\s\S]*?<SqlPlaygroundViewLazy \/>/);
  assert.match(dashSrc, /\{currentTool === 'cheatsheet' && renderCheatsheetWorkspace\(\)\}/);
  assert.match(dashSrc, /\{currentTool === 'tests' && renderTestsWorkspace\(\)\}/);
  assert.match(dashSrc, /\{currentTool === 'interactive' && renderInteractiveLearningWorkspace\(\)\}/);
  assert.match(viewSrc, /term = null/);
  assert.match(viewSrc, /listPublishedDatabaseLectures/);
});

test('P2 Final: Database course is ACTIVE like Programming and AboutModal reflects full availability', () => {
  const prog = COURSES.find((c) => c.id === 'programming');
  const db = COURSES.find((c) => c.id === 'database');
  assert.equal(prog?.badge, 'ACTIVE');
  assert.equal(db?.badge, 'ACTIVE');

  const aboutSrc = readFileSync(new URL('../../src/components/AboutModal.jsx', import.meta.url), 'utf8');
  assert.equal(aboutSrc.includes('In Development'), false, 'AboutModal must not show Database as In Development');
  assert.ok(aboutSrc.includes('about-course-database-badge'), 'AboutModal must render Database badge');
  assert.ok(aboutSrc.includes('T-SQL/SQLite WASM'), 'AboutModal must describe Database SQLite WASM & Practice tools');
});
