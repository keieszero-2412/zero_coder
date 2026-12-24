import assert from 'node:assert/strict';
import { finalGroupId } from '../../src/utils/sql/databaseTestLabels.js';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { getDestinationUrl } from '../../src/utils/termRouting.js';
import { EXERCISE_2_ANSWERS } from '../../src/data/database/exercise2Answers.js';
import { TEST_2_ANSWERS } from '../../src/data/database/test2Answers.js';
import { LECTURE_12_EXERCISE_ANSWERS } from '../../src/data/database/lecture12ExerciseAnswers.js';
import { LECTURE_11_EXERCISE_ANSWERS } from '../../src/data/database/lecture11ExerciseAnswers.js';
import { LECTURE_10_EXERCISE_ANSWERS } from '../../src/data/database/lecture10ExerciseAnswers.js';
import { EXERCISE_3_ANSWERS } from '../../src/data/database/exercise3Answers.js';
import { computeLineDiff } from '../../src/utils/aiCodeStaging.js';
import { SQL_MOCK_TEST_DB_NAME, SQL_MOCK_TEST_STORE } from '../../src/utils/sql/sqlMockTestStore.js';
import { SQL_WORKSPACE_DB_NAME, SQL_WORKSPACE_STORE } from '../../src/utils/sql/sqlWorkspaceDb.js';
import { resolveLocalWranglerCli, seedLocalSqlR2 } from '../../tools/sql/upload-local-r2.mjs';

const mockTest1RefFixture = JSON.parse(
  readFileSync(new URL('./fixtures/mock-test-1-reference-sql.json', import.meta.url), 'utf8')
);
const test1RefFixture = JSON.parse(
  readFileSync(new URL('./fixtures/test-1-reference-sql.json', import.meta.url), 'utf8')
);
const quiz5RefFixture = JSON.parse(
  readFileSync(new URL('./fixtures/quiz-5-reference-sql.json', import.meta.url), 'utf8')
);
const quiz9to11RefFixture = JSON.parse(
  readFileSync(new URL('./fixtures/quiz-9-11-reference-sql.json', import.meta.url), 'utf8')
);
const quiz12RefFixture = JSON.parse(
  readFileSync(new URL('./fixtures/quiz-12-reference-sql.json', import.meta.url), 'utf8')
);
const gen9to12RefFixture = JSON.parse(
  readFileSync(new URL('./fixtures/gen-quiz-9-12-reference-sql.json', import.meta.url), 'utf8')
);
const gen2RefFixture = JSON.parse(
  readFileSync(new URL('./fixtures/gen-quiz-9-12-2-reference-sql.json', import.meta.url), 'utf8')
);
const finalExercisesRefFixture = JSON.parse(
  readFileSync(new URL('./fixtures/final-exercises-reference-sql.json', import.meta.url), 'utf8')
);
const databaseCheatsheetData = JSON.parse(
  readFileSync(new URL('../../src/data/database/databaseCheatsheet.json', import.meta.url), 'utf8')
);
const QUIZ_3_SAMPLE_ANSWERS = {
  'db-quiz3-q19': 'Mỗi sinh viên đăng ký tối thiểu 0 và tối đa nhiều môn học.',
  'db-quiz3-q20': 'Mỗi môn học có tối thiểu 1 và tối đa nhiều sinh viên đăng ký.',
};
const MOCK_TEST_1_Q15_EXPECTED_SQL =
  "SELECT Name, Color, ListPrice,\n" +
  "       ListPrice - LAG(ListPrice) OVER (PARTITION BY Color ORDER BY ListPrice DESC) AS PriceDrop\n" +
  "FROM SalesLT.Product\n" +
  "WHERE Color IN ('Red', 'Black')\n" +
  "ORDER BY Color, ListPrice DESC\n" +
  "LIMIT 10;";
const SELECT_ALL_KEY = process.platform === 'darwin' ? 'Meta+a' : 'Control+a';

const PROJECT_ID = 'demo-zerocoder-r2';
const ISO_AUTH_PORT = 19099;
const ISO_FS_PORT = 18080;
const ISO_HUB_PORT = 14400;
const ISO_LOG_PORT = 14500;
const ISO_WORKER_PORT = 18787;
const ISO_WRANGLER_INSPECTOR_PORT = 19229;
const ISO_VITE_PORT = 4177;

const AUTH_URL = `http://127.0.0.1:${ISO_AUTH_PORT}`;
const FS_URL = `http://127.0.0.1:${ISO_FS_PORT}`;
const WORKER_URL = `http://127.0.0.1:${ISO_WORKER_PORT}`;
const BASE_URL = `http://127.0.0.1:${ISO_VITE_PORT}`;
const PASSWORD = 'SqlE2eIsolatedUser123!';

const USER_GRAY = { uid: 'sql-gray-e2e-0001', email: 'gray.sql.e2e@example.com', code: 'Gray' };
const USER_BLUE_2 = { uid: 'sql-blue2-e2e-0002', email: 'blue2.sql.e2e@example.com', code: 'Blue' };

const JDK_BIN = 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.9-hotspot\\bin';
const CHROME_PATH = process.env.CHROME_PATH || (
  process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
);
const STATIC_C_HOSTS = new Set(['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const runtimeDir = join(process.cwd(), 'tools', 'firebase', '.runtime');
const runtimeJavaBin = existsSync(runtimeDir)
  ? readdirSync(runtimeDir).map((name) => join(runtimeDir, name, 'bin')).find((p) => existsSync(join(p, 'java.exe')))
  : null;
const javaBin = runtimeJavaBin || (existsSync(JDK_BIN) ? JDK_BIN : null);
if (process.platform === 'win32' && javaBin && !String(process.env.PATH || '').includes(javaBin)) {
  process.env.PATH = `${javaBin};${process.env.PATH || ''}`;
}

function resolveFirebaseCli() {
  return [
    process.env.FIREBASE_CLI_PATH,
    join(process.env.APPDATA || '', 'npm', 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js'),
  ].filter(Boolean).find((p) => existsSync(p)) || null;
}

function killProc(proc) {
  if (!proc?.pid) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
}

async function isReachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return res.status > 0;
  } catch {
    return false;
  }
}

async function waitForCheck(label, fn, timeoutMs = 45000, getLogs = () => '') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 350));
  }
  const extra = getLogs();
  throw new Error(`Timed out waiting for ${label}${extra ? `\nLogs:\n${extra}` : ''}`);
}

async function seedEmulatorData() {
  for (const u of [USER_GRAY, USER_BLUE_2]) {
    const res = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        localId: u.uid,
        email: u.email,
        password: PASSWORD,
        emailVerified: true,
      }),
    });
    assert.equal(res.ok, true, `Seed Auth ${u.email} failed: ${await res.text()}`);
  }

  const patchDoc = async (path, fields) => {
    const res = await fetch(`${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    assert.equal(res.ok, true, `Seed FS ${path} failed: ${await res.text()}`);
  };

  await patchDoc('settings/auth', {
    schemaVersion: { integerValue: '2' },
    bypassGrayCode: { booleanValue: false },
  });

  for (const u of [USER_GRAY, USER_BLUE_2]) {
    await patchDoc(`users/${u.uid}`, {
      uid: { stringValue: u.uid },
      email: { stringValue: u.email },
      username: { stringValue: u.email.split('@')[0] },
    });
    await patchDoc(`user_access/${u.uid}`, {
      uid: { stringValue: u.uid },
      email: { stringValue: u.email },
      code: { stringValue: u.code },
    });
    await patchDoc(`authorized_emails/${u.email}`, {
      email: { stringValue: u.email },
      code: { stringValue: u.code },
      addedBy: { stringValue: u.uid },
    });
  }

  await patchDoc('database_lectures/db-sql-smoke-lec', {
    lectureId: { stringValue: 'db-sql-smoke-lec' },
    title: { stringValue: 'SQL Smoke Lecture Intact' },
    description: { stringValue: 'Verifies Lectures workspace stays intact alongside Learn' },
    term: { stringValue: 'mid-term' },
    chapter: { stringValue: 'Chapter 1' },
    order: { integerValue: '1' },
    status: { stringValue: 'published' },
    r2Key: { stringValue: 'pdfs/v1/database-lectures/db-sql-smoke-lec/v1.pdf' },
    version: { integerValue: '1' },
    sha256: { stringValue: 'b'.repeat(64) },
    byteSize: { integerValue: '100' },
    mimeType: { stringValue: 'application/pdf' },
    reconcileRequired: { booleanValue: false },
    orphanR2Keys: { arrayValue: {} },
    updatedBy: { stringValue: USER_GRAY.uid },
    createdAt: { integerValue: String(Date.now()) },
    updatedAt: { integerValue: String(Date.now()) },
  });
}

// Measure without Playwright scrolling the target into view after Back.
async function backGeometry(page, qid) {
  return page.evaluate(async id => {
    const root = document.querySelector('.zc-layout-scroll');
    const row = document.querySelector(`[data-testid="db-test-item-${id}"]`);
    const section = row?.closest('.category-section');
    const heading = section?.querySelector('.category-header-sticky');
    const nav = document.querySelector('[data-testid="db-tests-category-nav"]');
    const header = document.querySelector('.global-header, .zc-command-header, header.header');
    await document.fonts.ready;
    await Promise.all([...root.querySelectorAll('img')].filter(img => img.currentSrc && img.loading !== 'lazy')
      .map(img => img.decode().catch(() => {})));
    let last, stable = 0;
    for (let frame = 0; frame < 120; frame++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const bounds = root.getBoundingClientRect();
      const bar = nav?.getBoundingClientRect();
      const title = heading?.getBoundingClientRect();
      const rect = row?.getBoundingClientRect();
      const barBottom = Math.max(bounds.top, header?.getBoundingClientRect().bottom ?? 0, bar?.bottom ?? 0);
      const pinned = title && title.top <= bounds.top + parseFloat(getComputedStyle(heading).top) + 0.5;
      const H = pinned ? Math.max(barBottom, title.bottom) : barBottom;
      const sample = {
        id, category: section?.dataset.categoryId,
        active: nav?.querySelector('[aria-current="true"]')?.dataset.category,
        scrollTop: root.scrollTop, scrollHeight: root.scrollHeight, clientHeight: root.clientHeight,
        T: rect?.top ?? null, H, gap: rect ? rect.top - H : null, bottom: bounds.bottom,
        titleTop: title?.top, titleBottom: title?.bottom, barBottom,
        url: location.href, history: history.length,
      };
      const key = JSON.stringify(sample);
      stable = last === key ? stable + 1 : 0;
      if (stable >= 3) return sample;
      last = key;
    }
    throw new Error('Unstable Back layout ' + last);
  }, qid);
}

async function checkBack(page, themes, directory, readState) {
  mkdirSync(directory, { recursive: true });
  console.log('[Back] evidence', directory);
  const row = id => page.getByTestId('db-test-item-' + id);
  const back = page.getByTestId('db-test-back-btn');
  const ready = () => page.locator('[data-testid="db-test-run-btn"]:enabled').waitFor({ timeout: 30000 });
  const q3 = 'db-quiz11-q03';
  async function visit(name, start, target = start, action, immediate = false) {
    const capture = async (stage, id) => {
      const sample = await backGeometry(page, id);
      console.log('[Back]', name, stage, JSON.stringify(sample));
      await page.screenshot({ path: join(directory, name + '-' + stage + '.png') });
      return sample;
    };
    await row(start).scrollIntoViewIfNeeded();
    const before = await capture('before', start);
    await row(start).click();
    await back.waitFor();
    if (!immediate) await ready();
    if (action) await action();
    const current = (await readState()).qid;
    assert.ok(current, name + ' missing workspace ID');
    if (!immediate) {
      const during = await capture('during', current);
      assert.equal(during.T, null, name + ' expected list unmount');
      assert.equal(during.url, before.url);
      assert.equal(during.history, before.history);
    }
    await back.click();
    await page.getByTestId('db-tests-search-input').waitFor();
    const after = await capture('after', target ?? current);
    assert.equal(after.url, before.url);
    assert.equal(after.history, before.history);
    if (target === null) {
      assert.ok(after.scrollTop <= 2 && after.T === null, name);
    } else {
      assert.ok(after.T !== null && after.T < after.bottom, name + ' outside viewport');
      const atEnd = after.scrollHeight - after.clientHeight - after.scrollTop <= 1;
      assert.ok(after.gap >= 4 && (after.gap <= 12 || atEnd), name + ' gap=' + after.gap);
      assert.equal(after.active, finalGroupId(after.category), name);
    }
    return after;
  }
  const q4 = 'db-quiz11-q04';
  const search = page.getByTestId('db-tests-search-input');
  const status = label => page.locator('.zc-tests-status-pills').getByRole('button', { name: label, exact: true });
  const navigate = async direction => {
    await page.getByTestId('db-test-' + direction + '-btn').click();
    await ready();
  };
  const flag = () => page.getByTestId('db-test-flag-btn').click();
  await visit('01-quiz11', q3);
  await visit('02-next', q3, 'db-quiz11-q07', async () => {
    for (let i = 0; i < 4; i++) await navigate('next');
  });
  await visit('03-prev', 'db-quiz12-q10-r2', 'db-quiz12-q09-r2', () => navigate('prev'));
  await visit('04-gen5', 'db-gen912-5-q10-r2');
  await visit('05-exercise2', 'db-ex2-q13');
  await visit('06-lecture12', 'db-lec12-q12');
  await visit('07-immediate', q3, q3, null, true);

  await status('Unsolved').click();
  await visit('08-unsolved', q3, q4, async () => {
    assert.equal((await readState()).qid, q3, 'Unsolved must reopen Quiz 11 Q3');
    const workspace = page.getByTestId('db-mock-test-workspace');
    await workspace.locator('.cm-content .cm-placeholder').waitFor({ state: 'visible', timeout: 5000 });
    await setEditorSql(page, quiz9to11RefFixture.referenceSqlByQuestionId[q3], workspace);
    await page.getByTestId('db-test-check-btn').click();
    await page.getByTestId('db-test-solved-badge').waitFor();
  });
  assert.equal(await row(q3).count(), 0);
  assert.equal(await status('Unsolved').evaluate(el => el.classList.contains('active')), true);
  await status('All').click();
  await visit('flag-q3', q3, q3, flag);
  await visit('flag-q4', q4, q4, flag);
  await status('Flagged').click();
  await visit('09-previous-visible', q4, q3, flag);
  assert.equal(await row(q4).count(), 0);
  await status('All').click();
  const query = 'Quiz 11 · Question 3';
  await search.fill(query);
  await visit('10-search', q3, q3, () => navigate('next'));
  assert.equal(await search.inputValue(), query);
  assert.equal(await row(q4).count(), 0);
  await search.fill('');
  await visit('11-resize', q3, q3, () => page.setViewportSize({ width: 375, height: 812 }));

  // Interrupt before the first correction frame, then mimic the default scroll.
  for (const input of ['wheel', 'touchmove', 'keydown', 'pointerdown']) {
    await row(q3).click();
    await ready();
    await page.screenshot({ path: join(directory, '12-' + input + '-before.png') });
    await page.evaluate(type => {
      const root = document.querySelector('.zc-layout-scroll');
      const observer = new MutationObserver(() => {
        if (!root.querySelector('[data-testid="db-tests-category-nav"]')) return;
        observer.disconnect();
        const init = { bubbles: true, key: 'PageDown', clientX: root.getBoundingClientRect().right - 1 };
        const Input = { wheel: WheelEvent, touchmove: Event, keydown: KeyboardEvent, pointerdown: PointerEvent }[type];
        root.dispatchEvent(new Input(type, init));
        root.scrollTo({ top: 173, behavior: 'instant' });
      });
      observer.observe(root, { childList: true, subtree: true });
    }, input);
    await back.click();
    await search.waitFor();
    const interrupted = await backGeometry(page, q3);
    console.log('[Back] 12', input, interrupted);
    await page.screenshot({ path: join(directory, '12-' + input + '-after.png') });
    assert.ok(Math.abs(interrupted.scrollTop - 173) <= 1, input + ' must cancel restoration');
  }
  await visit('13-reopen-a', q3);
  await visit('13-reopen-b', 'db-quiz11-q07');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await visit('14-reduced-mobile', q3);
  await visit('15-first-mobile', 'db-mock1-q01');
  await page.setViewportSize({ width: 1280, height: 800 });
  await visit('14-reduced-desktop', q3);
  await visit('15-first-desktop', 'db-mock1-q01');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await visit('16-render', q3);
  await page.evaluate(() => document.querySelector('.zc-layout-scroll').scrollTo({ top: 0, behavior: 'instant' }));
  await status('Unsolved').click();
  await status('All').click();
  assert.ok((await backGeometry(page, q3)).scrollTop <= 2, 'Re-render repeated Back');
  await status('Flagged').click();
  await visit('17-no-category', q3, null, flag);
  assert.equal(await status('Flagged').evaluate(el => el.classList.contains('active')), true);
  await status('All').click();

  // Both localized prompts are rendered together. Inspect each actual prompt.
  const matrix = [[1280, 800], [375, 812], [360, 800]].flatMap(([width, height]) =>
    ['en', 'vn'].map(lang => ({ width, height, theme: 'midnight', lang })));
  for (const theme of themes.filter(t => t !== 'midnight')) {
    matrix.push({ width: 1280, height: 800, theme, lang: 'vn' });
  }
  assert.equal(matrix.length, 11);
  for (const { width, height, theme, lang } of matrix) {
    await page.setViewportSize({ width, height });
    await page.evaluate(t => { document.body.className = 'theme-' + t; }, theme);
    await visit(`matrix-${theme}-${width}-${lang}`, q3, q3, async () => {
      const prompt = page.getByTestId('db-test-prompt-' + lang);
      await prompt.scrollIntoViewIfNeeded();
      assert.ok((await prompt.innerText()).length > 10);
      assert.equal(await page.evaluate(() => document.body.className), 'theme-' + theme);
    });
  }
  await page.evaluate(() => { document.body.className = 'theme-midnight'; });
}

// CodeMirror renders its empty-document hint inside .cm-content. Only read SQL
// lines, preserving line breaks and SQL comments (including literal hint text).
function editorMatches({ editor, expected }) {
  if (!editor.isConnected || document.activeElement !== editor) return false;
  const lines = [...editor.querySelectorAll('.cm-line')];
  if (!lines.length) return false;
  const text = lines.map(line => {
    const copy = line.cloneNode(true);
    copy.querySelectorAll('.cm-placeholder').forEach(hint => hint.remove());
    return copy.textContent;
  }).join('\n');
  return text === expected;
}

async function setEditorSql(page, sql, scope = page) {
  const cm = scope.locator('.zc-sql-codemirror-wrap .cm-content[contenteditable="true"]:visible');
  await cm.waitFor({ state: 'visible', timeout: 10000 });
  await cm.click();
  const editor = await cm.elementHandle();
  try {
    await page.keyboard.press(SELECT_ALL_KEY);
    await page.keyboard.press('Backspace');
    await page.waitForFunction(editorMatches, { editor, expected: '' }, { timeout: 5000 });
    await page.keyboard.insertText(sql);
    await page.waitForFunction(editorMatches, { editor, expected: sql.replace(/\r\n?/g, '\n') }, { timeout: 5000 });
  } finally {
    await editor.dispose();
  }
}

async function captureMidnight(page, dir, targets) {
  const viewport = page.viewportSize();
  const oldTheme = await page.evaluate(() => {
    const previous = document.body.className;
    document.body.className = 'theme-midnight';
    return previous;
  });
  try {
    for (const [width, height] of [[1280, 800], [375, 812]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      for (const [name, target] of targets) {
        await target.scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(dir, name + '-' + width + '.png'), animations: 'disabled' });
      }
    }
  } finally {
    await page.setViewportSize(viewport);
    await page.evaluate(theme => { document.body.className = theme; }, oldTheme);
  }
}

async function runSql(page, sql) {
  await setEditorSql(page, sql);
  await page.click('[data-testid="sql-run-btn"]');
}

async function main() {
  for (const port of [ISO_AUTH_PORT, ISO_FS_PORT, ISO_HUB_PORT, ISO_LOG_PORT, ISO_WORKER_PORT, ISO_VITE_PORT]) {
    if (await isReachable(`http://127.0.0.1:${port}/`)) {
      throw new Error(`Isolated port ${port} is busy; aborting.`);
    }
  }

  const tmpDir = join(os.tmpdir(), `zc-sql-e2e-${process.pid}-${Date.now()}`);
  const r2PersistDir = join(tmpDir, 'wrangler-r2-persist');
  mkdirSync(r2PersistDir, { recursive: true });

  const emuConfigPath = join(tmpDir, 'emulators.json');
  writeFileSync(emuConfigPath, JSON.stringify({
    firestore: { rules: join(process.cwd(), 'firestore.rules') },
    emulators: {
      auth: { host: '127.0.0.1', port: ISO_AUTH_PORT },
      firestore: { host: '127.0.0.1', port: ISO_FS_PORT },
      hub: { host: '127.0.0.1', port: ISO_HUB_PORT },
      logging: { host: '127.0.0.1', port: ISO_LOG_PORT },
      ui: { enabled: false },
      singleProjectMode: true,
    },
  }));

  // Pre-seed real local Wrangler R2 storage using existing tool (refuses CLOUDFLARE_API_TOKEN/ACCOUNT_ID)
  console.log('[E2E] Seeding local Wrangler R2...');
  const seedInfo = seedLocalSqlR2({
    rootDir: process.cwd(),
    sourceDir: '.local/sql-dbs',
    persistTo: r2PersistDir,
  });
  assert.ok(seedInfo.uploaded.length >= 4, 'Expected manifest + 3 sqlite databases seeded into local R2');
  console.log(`[E2E] R2 seeded (${seedInfo.uploaded.length} objects). Starting Emulators...`);

  let emuProc = null;
  let wranglerProc = null;
  let viteProc = null;
  let browser = null;
  let page;
  const sqlMinutes = new Map();
  const recentRequests = [];
  let rollingPeak = 0;
  function countSqlRequest() {
    const now = Date.now();
    while (recentRequests.length && recentRequests[0] <= now - 60000) recentRequests.shift();
    recentRequests.push(now);
    rollingPeak = Math.max(rollingPeak, recentRequests.length);
    const minute = Math.floor(now / 60000);
    sqlMinutes.set(minute, (sqlMinutes.get(minute) ?? 0) + 1);
  }
  const sqlPeak = () => Math.max(0, ...sqlMinutes.values());
  const readSqlState = () => page.evaluate(() => {
    const root = document.querySelector('[data-testid="db-mock-test-workspace"]');
    if (!root) return { workspaceUnavailable: true };
    return {
      ...JSON.parse(root.dataset.sqlState || '{}'),
      runDisabled: root.querySelector('[data-testid="db-test-run-btn"]')?.disabled ?? null,
    };
  }).catch(() => ({ workspaceUnavailable: true }));

  try {
    const firebaseCli = resolveFirebaseCli();
    const emuArgs = ['emulators:start', '--config', emuConfigPath, '--project', PROJECT_ID, '--only', 'auth,firestore'];
    let emuLogs = '';
    emuProc = firebaseCli
      ? spawn(process.execPath, [firebaseCli, ...emuArgs], {
        cwd: tmpDir,
        stdio: 'pipe',
        env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' },
      })
      : spawn('npx', ['--yes', 'firebase', ...emuArgs], {
        shell: true,
        stdio: 'pipe',
        env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' },
      });
    emuProc.stdout.on('data', (d) => { emuLogs += d.toString(); });
    emuProc.stderr.on('data', (d) => { emuLogs += d.toString(); });

    await waitForCheck(
      'Isolated Auth & Firestore Emulators',
      async () => (await isReachable(`${AUTH_URL}/`)) && (await isReachable(`${FS_URL}/`)),
      120000,
      () => emuLogs
    );

    await seedEmulatorData();
    console.log('[E2E] Emulators ready & seeded. Starting isolated Wrangler...');

    const wranglerCli = resolveLocalWranglerCli(process.cwd());
    let wranglerLogs = '';
    wranglerProc = spawn(
      process.execPath,
      [
        wranglerCli,
        'dev',
        '-c',
        'workers/images/wrangler.local.jsonc',
        '--local',
        '--persist-to',
        r2PersistDir,
        '--ip',
        '127.0.0.1',
        '--port',
        String(ISO_WORKER_PORT),
        '--inspector-port',
        String(ISO_WRANGLER_INSPECTOR_PORT),
        '--var',
        `FIREBASE_AUTH_EMULATOR_HOST:127.0.0.1:${ISO_AUTH_PORT}`,
        '--var',
        `FIRESTORE_EMULATOR_HOST:127.0.0.1:${ISO_FS_PORT}`,
        '--var',
        `ALLOWED_ORIGINS:${BASE_URL}`,
      ],
      { cwd: process.cwd(), stdio: 'pipe', env: { ...process.env } }
    );
    wranglerProc.stdout.on('data', (d) => { wranglerLogs += d.toString(); });
    wranglerProc.stderr.on('data', (d) => { wranglerLogs += d.toString(); });

    await waitForCheck(
      `Isolated Wrangler Worker (${WORKER_URL})`,
      () => isReachable(`${WORKER_URL}/v1/sql-dbs`),
      45000,
      () => wranglerLogs
    );
    countSqlRequest(); // The readiness GET also consumes a Worker quota slot.
    console.log('[E2E] Wrangler ready. Starting isolated Vite...');

    let viteLogs = '';
    viteProc = spawn(
      process.execPath,
      [join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(ISO_VITE_PORT), '--strictPort', '--mode', 'local-emulator'],
      {
        cwd: process.cwd(),
        stdio: 'pipe',
        env: {
          ...process.env,
          ZC_SQL_E2E: '1',
          VITE_APP_ENV: 'local-emulator',
          VITE_USE_FIREBASE_EMULATOR: 'true',
          VITE_AUTH_EMULATOR_URL: AUTH_URL,
          VITE_FIRESTORE_EMULATOR_HOST: '127.0.0.1',
          VITE_FIRESTORE_EMULATOR_PORT: String(ISO_FS_PORT),
          FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${ISO_AUTH_PORT}`,
          FIRESTORE_EMULATOR_HOST: `127.0.0.1:${ISO_FS_PORT}`,
          VITE_IMAGES_ENABLED: 'true',
          VITE_IMAGES_WORKER_URL: WORKER_URL,
          VITE_LOCAL_PREAUTH_URL: '',
        },
      }
    );
    viteProc.stdout.on('data', (d) => { viteLogs += d.toString(); });
    viteProc.stderr.on('data', (d) => { viteLogs += d.toString(); });

    await waitForCheck(`Isolated Vite (${BASE_URL})`, () => isReachable(`${BASE_URL}/auth`), 45000, () => viteLogs);

    browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE_URL });

    const networkPolicy = { typeA: 0, typeB: [], typeC: [] };
    const sqlDbHttpRequests = [];

    await context.route('**/*', async (route) => {
      const reqUrl = route.request().url();
      let parsed;
      try {
        parsed = new URL(reqUrl);
      } catch {
        await route.continue();
        return;
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        await route.continue();
        return;
      }
      const host = parsed.hostname.toLowerCase();
      if (LOOPBACK_HOSTS.has(host)) {
        networkPolicy.typeA += 1;
        if (parsed.port === String(ISO_WORKER_PORT) && parsed.pathname.startsWith('/v1/sql-dbs')) {
          if (route.request().method() !== 'OPTIONS') countSqlRequest();
          sqlDbHttpRequests.push(`${route.request().method()} ${parsed.pathname}`);
        }
        await route.continue();
        return;
      }
      if (STATIC_C_HOSTS.has(host)) {
        networkPolicy.typeC.push(reqUrl);
        await route.abort('blockedbyclient');
        return;
      }
      networkPolicy.typeB.push(reqUrl);
      await route.abort('blockedbyclient');
    });

    page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.setDefaultNavigationTimeout(30000);
    const pageErrors = [];
    const sqlPhaseConsoleErrors = [];
    const http4xx5xx = [];
    const sqlWorker4xx5xx = [];
    let firestoreCommit409Count = 0;
    let trackingSqlPhase = false;
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('response', (res) => {
      if (res.url().startsWith(WORKER_URL + '/v1/sql-dbs')) {
        console.log('[E2E] SQL HTTP', res.status(), res.request().method(), new URL(res.url()).pathname);
      }
      if (!trackingSqlPhase || res.status() < 400) return;
      const url = res.url();
      if (url.startsWith(BASE_URL + '/node_modules/') && res.status() === 504) {
        console.error('[E2E] Vite 504', new URL(url).pathname, res.statusText());
      }
      if (url.startsWith(WORKER_URL)) {
        sqlWorker4xx5xx.push(`${res.status()} ${res.request().method()} ${url}`);
        return;
      }
      // Pre-existing Notes.jsx StrictMode concurrent guest-note commit (verified against users/*/notes/*)
      if (res.status() === 409 && url.startsWith(FS_URL) && url.includes('/documents:commit')) {
        firestoreCommit409Count += 1;
        return;
      }
      http4xx5xx.push(`${res.status()} ${res.request().method()} ${url}`);
    });
    page.on('console', (msg) => {
      if (trackingSqlPhase && msg.type() === 'error') {
        const locUrl = msg.location()?.url || '';
        const text = msg.text();
        if (text.includes('ERR_BLOCKED_BY_CLIENT') && locUrl && (() => { try { return STATIC_C_HOSTS.has(new URL(locUrl).hostname.toLowerCase()); } catch { return false; } })()) {
          return;
        }
        if (text.includes('status of 409 (Conflict)') && locUrl.startsWith(FS_URL) && locUrl.includes('/documents:commit')) {
          return;
        }
        sqlPhaseConsoleErrors.push(`${text}${locUrl ? ` (${locUrl})` : ''}`);
      }
    });

    const dashDir = join(process.env.PHASE_E_SCREENSHOT_DIR || join(process.cwd(), '.local', 'sql-e2e'), 'midnight-' + process.pid);
    mkdirSync(dashDir, { recursive: true });
    console.log('[Midnight] evidence', dashDir);
    const signIn = async (email) => {
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.fill('input[type="email"]', email);
      await page.click('button[type="submit"]');
      await page.waitForSelector('input[type="password"]', { timeout: 15000 });
      if (email === USER_GRAY.email) {
        await captureMidnight(page, dashDir, [['auth', page.getByText(/verified - Enter your password/i).first()]]);
      }
      await page.fill('input[type="password"]', PASSWORD);
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-testid="home-course-card-database"]', { timeout: 15000 });
      await page.waitForTimeout(1500);
    };

    const signOut = async () => {
      const btn = page.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first();
      await btn.waitFor({ state: 'visible', timeout: 10000 });
      await btn.click();
      await page.waitForURL('**/auth', { timeout: 15000 });
    };

    // === 1. Auth & Term-Independent Navigation (Mid & Final) + Lectures Intact ===
    console.log('[E2E] Scenario 1: Auth & term-independent nav...');
    await signIn(USER_GRAY.email);
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'lectures')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="database-lecture-card-db-sql-smoke-lec"]', { timeout: 15000 });

    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'final', 'learn')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="sql-playground-view"]', { timeout: 20000 });

    trackingSqlPhase = true;
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'learn')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="sql-playground-view"]', { timeout: 20000 });

    // Verify Stage 3d/3e full-bleed layout, QUERY.SQL pane header, pill buttons, and pure >_ AI icon
    const stage3dLayout = await page.evaluate(() => {
      const wsHeaderCount = document.querySelectorAll('.zc-ws-header').length;
      const viewRect = document.querySelector('[data-testid="sql-playground-view"]')?.getBoundingClientRect();
      const paneTitle = document.querySelector('[data-testid="sql-editor-pane-title"]')?.textContent?.trim() || '';
      const aiBtn = document.querySelector('[data-testid="sql-ai-helper-toggle"]');
      const aiIcon = aiBtn?.querySelector('[data-testid="terminal-node-ai-icon"]');
      const aiIconChildren = aiIcon ? Array.from(aiIcon.children).map((el) => el.tagName.toLowerCase()) : [];
      const runBtn = document.querySelector('[data-testid="sql-run-btn"]');
      const runRadius = runBtn ? parseFloat(getComputedStyle(runBtn).borderTopLeftRadius) : 0;
      return {
        wsHeaderCount,
        viewTop: viewRect?.top ?? 999,
        paneTitle,
        aiText: aiBtn?.textContent?.trim() || '',
        hasAiIcon: Boolean(aiIcon),
        aiIconChildren,
        runRadius,
      };
    });
    assert.equal(stage3dLayout.wsHeaderCount, 0, 'Tall .zc-ws-header hero banner must be omitted on Database -> Learn');
    assert.ok(stage3dLayout.viewTop <= 65, `Expected full-bleed SQL workspace flush below header, got top=${stage3dLayout.viewTop}`);
    assert.match(stage3dLayout.paneTitle, /QUERY\.SQL/);
    assert.equal(stage3dLayout.aiText, 'Ask AI');
    assert.equal(stage3dLayout.hasAiIcon, true, 'Ask AI button must render TerminalNodeAiIcon');
    assert.deepEqual(stage3dLayout.aiIconChildren, ['polyline', 'line'], 'TerminalNodeAiIcon must be pure >_ (polyline + line only)');
    assert.ok(stage3dLayout.runRadius >= 999, `Expected pill button border-radius >= 999px, got ${stage3dLayout.runRadius}`);

    // === 2. Lazy Load adventureworks only, vGetAllCategories disabled, SalesLT.Product = 295 rows ===
    console.log('[E2E] Scenario 2: Lazy load adventureworks & deferred view...');
    await page.waitForSelector('[data-testid="sql-db-btn-adventureworks"] .zc-sql-dot.is-active', { timeout: 45000 });
    assert.equal(
      sqlDbHttpRequests.some((r) => r.includes('adventureworksdw2019') || r.includes('adventureworksdw2020')),
      false,
      `Heavy DW databases must not auto-fetch on initial load: ${JSON.stringify(sqlDbHttpRequests)}`
    );

    // Verify deferred_tsql views and empty Views (0) section are hidden on adventureworks
    assert.equal(await page.locator('[data-testid="sql-view-top1000-vGetAllCategories"]').count(), 0, 'deferred_tsql view vGetAllCategories must be hidden');
    assert.equal(await page.locator('[data-testid="sql-views-group-toggle"]').count(), 0, 'Views section must be hidden when 0 runnable views remain');

    // Verify original DB names (no "AdventureWorks LT") and no Subset badge on DB cards
    const explorerText = await page.locator('[data-testid="sql-object-explorer"]').innerText();
    assert.equal(explorerText.includes('AdventureWorks LT'), false, 'Must not rename adventureworks to AdventureWorks LT');
    assert.match(explorerText, /adventureworks/);
    assert.match(explorerText, /AdventureWorksDW2019/);
    assert.match(explorerText, /AdventureWorksDW2020/);
    assert.equal(await page.locator('[data-testid="sql-db-btn-adventureworksdw2019"] .is-subset').count(), 0, 'DB card must not carry Subset badge');

    await page.click('[data-testid="sql-top1000-Product"]');
    await page.waitForFunction(() => {
      const wrap = document.querySelector('[data-testid="sql-results-table-wrap"]');
      const rows = document.querySelectorAll('.zc-sql-table tbody tr').length;
      if (rows !== 295 || !wrap) return false;
      if (wrap.scrollWidth > wrap.clientWidth + 1) {
        return Boolean(document.querySelector('[data-testid="sql-results-top-scroll"]'));
      }
      return true;
    }, null, { timeout: 20000 });

    // Verify Results header is not clipped by tabs bar & top horizontal scrollbar syncs with table
    const headerCheck = await page.evaluate(() => {
      const tabs = document.querySelector('.zc-sql-tabs')?.getBoundingClientRect();
      const th = document.querySelector('.zc-sql-table th')?.getBoundingClientRect();
      const topScroll = document.querySelector('[data-testid="sql-results-top-scroll"]');
      const wrap = document.querySelector('[data-testid="sql-results-table-wrap"]');
      return {
        thTop: th?.top ?? 0,
        tabsBottom: tabs?.bottom ?? 0,
        hasTopScroll: Boolean(topScroll),
        wrapOverflow: wrap ? wrap.scrollWidth > wrap.clientWidth + 1 : false,
      };
    });
    assert.ok(headerCheck.thTop >= headerCheck.tabsBottom - 1, `Column header clipped by tabs bar: ${JSON.stringify(headerCheck)}`);
    if (headerCheck.wrapOverflow) {
      assert.equal(headerCheck.hasTopScroll, true, 'Wide result table must render synchronized top horizontal scrollbar');
      await page.evaluate(() => {
        const topScroll = document.querySelector('[data-testid="sql-results-top-scroll"]');
        topScroll.scrollLeft = 120;
        topScroll.dispatchEvent(new Event('scroll'));
      });
      await page.waitForTimeout(40);
      const syncedLeft = await page.evaluate(() => document.querySelector('[data-testid="sql-results-table-wrap"]')?.scrollLeft || 0);
      assert.ok(syncedLeft > 50, `Expected table scrollLeft to sync from top scrollbar, got ${syncedLeft}`);
    }

    // === 3. Mutate Schema + Refresh + Reset DB (0 extra /v1/sql-dbs/* HTTP requests) ===
    console.log('[E2E] Scenario 3: Mutate schema & Reset DB...');
    await runSql(page, 'CREATE TABLE zc_tmp_test (id INT);');
    await page.waitForFunction(() => document.querySelector('.zc-sql-status-pill')?.textContent?.toLowerCase().includes('ready'), null, { timeout: 10000 }).catch(() => { });
    await page.waitForTimeout(300);
    await page.click('[data-testid="sql-refresh-schema-btn"]');
    await page.locator('[data-testid="sql-object-explorer"]').getByText('zc_tmp_test').waitFor({ state: 'visible', timeout: 10000 });

    const reqCountBeforeReset = sqlDbHttpRequests.length;
    await page.click('[data-testid="sql-reset-db-btn"]');
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="sql-object-explorer"]')?.textContent?.includes('zc_tmp_test'),
      null,
      { timeout: 15000 }
    );
    const reqCountAfterReset = sqlDbHttpRequests.length;
    assert.equal(reqCountAfterReset - reqCountBeforeReset, 0, 'Reset DB must not re-fetch /v1/sql-dbs/* over HTTP');

    await runSql(page, 'SELECT COUNT(*) AS ProductCnt FROM SalesLT.Product;');
    await page.waitForFunction(() => document.querySelector('.zc-sql-table tbody td')?.textContent?.trim() === '295', null, { timeout: 10000 });

    // === 4. Switch to AdventureWorksDW2019 (FactProductInventory Subset badge + 60398 + compiled views) & AdventureWorksDW2020 (Q14 = 6) ===
    console.log('[E2E] Scenario 4: Switch to DW2019 & DW2020...');
    await page.click('[data-testid="sql-db-btn-adventureworksdw2019"]');
    await page.waitForSelector('[data-testid="sql-db-btn-adventureworksdw2019"] .zc-sql-dot.is-active', { timeout: 45000 });
    await page.waitForSelector('[data-testid="sql-subset-badge-FactProductInventory"]', { timeout: 5000 });

    // Click Select Top 1000 on compiled view dbo.vDMPrep (verifies Month/Day/GetDate/DateDiff runtime fix)
    await page.click('[data-testid="sql-view-top1000-vDMPrep"]');
    await page.waitForSelector('.zc-sql-table tbody tr', { timeout: 20000 });

    await runSql(page, 'SELECT COUNT(*) AS FactCnt FROM dbo.FactInternetSales;');
    await page.waitForFunction(() => document.querySelector('.zc-sql-table tbody td')?.textContent?.trim() === '60398', null, { timeout: 15000 });

    await page.click('[data-testid="sql-db-btn-adventureworksdw2020"]');
    await page.waitForSelector('[data-testid="sql-db-btn-adventureworksdw2020"] .zc-sql-dot.is-active', { timeout: 45000 });
    await runSql(
      page,
      'SELECT COUNT(*) AS ActiveCurrencies FROM dbo.DimCurrency c WHERE EXISTS (SELECT 1 FROM dbo.FactInternetSales f WHERE f.CurrencyKey = c.CurrencyKey);'
    );
    await page.waitForFunction(() => document.querySelector('.zc-sql-table tbody td')?.textContent?.trim() === '6', null, { timeout: 15000 });

    // Switch back to adventureworks for workflow checks
    await page.click('[data-testid="sql-db-btn-adventureworks"]');
    await page.waitForSelector('[data-testid="sql-db-btn-adventureworks"] .zc-sql-dot.is-active', { timeout: 25000 });

    // === 5. Examples insert-only, Collation hint, SQL Help Esc, Copy CSV, Save Query + Reload + IDB check, Cancel CTE ===
    console.log('[E2E] Scenario 5: Examples, Collation hint, Help, CSV, Save+IDB, Cancel...');
    await page.click('[data-testid="sql-examples-btn"]');
    await page.waitForSelector('.zc-sql-popover', { timeout: 5000 });
    const prevTableText = await page.locator('.zc-sql-table tbody').innerText().catch(() => '');
    await page.locator('.zc-sql-popover .zc-sql-popover-item').first().click();
    await page.waitForFunction(() => !document.querySelector('.zc-sql-popover'), null, { timeout: 3000 });
    const editorValAfterExample = await page.locator('.zc-sql-codemirror-wrap .cm-content').innerText();
    assert.match(editorValAfterExample, /SELECT TOP 10 ProductID/i, 'Examples must insert SQL into editor');
    const tableAfterExample = await page.locator('.zc-sql-table tbody').innerText().catch(() => '');
    assert.equal(tableAfterExample, prevTableText, 'Selecting an example must not auto-run it');

    // Collation hint on Color = 'red'
    await runSql(page, "SELECT COUNT(*) AS RedCount FROM SalesLT.Product WHERE Color = 'red';");
    await page.waitForFunction(() => document.querySelector('.zc-sql-table tbody td')?.textContent?.trim() === '0', null, { timeout: 10000 });
    await page.getByRole('tab', { name: /^Messages/i }).click();
    await page.locator('.zc-sql-msg.is-hint').first().waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('tab', { name: /^Results/i }).click();

    // SQL Help Esc close
    await page.click('[data-testid="sql-help-btn"]');
    await page.waitForSelector('.zc-sql-popover', { timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.zc-sql-popover'), null, { timeout: 3000 });

    // Copy CSV on SalesLT.ProductCategory
    await page.click('[data-testid="sql-top1000-ProductCategory"]');
    await page.waitForFunction(() => document.querySelectorAll('.zc-sql-table tbody tr').length >= 10, null, { timeout: 15000 });
    await page.getByRole('button', { name: /Copy CSV/i }).click();
    const clipboardCsv = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(clipboardCsv, /ProductCategoryID/, 'Copied CSV must contain ProductCategoryID header');

    // Save Query + reload persistence + IndexedDB zero-bytes/zero-rows assertion
    await runSql(page, 'SELECT ProductID, Name FROM SalesLT.Product ORDER BY ProductID ASC;');
    await page.waitForSelector('.zc-sql-table tbody tr', { timeout: 15000 });
    await page.click('[data-testid="sql-history-btn"]');
    await page.waitForSelector('.zc-sql-popover', { timeout: 5000 });
    await page.locator('.zc-sql-popover input[placeholder="Query title..."]').fill('E2E Saved Products Query');
    await page.locator('.zc-sql-popover button[type="submit"]').click();
    await page.locator('.zc-sql-popover').getByText('E2E Saved Products Query').waitFor({ state: 'visible', timeout: 5000 });
    await page.keyboard.press('Escape');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="sql-playground-view"]', { timeout: 20000 });
    await page.waitForSelector('[data-testid="sql-db-btn-adventureworks"] .zc-sql-dot.is-active', { timeout: 30000 });
    await page.click('[data-testid="sql-history-btn"]');
    await page.waitForSelector('.zc-sql-popover', { timeout: 5000 });
    const historyPopoverText = await page.locator('.zc-sql-popover').innerText();
    assert.match(historyPopoverText, /E2E Saved Products Query|SELECT ProductID, Name FROM SalesLT\.Product/i, 'Saved/history query must persist across reload');
    await page.keyboard.press('Escape');

    // Verify IndexedDB stores ZERO .sqlite bytes and ZERO query result rows
    const idbCheck = await page.evaluate(async ({ dbName, storeName, uid }) => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(storeName, 'readonly');
      const rec = await new Promise((resolve, reject) => {
        const r = tx.objectStore(storeName).get(uid);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      db.close();
      const serialized = JSON.stringify(rec);
      const hasBinary = Boolean(
        rec && Object.values(rec).some((v) => v instanceof Uint8Array || v instanceof ArrayBuffer)
      );
      return {
        hasRecord: Boolean(rec),
        hasBinary,
        keys: rec ? Object.keys(rec).sort() : [],
        hasRowsField: serialized.includes('"rows":'),
        hasSqliteHeader: serialized.includes('SQLite format 3'),
        savedCount: rec?.savedQueries?.length || 0,
        historyCount: rec?.queryHistory?.length || 0,
      };
    }, { dbName: SQL_WORKSPACE_DB_NAME, storeName: SQL_WORKSPACE_STORE, uid: USER_GRAY.uid });
    assert.equal(idbCheck.hasRecord, true, 'Expected IndexedDB record for Gray user');
    assert.equal(idbCheck.hasBinary, false, 'IndexedDB must hold zero binary bytes');
    assert.equal(idbCheck.hasRowsField, false, 'IndexedDB must hold zero query result rows');
    assert.equal(idbCheck.hasSqliteHeader, false, 'IndexedDB must hold zero SQLite file bytes');

    // Heavy recursive CTE -> Cancel -> recover with SELECT 1 AS ok
    console.log('[E2E] Running heavy CTE + Cancel...');
    await runSql(page, 'WITH cte AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM cte WHERE n < 100000000) SELECT COUNT(*) AS BigCnt FROM cte;');
    await page.waitForFunction(() => !document.querySelector('[data-testid="sql-cancel-btn"]')?.disabled, null, { timeout: 5000 });
    await page.click('[data-testid="sql-cancel-btn"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="sql-cancel-btn"]')?.disabled === true, null, { timeout: 20000 });
    console.log('[E2E] Cancel settled. Running SELECT 1 AS ok...');
    await runSql(page, 'SELECT 1 AS ok;');
    try {
      await page.waitForFunction(() => document.querySelector('.zc-sql-table tbody td')?.textContent?.trim() === '1', null, { timeout: 15000 });
    } catch (err) {
      const diag = await page.evaluate(() => ({
        status: document.querySelector('.zc-sql-status-pill')?.textContent,
        editor: document.querySelector('.zc-sql-codemirror-wrap .cm-content')?.innerText,
        resultsText: document.querySelector('.zc-sql-results-card')?.innerText?.slice(0, 500),
      }));
      throw new Error(`SELECT 1 recovery failed: ${err.message}; diag=${JSON.stringify(diag)}`);
    }

    // === 6. Sign Out + 2nd Account Isolation ===
    console.log('[E2E] Scenario 6: Sign Out & 2nd account isolation...');
    trackingSqlPhase = false;
    await signOut();
    await signIn(USER_BLUE_2.email);
    trackingSqlPhase = true;
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'learn')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="sql-playground-view"]', { timeout: 20000 });
    await page.waitForSelector('[data-testid="sql-db-btn-adventureworks"] .zc-sql-dot.is-active', { timeout: 30000 });
    await page.click('[data-testid="sql-history-btn"]');
    await page.waitForSelector('.zc-sql-popover', { timeout: 5000 });
    const blue2PopText = await page.locator('.zc-sql-popover').innerText();
    assert.equal(blue2PopText.includes('E2E Saved Products Query'), false, 'User 2 must not see User 1 saved query');
    assert.equal(blue2PopText.includes('BigCnt'), false, 'User 2 must not see User 1 query history');
    await page.keyboard.press('Escape');

    // === 7. AI Helper toggle + 6 Themes x 3 Viewports (18 combos): Overflow, WCAG, Mobile Drawer & Popovers ===
    console.log('[E2E] Scenario 7: AI Helper toggle + 6 themes x 3 viewports matrix...');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.click('[data-testid="sql-ai-helper-toggle"]');
    await page.waitForSelector('[data-testid="sql-ai-helper-panel"]', { timeout: 5000 });
    const aiPanelCheck = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="sql-ai-helper-panel"]');
      const icons = panel ? Array.from(panel.querySelectorAll('[data-testid="terminal-node-ai-icon"]')) : [];
      const hasZeroCoderLogoMask = panel ? panel.innerHTML.includes('zerocoder-logo') : false;
      return {
        iconCount: icons.length,
        allPureTerminal: icons.every((svg) => {
          const tags = Array.from(svg.children).map((c) => c.tagName.toLowerCase());
          return tags.length === 2 && tags[0] === 'polyline' && tags[1] === 'line';
        }),
        hasZeroCoderLogoMask,
        desktopAiOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    assert.ok(aiPanelCheck.iconCount >= 2, `Expected >= 2 pure >_ icons in AI panel (header + empty state), got ${aiPanelCheck.iconCount}`);
    assert.equal(aiPanelCheck.allPureTerminal, true, 'All AI panel icons must be pure >_');
    assert.equal(aiPanelCheck.hasZeroCoderLogoMask, false, 'AI panel must not render /zerocoder-logo.png');
    assert.equal(aiPanelCheck.desktopAiOverflow, false, 'Desktop with AI Helper open must not overflow horizontally');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid="sql-ai-helper-panel"]'), null, { timeout: 3000 });

    await page.click('[data-testid="sql-run-btn"]');
    await page.waitForSelector('.zc-sql-table tbody tr', { timeout: 15000 });

    const themes = ['midnight', 'daylight', 'oceanic', 'blush', 'carbon', 'amber'];
    const viewports = [
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'tablet', width: 820, height: 1180 },
      { name: 'mobile', width: 390, height: 844 },
    ];
    const themeFailures = [];
    for (const theme of themes) {
      await page.evaluate((t) => { document.body.className = `theme-${t}`; }, theme);
      await page.waitForTimeout(60);
      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.waitForTimeout(60);
        const sync = page.locator('.zc-progress-sync button').first();
        await sync.waitFor({state:'visible'});
        const box = await sync.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= vp.width, 'Sync control in viewport ' + theme + '/' + vp.name);
        assert.ok(await sync.getAttribute('aria-label'));
        await page.locator('[data-testid="sql-cancel-btn"]').focus();
        await page.keyboard.press('Shift+Tab');
        await page.waitForTimeout(30);

        const check = await page.evaluate(() => {
          function parseColor(str) {
            if (!str || str === 'transparent') return [0, 0, 0, 0];
            let m = str.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
            if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
            m = str.match(/color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)/i);
            if (m) return [Number(m[1]) * 255, Number(m[2]) * 255, Number(m[3]) * 255, m[4] === undefined ? 1 : Number(m[4])];
            return null;
          }
          function blend(fg, bg) {
            const a = fg[3];
            return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
          }
          function relLum([r, g, b]) {
            const c = [r, g, b].map((v) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
          }
          function contrast(c1, c2) {
            const l1 = relLum(c1), l2 = relLum(c2);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          }
          function getEffectiveBg(el) {
            const chain = [];
            let cur = el;
            while (cur && cur.nodeType === 1) {
              const bg = parseColor(getComputedStyle(cur).backgroundColor);
              if (bg && bg[3] > 0) chain.unshift(bg);
              cur = cur.parentElement;
            }
            let acc = [18, 18, 22, 1];
            for (const c of chain) acc = blend(c, acc);
            return acc;
          }
          const textRatios = [];
          for (const sel of ['[data-testid="sql-editor-pane-title"]', '[data-testid="sql-active-db-badge"]', '.zc-sql-btn.is-primary', '[data-testid="sql-ai-helper-toggle"]', '.zc-sql-table td']) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const cs = getComputedStyle(el);
            const fg = parseColor(cs.color);
            const bg = getEffectiveBg(el);
            if (!fg) continue;
            textRatios.push({ sel, r: contrast(fg[3] < 1 ? blend(fg, bg) : fg, bg) });
          }
          const uiRatios = [];
          const runBtn = document.querySelector('[data-testid="sql-run-btn"]');
          if (runBtn) {
            const pBg = getEffectiveBg(runBtn.parentElement);
            const cs = getComputedStyle(runBtn);
            const btnBg = parseColor(cs.backgroundColor);
            if (btnBg) uiRatios.push({ n: 'primary-btn', r: contrast(blend(btnBg, pBg), pBg) });
            const outC = parseColor(cs.outlineColor);
            if (outC && cs.outlineStyle !== 'none') uiRatios.push({ n: 'focus-ring', r: contrast(blend(outC, pBg), pBg) });
          }
          const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
          return { textRatios, uiRatios, overflowX };
        });

        if (check.overflowX) themeFailures.push(`${theme}/${vp.name} overflowX`);
        for (const t of check.textRatios) if (t.r < 4.5) themeFailures.push(`${theme}/${vp.name} ${t.sel}=${t.r.toFixed(2)}`);
        for (const u of check.uiRatios) if (u.r < 3.0) themeFailures.push(`${theme}/${vp.name} ${u.n}=${u.r.toFixed(2)}`);

        await page.click('[data-testid="sql-examples-btn"]');
        await page.waitForSelector('.zc-sql-popover', { timeout: 3000 });
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('.zc-sql-popover'), null, { timeout: 3000 });

        if (vp.name === 'mobile') {
          await page.click('[data-testid="sql-mobile-explorer-toggle"]');
          await page.waitForSelector('[data-testid="sql-object-explorer"].is-mobile-open', { timeout: 3000 });
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => !document.querySelector('[data-testid="sql-object-explorer"].is-mobile-open'), null, { timeout: 3000 });
        }
      }
    }

    assert.equal(themeFailures.length, 0, `Theme/responsive failures: ${themeFailures.join('; ')}`);

    // === 8. Stage 4: Programming Smoke + Database Cheatsheet + Database Final-term Mock Test 1 (10-combo WCAG) ===
    console.log('[E2E] Scenario 8: Programming smoke, Database Cheatsheet & Mock Test 1...');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => { document.body.className = 'theme-midnight'; });

    // 8a. Mandatory Programming Smoke Proof (Cheatsheet & Final-term Tests)
    await page.goto(`${BASE_URL}${getDestinationUrl('programming', 'mid', 'cheatsheet')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.zc-cs-toolbar', { timeout: 15000 });
    assert.ok((await page.locator('.zc-cs-item-card').count()) > 0, 'Programming Cheatsheet must render cards');

    await page.goto(`${BASE_URL}${getDestinationUrl('programming', 'final', 'tests')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.zc-tests-filter-bar', { timeout: 15000 });
    assert.ok((await page.locator('.category-section').count()) > 0, 'Programming Final-term Tests must render categories');

    // Helper for 10-combo fixed-surface WCAG + overflowX check
    const stage4Matrix = [
      ...themes.map((t) => ({ theme: t, name: 'desktop', width: 1280, height: 800 })),
      { theme: 'daylight', name: 'tablet', width: 820, height: 1180 },
      { theme: 'daylight', name: 'mobile', width: 390, height: 844 },
      { theme: 'midnight', name: 'tablet', width: 820, height: 1180 },
      { theme: 'midnight', name: 'mobile', width: 390, height: 844 },
    ];
    const runFixedSurfaceAudit = async (label, textSelectors, uiSelectors, { matrix = stage4Matrix, requireVisible = false } = {}) => {
      const failures = [];
      for (const combo of matrix) {
        await page.evaluate((t) => { document.body.className = `theme-${t}`; }, combo.theme);
        await page.setViewportSize({ width: combo.width, height: combo.height });
        await page.waitForTimeout(300);
        await page.evaluate(() => Promise.all(
          document.getAnimations()
            .filter((anim) => 'transitionProperty' in anim)
            .map((anim) => anim.finished.catch(() => { }))
        ));
        const res = await page.evaluate(({ tSels, uSels, checkVisible }) => {
          function parseColor(str) {
            if (!str || str === 'transparent') return [0, 0, 0, 0];
            let m = str.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
            if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
            m = str.match(/color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)/i);
            if (m) return [Number(m[1]) * 255, Number(m[2]) * 255, Number(m[3]) * 255, m[4] === undefined ? 1 : Number(m[4])];
            return null;
          }
          function blend(fg, bg) {
            const a = fg[3];
            return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
          }
          function relLum([r, g, b]) {
            const c = [r, g, b].map((v) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
          }
          function contrast(c1, c2) {
            const l1 = relLum(c1), l2 = relLum(c2);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          }
          function getEffectiveBg(el) {
            const chain = [];
            let cur = el;
            while (cur && cur.nodeType === 1) {
              const bg = parseColor(getComputedStyle(cur).backgroundColor);
              if (bg && bg[3] > 0) chain.unshift(bg);
              cur = cur.parentElement;
            }
            let acc = [18, 18, 22, 1];
            for (const c of chain) acc = blend(c, acc);
            return acc;
          }
          function isElementVisible(el) {
            const rect = el.getBoundingClientRect();
            const vis = typeof el.checkVisibility === 'function'
              ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
              : true;
            return vis && rect.width > 0 && rect.height > 0;
          }
          const visibilityErrors = [];
          const textRatios = [];
          for (const sel of tSels) {
            const el = document.querySelector(sel);
            if (!el) {
              if (checkVisible) visibilityErrors.push(`${sel} not visible`);
              continue;
            }
            if (checkVisible && !isElementVisible(el)) {
              visibilityErrors.push(`${sel} not visible`);
              continue;
            }
            const cs = getComputedStyle(el);
            const fg = parseColor(cs.color);
            const bg = getEffectiveBg(el);
            if (!fg) continue;
            textRatios.push({ sel, r: contrast(fg[3] < 1 ? blend(fg, bg) : fg, bg) });
          }
          const uiRatios = [];
          for (const sel of uSels) {
            const el = document.querySelector(sel);
            if (!el) {
              if (checkVisible) visibilityErrors.push(`${sel} not visible`);
              continue;
            }
            if (checkVisible && !isElementVisible(el)) {
              visibilityErrors.push(`${sel} not visible`);
              continue;
            }
            const cs = getComputedStyle(el);
            const pBg = getEffectiveBg(el.parentElement);
            const borderC = parseColor(cs.borderTopColor);
            if (borderC && borderC[3] > 0) uiRatios.push({ sel, r: contrast(blend(borderC, pBg), pBg) });
          }
          return { textRatios, uiRatios, visibilityErrors, overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 };
        }, { tSels: textSelectors, uSels: uiSelectors, checkVisible: requireVisible });
        if (res.overflowX) failures.push(`${label}/${combo.theme}/${combo.name} overflowX`);
        for (const ve of res.visibilityErrors) failures.push(`${label}/${combo.theme}/${combo.name} ${ve}`);
        for (const t of res.textRatios) if (t.r < 4.5) failures.push(`${label}/${combo.theme}/${combo.name} ${t.sel}=${t.r.toFixed(2)}`);
        for (const u of res.uiRatios) if (u.r < 3.0) failures.push(`${label}/${combo.theme}/${combo.name} ui:${u.sel}=${u.r.toFixed(2)}`);
      }
      assert.equal(failures.length, 0, `${label} WCAG/responsive failures: ${failures.join('; ')}`);
    };

    // 8b. Database -> Cheatsheet (Term-independent, table rows + T-SQL only badges from JSON, 10-combo WCAG)
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'cheatsheet')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="database-cheatsheet-view"]', { timeout: 15000 });
    assert.ok((await page.locator('.zc-cs-toolbar').count()) === 1, 'Database Cheatsheet must share .zc-cs-toolbar');
    // Matches HIDDEN_SECTION_IDS in src/components/database/DatabaseCheatsheetView.jsx (Lecture 10 hidden: practice only, no new command)
    const HIDDEN_SECTION_IDS = new Set(['lec10']);
    const tsqlOnlyVerifications = new Set(['sqlserver_verified', 'doc_only']);
    const expectedCsRowIds = [];
    const expectedCsTsqlOnlyIds = [];
    for (const section of databaseCheatsheetData.sections || []) {
      if (HIDDEN_SECTION_IDS.has(section.id)) continue;
      for (const row of section.commandTable?.rows || []) {
        expectedCsRowIds.push(`db-cs-row-${section.id}-${row.no}`);
        if (tsqlOnlyVerifications.has(row.verification)) {
          expectedCsTsqlOnlyIds.push(`db-cs-tsql-only-${section.id}-${row.no}`);
        }
      }
    }
    const diffTestIdSet = (actualIds, expectedIds) => {
      const counts = new Map();
      for (const id of actualIds) counts.set(id, (counts.get(id) || 0) + 1);
      const duplicates = [...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
      const expectedSet = new Set(expectedIds);
      const actualSet = new Set(actualIds);
      const missing = expectedIds.filter((id) => !actualSet.has(id));
      const extra = [...actualSet].filter((id) => !expectedSet.has(id));
      return { duplicates, missing, extra };
    };
    const actualCsRowIds = await page.locator('[data-testid^="db-cs-row-"]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-testid'))
    );
    const csRowDiff = diffTestIdSet(actualCsRowIds, expectedCsRowIds);
    assert.ok(
      actualCsRowIds.length === expectedCsRowIds.length &&
        csRowDiff.duplicates.length === 0 &&
        csRowDiff.missing.length === 0 &&
        csRowDiff.extra.length === 0,
      `Scenario 8b row set mismatch (expected=${expectedCsRowIds.length}, actual=${actualCsRowIds.length}): duplicates=${JSON.stringify(csRowDiff.duplicates)}, missing=${JSON.stringify(csRowDiff.missing)}, extra=${JSON.stringify(csRowDiff.extra)}`
    );
    const actualCsTsqlOnlyIds = await page.locator('[data-testid^="db-cs-tsql-only-"]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-testid'))
    );
    const csBadgeDiff = diffTestIdSet(actualCsTsqlOnlyIds, expectedCsTsqlOnlyIds);
    assert.ok(
      actualCsTsqlOnlyIds.length === expectedCsTsqlOnlyIds.length &&
        csBadgeDiff.duplicates.length === 0 &&
        csBadgeDiff.missing.length === 0 &&
        csBadgeDiff.extra.length === 0,
      `Scenario 8b T-SQL only badge set mismatch (expected=${expectedCsTsqlOnlyIds.length}, actual=${actualCsTsqlOnlyIds.length}): duplicates=${JSON.stringify(csBadgeDiff.duplicates)}, missing=${JSON.stringify(csBadgeDiff.missing)}, extra=${JSON.stringify(csBadgeDiff.extra)}`
    );
    const csTextSelectors = [
      '[data-testid="db-cs-section-lec11"] .zc-db-cs-lecture-title',
      '[data-testid^="db-cs-group-lec11-"]:has([data-testid="db-cs-row-lec11-28"]) .zc-db-cs-group-title',
      '[data-testid="db-cs-row-lec11-28"] .zc-db-cs-row-no',
      '[data-testid="db-cs-row-lec11-28"] .zc-db-cs-row-cmd',
      '[data-testid="db-cs-row-lec11-28"] .zc-db-cs-row-explain',
      '[data-testid="db-cs-row-lec11-28"] .zc-db-cs-row-notes',
      '[data-testid="db-cs-row-lec11-28"] .zc-db-cs-example-pre code',
      '[data-testid="db-cs-tsql-only-lec11-28"]',
      '[data-testid="db-cs-example-lec11-30"] .zc-sql-tok-keyword',
      '[data-testid="db-cs-example-lec11-30"] .zc-sql-tok-fn',
      '[data-testid="db-cs-example-lec11-30"] .zc-sql-tok-string',
      '[data-testid="db-cs-example-lec11-30"] .zc-sql-tok-number',
      '.zc-db-cs-source',
      '.zc-cs-pill.active',
    ];
    const csUiSelectors = [
      '.zc-cs-search-box',
      '.zc-cs-pill',
      '[data-testid="db-cs-copy-lec11-28"]',
    ];
    for (const sel of [...csTextSelectors, ...csUiSelectors]) {
      assert.ok(
        (await page.locator(sel).count()) >= 1,
        `Scenario 8b WCAG selector must match at least 1 element: ${sel}`
      );
    }
    await runFixedSurfaceAudit('db-cheatsheet', csTextSelectors, csUiSelectors, { matrix: stage4Matrix, requireVisible: true });

    // 8c. Database -> Final-term -> Tests (Mock Test 1) + Live Check + Mid-term switch + 10-combo WCAG
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => { document.body.className = 'theme-midnight'; });
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'final', 'tests')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="database-tests-view"]', { timeout: 15000 });
    assert.equal(await page.locator('[data-testid^="db-test-item-db-mock1-"]').count(), 15, 'Mock Test 1 must render all 15 questions');
    assert.equal(await page.locator('[data-testid^="db-test-item-"]').count(), 253, 'Final Term must render 223 existing items and 30 practice exam questions');
    assert.equal(await page.locator('.zc-db-test-disclaimer, .zc-db-test-notice').count(), 0, 'Final-term Tests must have 0 notice/disclaimer banner');
    assert.equal((await page.locator('[data-testid="database-tests-view"]').innerText()).includes('Hỗ trợ'), false, 'Final-term must not contain Hỗ trợ');
    // Verify P0b/P0d/P0e horizontal pill bar, D5 order, sticky 0px gap, opaque bg (dark + light), and click-to-scroll
    assert.deepEqual(
      await page.locator('[data-testid="db-tests-category-nav"] .category-nav-label').allInnerTexts(),
      ['All', 'Mock Test', 'Test', 'Quiz', 'Gen', 'Exercise']
    );
    const dbNav = page.getByTestId('db-tests-category-nav');
    assert.deepEqual(await dbNav.locator('.category-nav-count').allTextContents(),
      ['(253)', '(15)', '(51)', '(55)', '(50)', '(82)']);
    const search = page.getByLabel('Filter Database Test questions');
    await search.fill('Window Functions');
    await page.locator('#db-cat-section-database-quiz-12').waitFor();
    assert.equal(await page.locator('#db-cat-section-database-quiz-12 [data-testid^="db-test-item-"]').count(), 15);
    await search.fill('Exercise Lecture 11');
    await page.getByTestId('db-cat-pill-exercise').press('Enter');
    assert.equal(await page.locator('[data-testid^="db-test-item-"]').count(), 10);
    await search.fill('');
    await page.locator('#db-cat-section-database-mock-test-1').waitFor();
    for (const width of [1440, 375, 360, 390, 768, 1024]) {
      await page.setViewportSize({ width, height: 812 });
      const layouts = await page.locator('[id^="db-cat-section-"]').evaluateAll(sections =>
        sections.map(section => {
          const heading = section.querySelector('.category-header-sticky').getBoundingClientRect();
          const first = section.querySelector('[data-testid^="db-test-item-"]').getBoundingClientRect();
          return { id: section.id, sideBySide: first.left > heading.right, columns: getComputedStyle(section).gridTemplateColumns.split(' ').length };
        })
      );
      assert.equal(layouts.length, 24);
      for (const layout of layouts) {
        assert.equal(layout.sideBySide, width >= 1024, layout.id + ' at ' + width);
        assert.equal(layout.columns, width >= 1024 ? 2 : 1);
      }
    }
    for (const genNum of ['04', '05', '08', '09', '10']) {
      assert.ok(
        (await page.locator(`[data-testid="db-test-item-db-gen912-q${genNum}-r2"]`).innerText()).includes('Bonus'),
        `D9: Gen q${genNum} must display Bonus badge`
      );
    }
    assert.equal(await page.locator('.zc-db-reconstructed-note').count(), 0);
    for (let qn = 11; qn <= 15; qn += 1) {
      assert.ok(
        (await page.locator(`[data-testid="db-test-item-db-quiz12-q${qn}-r2"]`).innerText()).includes('Bonus'),
        `D8: Quiz 12 q${qn} must display Bonus badge`
      );
    }
    assert.equal(await page.locator('#db-cat-section-database-mock-test-1 h2').innerText(), 'Mock Test 1');
    assert.equal(await page.locator('#db-cat-section-database-quiz-5 h2').innerText(), 'Quiz 5 - Basic SELECT');
    assert.equal(await page.locator('#db-cat-section-database-exercise-1 h2').innerText(), 'Exercise 1 - Basic SELECT');
    const phaseEScreenshotDir = process.env.PHASE_E_SCREENSHOT_DIR || '';
    if (phaseEScreenshotDir) {
      mkdirSync(phaseEScreenshotDir, { recursive: true });
    }
    const navMatrix = [
      ...themes.map((t) => ({ theme: t, name: 'desktop-1280', width: 1280, height: 800, pillId: 'exercise', target: 'database-exercise-1' })),
      ...themes.map((t) => ({ theme: t, name: 'mobile-375', width: 375, height: 812, pillId: 'gen', target: 'database-gen-quiz-9-12' })),
    ];
    for (const combo of navMatrix) {
      await page.setViewportSize({ width: combo.width, height: combo.height });
      await page.evaluate((t) => { document.body.className = `theme-${t}`; }, combo.theme);
      await page.click('[data-testid="db-cat-pill-all"]');
      await page.waitForFunction(() => {
        const scrollEl = document.querySelector('.zc-layout-scroll');
        return (scrollEl ? scrollEl.scrollTop : window.scrollY) <= 2;
      }, null, { timeout: 5000 });
      await page.locator(`[data-testid="db-cat-pill-${combo.pillId}"]`).scrollIntoViewIfNeeded();
      await page.click(`[data-testid="db-cat-pill-${combo.pillId}"]`);
      await page.evaluate(() => new Promise((resolve) => {
        const scrollEl = document.querySelector('.zc-layout-scroll');
        const getPos = () => (scrollEl ? scrollEl.scrollTop : window.scrollY);
        let last = getPos();
        let stable = 0;
        let moved = last > 20;
        const timer = setTimeout(resolve, 1600);
        const tick = () => {
          const cur = getPos();
          if (cur > 20) moved = true;
          if (moved && Math.abs(cur - last) < 0.5) {
            stable += 1;
            if (stable >= 3) { clearTimeout(timer); resolve(); return; }
          } else { stable = 0; last = cur; }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }));
      const navAudit = await page.evaluate(({ pillId: targetPillId, target }) => {
        const header = document.querySelector('.zc-command-header, header.global-header, .global-header');
        const nav = document.querySelector('[data-testid="db-tests-category-nav"]');
        const secHeading = document.querySelector(`#db-cat-section-${target} .category-sticky-heading`);
        const hRect = header.getBoundingClientRect();
        const nRect = nav.getBoundingClientRect();
        const sRect = secHeading.getBoundingClientRect();
        return {
          gap: Math.abs(nRect.top - hRect.bottom),
          bg: getComputedStyle(nav).backgroundColor,
          headingTop: sRect.top,
          navBottom: nRect.bottom,
          pageOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          isPillActive: document.querySelector(`[data-testid="db-cat-pill-${targetPillId}"]`).classList.contains('active'),
        };
      }, combo);
      assert.equal(navAudit.pageOverflowX, false, `[${combo.theme}/${combo.name}] Grouped nav page must not overflow horizontally`);
      assert.ok(navAudit.gap <= 2, `[${combo.theme}/${combo.name}] Final pill bar sticky gap (${navAudit.gap}) must be <= 2px`);
      assert.ok(navAudit.bg !== 'transparent' && navAudit.bg !== 'rgba(0, 0, 0, 0)', `[${combo.theme}/${combo.name}] Pill bar bg must be opaque`);
      assert.ok(
        navAudit.headingTop >= navAudit.navBottom - 2 && navAudit.headingTop <= navAudit.navBottom + 32,
        `[${combo.theme}/${combo.name}] ${combo.pillId} heading (${navAudit.headingTop}) must align below pill bar (${navAudit.navBottom})`
      );
      assert.equal(navAudit.isPillActive, true, `[${combo.theme}/${combo.name}] ${combo.pillId} pill must be active`);
      if (phaseEScreenshotDir && (combo.theme === 'midnight' || combo.theme === 'daylight')) {
        await page.screenshot({ path: join(phaseEScreenshotDir, `nav-${combo.name}-${combo.theme}.png`) });
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => { document.body.className = 'theme-midnight'; });
    await page.click('[data-testid="db-cat-pill-all"]');
    await page.waitForFunction(() => {
      const scrollEl = document.querySelector('.zc-layout-scroll');
      return (scrollEl ? scrollEl.scrollTop : window.scrollY) <= 2;
    }, null, { timeout: 5000 });
    assert.equal(await page.locator('[data-testid^="db-test-item-"]').count(), 253, 'Clicking All pill must keep all 253 items');
    await runFixedSurfaceAudit(
      'db-tests-list',
      ['.category-sticky-heading', '.problem-list-title', '.problem-list-desc', '.zc-db-test-badge', '.zc-cs-pill.active'],
      ['.zc-cs-search-box', '.zc-cs-pill']
    );

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => { document.body.className = 'theme-midnight'; });
    // A single malformed success response exercises Retry without suppressing real HTTP errors.
    const catalogCount = () => sqlDbHttpRequests.filter(req => req === 'GET /v1/sql-dbs').length;
    const beforeCatalog = catalogCount();
    await page.route(WORKER_URL + '/v1/sql-dbs', route => route.fulfill({
      status: 200, headers: { 'Access-Control-Allow-Origin': BASE_URL },
      json: { databases: [] },
    }), { times: 1 });
    await page.getByTestId('db-test-item-db-quiz11-q01').click();
    const catalogError = page.getByTestId('sql-catalog-error-card');
    await catalogError.waitFor({ state: 'visible' });
    assert.match(await catalogError.innerText(), /missing the default adventureworks/);
    assert.ok(await page.getByTestId('db-test-run-btn').isDisabled());
    assert.ok(await page.getByTestId('db-test-check-btn').isDisabled());
    await page.getByTestId('sql-catalog-retry-btn').click();
    await page.locator('[data-testid="db-test-run-btn"]:enabled').waitFor({ timeout: 30000 });
    assert.equal(await catalogError.count(), 0);
    assert.equal((await readSqlState()).loadedDbId, 'adventureworks');
    assert.equal(catalogCount() - beforeCatalog, 1, 'Retry makes one real catalog request');
    await page.getByTestId('db-test-back-btn').click();

    await captureMidnight(page, dashDir, [['tests', page.locator('#db-cat-section-database-quiz-11 h2')]]);
    await checkBack(page, themes, join(phaseEScreenshotDir || os.tmpdir(), 'sql-back-' + process.pid), readSqlState);

    // Check both prompt languages and the actual highlighted tie-break in each set.
    for (const [qid, key, condition] of [
      ['db-mock1-q02', 'ListPrice'],
      ['db-test1-q01', 'EmployeeKey'],
      ['db-quiz9-q01', 'ProductID', 'ListPrice > 1000'],
      ['db-gen912-q01-r2', 'ProductID', "Color = 'Red'"],
    ]) {
      await page.getByTestId('db-test-item-' + qid).click();
      const pane = page.getByTestId('db-test-problem-description');
      await pane.waitFor();
      for (const lang of ['vn', 'en']) {
        const prompt = page.getByTestId('db-test-prompt-' + lang);
        if (condition) {
          assert.deepEqual(await prompt.locator('strong code').allTextContents(), [condition, key]);
          assert.doesNotMatch(await prompt.innerText(), /`/);
        } else {
          assert.equal(await prompt.locator('strong code').innerText(), key);
        }
        assert.equal(await prompt.locator('strong:not(.zc-db-lang-tag)').count(), 3);
        if (qid === 'db-test1-q01') assert.equal(await prompt.locator('code.zc-db-table-name').innerText(), 'DimEmployee');
      }
      for (const theme of themes) {
        await page.evaluate(t => { document.body.className = 'theme-' + t; }, theme);
        for (const width of [1280, 360]) {
          await page.setViewportSize({ width, height: 800 });
          await pane.scrollIntoViewIfNeeded();
          await page.evaluate(() => document.fonts.ready.then(() => new Promise(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
          const fits = await pane.evaluate(el => {
            const box = el.getBoundingClientRect();
            return box.width > 0 && box.left >= -1 && box.right <= innerWidth + 1 &&
              document.documentElement.scrollWidth <= innerWidth + 1 &&
              [...el.querySelectorAll('.zc-db-prompt-para')].every(p =>
                p.clientWidth > 0 && p.scrollWidth <= p.clientWidth + 1);
          });
          assert.ok(fits, qid + '/' + theme + '/' + width + ' prompt overflow');
          if (phaseEScreenshotDir) await page.screenshot({
            path: join(phaseEScreenshotDir, `${qid}-${theme}-${width}.png`), animations: 'disabled',
          });
        }
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.evaluate(() => { document.body.className = 'theme-midnight'; });
      // Don't leave the highlight sample while its database is still loading.
      await page.waitForFunction(
        () => document.querySelector('[data-testid="db-test-run-btn"]')?.disabled === false,
        null, { timeout: 30000 }
      );
      await page.getByTestId('db-test-back-btn').click();
      await page.getByTestId('db-test-item-' + qid).waitFor();
    }
    assert.equal(catalogCount() - beforeCatalog, 1, 'Reopening SQL questions must reuse the catalog');
    assert.ok(
      (await page.locator('[data-testid="db-test-item-db-mock1-q01"] .problem-list-action').textContent() || '').includes('Solve'),
      'Final-term active rows must show Solve action parity'
    );
    await page.click('[data-testid="db-test-item-db-mock1-q01"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 15000 });
    assert.equal(await page.locator('.zc-ws-compact-header').count(), 0, 'SqlMockTestWorkspace must hide Dashboard banner');
    assert.equal(await page.locator('[data-testid="db-test-prev-btn"]').isDisabled(), true, 'Final Prev must be disabled on Q1');
    assert.equal(await page.locator('[data-testid="db-test-next-btn"]').isVisible(), true, 'Final Next must be visible');
    assert.equal(await page.locator('[data-testid="db-test-run-btn"]').isVisible(), true, 'Final Run must be visible');
    assert.ok(
      ((await page.locator('[data-testid="db-test-ai-btn"]').getAttribute('class')) || '').includes('button-ai'),
      'Final Ask AI button must use button-ai styling'
    );
    const finalFullBleed = await page.evaluate(() => {
      const header = document.querySelector('.zc-command-header, header.global-header, .global-header');
      const topbar = document.querySelector('[data-testid="db-mock-test-workspace"] .zc-db-test-ws-topbar');
      const leftPane = document.querySelector('[data-testid="db-mock-test-workspace"] .zc-db-test-prompt-pane');
      const hRect = header.getBoundingClientRect();
      const tRect = topbar.getBoundingClientRect();
      const lRect = leftPane.getBoundingClientRect();
      return {
        topbarGap: Math.abs(tRect.top - hRect.bottom),
        topbarLeft: tRect.left,
        topbarRightDiff: Math.abs(tRect.right - window.innerWidth),
        leftTopGap: Math.abs(lRect.top - tRect.bottom),
        leftX: lRect.left,
      };
    });
    assert.ok(finalFullBleed.topbarGap <= 2, `Final topbarGap=${finalFullBleed.topbarGap}`);
    assert.ok(finalFullBleed.topbarLeft <= 2, `Final topbarLeft=${finalFullBleed.topbarLeft}`);
    assert.ok(finalFullBleed.topbarRightDiff <= 2, `Final topbarRightDiff=${finalFullBleed.topbarRightDiff}`);
    assert.ok(finalFullBleed.leftTopGap <= 2, `Final leftTopGap=${finalFullBleed.leftTopGap}`);
    assert.ok(finalFullBleed.leftX <= 2, `Final leftX=${finalFullBleed.leftX}`);
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 45000 });

    // Verify Stage 4a: structured Problem Description, visible Example table, and ZERO answer/Moodle leakage
    const q1Audit = await page.evaluate(() => {
      const desc = document.querySelector('[data-testid="db-test-problem-description"]');
      const descText = desc?.innerText || '';
      const editorText = document.querySelector('[data-testid="db-mock-test-workspace"] .cm-content')?.innerText || '';
      const exampleEl = document.querySelector('[data-testid="db-test-example-1"]');
      return {
        hasPara: Boolean(desc?.querySelector('p.zc-db-prompt-para')),
        hasBullets: Boolean(desc?.querySelector('ul.zc-db-schema-bullets li')),
        hasInlineCode: Boolean(desc?.querySelector('code.zc-db-inline-code')),
        hasExampleRows: (exampleEl?.querySelectorAll('tbody tr').length || 0) >= 1,
        hasMoodleNoise: /Answer:|penalty regime|Passed all tests|Mark 1\.00/i.test(descText),
        leakedSqlInDesc: /\bSELECT\b[\s\S]*\bFROM\b/i.test(descText),
        leakedSqlInEditor: /\bSELECT\b[\s\S]*\bFROM\b/i.test(editorText),
      };
    });
    assert.equal(q1Audit.hasPara, true, 'Mock Test 1 must render structured prompt paragraphs');
    assert.equal(q1Audit.hasBullets, true, 'Mock Test 1 must render structured schema bullets');
    assert.equal(q1Audit.hasInlineCode, true, 'Mock Test 1 must render inline code badges');
    assert.equal(q1Audit.hasExampleRows, true, 'Mock Test 1 must render extracted Example table');
    assert.equal(q1Audit.hasMoodleNoise, false, 'Mock Test 1 prompt must contain zero Moodle noise');
    assert.equal(q1Audit.leakedSqlInDesc, false, 'Mock Test 1 prompt must not leak solution SQL');
    assert.equal(q1Audit.leakedSqlInEditor, false, 'Mock Test 1 initial editor must not leak solution SQL');

    // Verify 10-combo WCAG + overflowX: false on opened Mock Test 1 workspace (including Example table)
    await runFixedSurfaceAudit(
      'db-test-workspace',
      ['.zc-db-problem-title', '.zc-db-prompt-para', '.zc-db-inline-code', '.zc-db-example-box td', '.zc-db-test-pill.is-primary'],
      ['.zc-db-example-box', '.zc-db-test-pill']
    );

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => { document.body.className = 'theme-midnight'; });

    // P0f Final: Run SQL -> topbar & left pane must stay locked; Ask AI & Cheatsheet must not be clipped
    await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
    await page.keyboard.press(SELECT_ALL_KEY);
    await page.keyboard.type('SELECT TOP 2 ProductID, Name FROM SalesLT.Product ORDER BY ProductID ASC;');
    await page.click('[data-testid="db-test-run-btn"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"] table tbody tr', { timeout: 15000 });
    const finalAfterRun = await page.evaluate(() => {
      const header = document.querySelector('.zc-command-header, header.global-header, .global-header');
      const topbar = document.querySelector('[data-testid="db-mock-test-workspace"] .zc-db-test-ws-topbar');
      const leftPane = document.querySelector('[data-testid="db-mock-test-workspace"] .zc-db-test-prompt-pane');
      return {
        topbarGap: Math.abs(topbar.getBoundingClientRect().top - header.getBoundingClientRect().bottom),
        leftTopGap: Math.abs(leftPane.getBoundingClientRect().top - topbar.getBoundingClientRect().bottom),
      };
    });
    assert.ok(finalAfterRun.topbarGap <= 2 && finalAfterRun.leftTopGap <= 2, 'Final topbar & left pane must not shift after Run');

    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 5000 });
    const finalAiRect = await page.locator('[data-testid="db-test-ai-panel"]').evaluate((el) => el.getBoundingClientRect());
    assert.ok(finalAiRect.top >= -2 && finalAiRect.bottom <= 802 && finalAiRect.left >= -2 && finalAiRect.right <= 1282, 'Final Ask AI drawer must fit in viewport');
    await page.click('[data-testid="db-test-ai-btn"]');

    await page.click('[data-testid="db-test-cheatsheet-btn"]');
    await page.waitForSelector('[data-testid="db-test-cheatsheet-modal"]', { timeout: 5000 });
    const finalCsRect = await page.locator('[data-testid="db-test-cheatsheet-modal"] .zc-midterm-modal-card').evaluate((el) => el.getBoundingClientRect());
    assert.ok(finalCsRect.top >= -2 && finalCsRect.bottom <= 802 && finalCsRect.left >= -2 && finalCsRect.right <= 1282, 'Final Cheatsheet modal must fit in viewport');
    await page.click('[data-testid="db-test-cheatsheet-modal"] button[aria-label="Close Cheatsheet"]');

    // H3: Track lazy mockTest1Answers chunk requests & verify 0 -> 1 -> 3 unlock, Reset/reload persistence, and Q2 independence
    const answerChunkRequests = [];
    const quiz5AnswerChunkRequests = [];
    const exercise1AnswerChunkRequests = [];
    const exercise3AnswerChunkRequests = [];
    const midtermKeyChunkRequests = [];
    page.on('request', (req) => {
      if (/finalExercisesAnswers(?:\.js|-)/i.test(req.url())) {
        exercise1AnswerChunkRequests.push(req.url());
      }
      if (/exercise3Answers(?:\.js|-)/i.test(req.url())) {
        exercise3AnswerChunkRequests.push(req.url());
      }
      if (/mockTest1Answers/i.test(req.url())) {
        answerChunkRequests.push(req.url());
      }
      if (/quiz5Answers(?:\.js|-)/i.test(req.url())) {
        quiz5AnswerChunkRequests.push(req.url());
      }
      if (/midtermQuizKeys(?:\.js|-)/i.test(req.url())) {
        midtermKeyChunkRequests.push(req.url());
      }
    });
    assert.equal(await page.locator('[data-testid="db-test-hint-box"]').count(), 0, 'H3: 0 failed checks must hide Hint block');
    assert.equal(await page.locator('[data-testid="db-test-reveal-answer-btn"]').count(), 0, 'H3: 0 failed checks must hide Show Answer button');

    // Empty-editor Check -> English error message without incrementing failedChecks
    await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
    await page.keyboard.press(SELECT_ALL_KEY);
    await page.keyboard.press('Backspace');
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 10000 });
    const emptyCheckVerdict = ((await page.locator('[data-testid="db-test-check-verdict"]').textContent()) || '').trim();
    assert.ok(
      emptyCheckVerdict.includes('NOT MATCHED - Please enter a SQL query before checking.'),
      `Mock Test empty Check verdict must be English: ${emptyCheckVerdict}`
    );
    assert.equal(await page.locator('[data-testid="db-test-hint-box"]').count(), 0, 'H3: empty Check must not unlock Hint');
    assert.equal(await page.locator('[data-testid="db-test-reveal-answer-btn"]').count(), 0, 'H3: empty Check must not unlock Show answer');

    // Failed Check #1 -> Hint unlocks, Answer button still hidden
    await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
    await page.keyboard.press(SELECT_ALL_KEY);
    await page.keyboard.type('SELECT 1 AS WrongCol;');
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 15000 });
    await page.waitForSelector('[data-testid="db-test-hint-box"]', { timeout: 5000 });
    assert.equal(await page.locator('[data-testid="db-test-reveal-answer-btn"]').count(), 0, 'H3: 1 failed check must keep Show Answer hidden');
    await page.click('[data-testid="db-test-hint-toggle"]');
    await page.waitForSelector('[data-testid="db-test-hint-body"]', { timeout: 5000 });
    const q1HintText = ((await page.locator('[data-testid="db-test-hint-body"]').textContent()) || '').trim();
    assert.ok(q1HintText.includes('Last failed Check:'), `Mock Test hint must use English Last failed Check label: ${q1HintText}`);

    // Failed Check #2 & #3 -> Show Answer unlocks
    await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
    await page.keyboard.press(SELECT_ALL_KEY);
    await page.keyboard.type('SELECT 2 AS WrongCol;');
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 15000 });
    assert.equal(await page.locator('[data-testid="db-test-reveal-answer-btn"]').count(), 0, 'H3: 2 failed checks must keep Show Answer hidden');

    await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
    await page.keyboard.press(SELECT_ALL_KEY);
    await page.keyboard.type('SELECT 3 AS WrongCol;');
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 15000 });
    await page.waitForSelector('[data-testid="db-test-reveal-answer-btn"]', { timeout: 5000 });

    // Pre-click zero-leak: DOM & network have NOT loaded answer chunk
    assert.equal(answerChunkRequests.length, 0, 'H3: Answer chunk must not be requested before user clicks Show Answer');
    const preClickDomText = await page.locator('[data-testid="db-mock-test-workspace"]').innerText();
    assert.equal(preClickDomText.includes("Color = 'Red' AND ListPrice > 1000"), false, 'H3: DOM must not contain answer SQL before click');

    // PL6 K1: Show answer sits inside sticky Problem Description header and stays visible in viewport both scrolled and at top (scrollTop = 0)
    const k1HeaderGeomScrolled = await page.evaluate(() => {
      const pane = document.querySelector('.zc-db-test-prompt-pane');
      const header = document.querySelector('.zc-db-problem-section-header');
      const title = document.querySelector('.zc-db-problem-section-title');
      const btn = document.querySelector('[data-testid="db-test-reveal-answer-btn"]');
      const pRect = pane.getBoundingClientRect();
      const tRect = title.getBoundingClientRect();
      const bRect = btn.getBoundingClientRect();
      return {
        inHeader: Boolean(header?.contains(btn)),
        inPaneViewport: bRect.top >= pRect.top - 1 && bRect.bottom <= pRect.bottom + 1 && bRect.right <= pRect.right + 1,
        noTitleOverlap: bRect.left >= tRect.right - 1,
        btnText: (btn?.innerText || '').trim(),
      };
    });
    assert.equal(k1HeaderGeomScrolled.inHeader, true, 'PL6 K1: Show answer button must sit inside sticky Problem Description header');
    assert.equal(k1HeaderGeomScrolled.inPaneViewport, true, 'PL6 K1: Sticky Show answer button must stay inside prompt pane viewport when scrolled');
    assert.equal(k1HeaderGeomScrolled.noTitleOverlap, true, 'PL6 K1: Show answer button must not overlap Problem Description title');
    assert.equal(k1HeaderGeomScrolled.btnText, 'Show answer', 'Mock Test reveal button must say Show answer');

    await page.evaluate(() => {
      const pane = document.querySelector('.zc-db-test-prompt-pane');
      if (pane) pane.scrollTop = 0;
    });
    const k1HeaderGeomTop = await page.evaluate(() => {
      const pane = document.querySelector('.zc-db-test-prompt-pane');
      const btn = document.querySelector('[data-testid="db-test-reveal-answer-btn"]');
      const pRect = pane.getBoundingClientRect();
      const bRect = btn.getBoundingClientRect();
      return {
        scrollTop: pane.scrollTop,
        inPaneViewport: bRect.top >= pRect.top - 1 && bRect.bottom <= pRect.bottom + 1 && bRect.right <= pRect.right + 1,
      };
    });
    assert.equal(k1HeaderGeomTop.scrollTop, 0);
    assert.equal(k1HeaderGeomTop.inPaneViewport, true, 'PL6 K1: Show answer button must be visible at top without scrolling');

    // Click Show Answer -> chunk loads, read-only SQL box renders, Compare with answer diff bar renders, editor & Solved untouched
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="db-test-answer-box"]', { timeout: 10000 });
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 5000 });
    assert.equal(
      ((await page.locator('[data-testid="db-test-reveal-answer-btn"]').innerText()) || '').trim(),
      'Hide answer',
      'Mock Test reveal button must say Hide answer when open'
    );
    assert.ok(answerChunkRequests.length >= 1, 'H3: Clicking Show Answer must request lazy answer chunk');
    const q1ReferenceSql = mockTest1RefFixture['db-mock1-q01'];
    const expectedQ1Diff = computeLineDiff('SELECT 3 AS WrongCol;', q1ReferenceSql);
    assert.ok(
      ((await page.locator('[data-testid="ai-fix-review-bar"] .zc-ai-review-title').innerText()) || '').includes('Compare with answer'),
      'PL6 K1: Diff bar must use Compare with answer title'
    );
    assert.equal(
      ((await page.locator('[data-testid="ai-fix-review-bar"] .zc-ai-stat-add').innerText()) || '').trim(),
      `+${expectedQ1Diff.stats.added}`
    );
    assert.equal(
      ((await page.locator('[data-testid="ai-fix-review-bar"] .zc-ai-stat-rem').innerText()) || '').trim(),
      `-${expectedQ1Diff.stats.removed}`
    );
    assert.equal(await page.locator('[data-testid="ai-fix-destructive-warning"]').count(), 0, 'PL6 K1: Answer diff must not show Large rewrite warning');
    const answerCodeText = await page.locator('[data-testid="db-test-answer-box"] code').textContent();
    assert.equal(
      answerCodeText,
      q1ReferenceSql,
      'H3: Revealed Q1 answer <code> must match fixture 1-to-1 including whitespace and newlines'
    );

    // PL6 K1 visual check across all 6 themes on desktop (1280x800) & mobile (390x844) + GD7 screenshots
    const gd7ScreenshotDir = process.env.GD7_SCREENSHOT_DIR || '';
    if (gd7ScreenshotDir) {
      mkdirSync(gd7ScreenshotDir, { recursive: true });
    }
    const k1VisualCombos = [
      ...themes.map((t) => ({ theme: t, name: 'desktop-1280', width: 1280, height: 800 })),
      ...themes.map((t) => ({ theme: t, name: 'mobile-390', width: 390, height: 844 })),
    ];
    for (const combo of k1VisualCombos) {
      await page.setViewportSize({ width: combo.width, height: combo.height });
      await page.evaluate((t) => { document.body.className = `theme-${t}`; }, combo.theme);
      await page.waitForTimeout(80);
      const k1VisualAudit = await page.evaluate(() => {
        const hdr = document.querySelector('.zc-db-problem-section-header');
        const titleEl = document.querySelector('.zc-db-problem-section-title');
        const btnEl = document.querySelector('[data-testid="db-test-reveal-answer-btn"]');
        const hRect = hdr.getBoundingClientRect();
        const tRect = titleEl.getBoundingClientRect();
        const bRect = btnEl.getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          noOverlap: bRect.left >= tRect.right - 1,
          btnFitsHeader: bRect.right <= hRect.right + 2 && bRect.bottom <= hRect.bottom + 2,
        };
      });
      assert.equal(k1VisualAudit.overflowX, false, `PL6 K1 [${combo.theme}/${combo.name}] must not overflow horizontally`);
      assert.equal(k1VisualAudit.noOverlap, true, `PL6 K1 [${combo.theme}/${combo.name}] Show answer button must not overlap title`);
      assert.equal(k1VisualAudit.btnFitsHeader, true, `PL6 K1 [${combo.theme}/${combo.name}] Show answer button must stay inside header`);
      if (gd7ScreenshotDir && (combo.theme === 'midnight' || combo.theme === 'daylight')) {
        await page.screenshot({ path: join(gd7ScreenshotDir, `k1-${combo.name}-${combo.theme}.png`) });
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => { document.body.className = 'theme-midnight'; });

    await page.click('[data-testid="db-test-copy-answer-btn"]');
    const copiedAnswer = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(copiedAnswer, q1ReferenceSql, 'H3: Copy answer button must copy exact Q1 SQL');
    const editorAfterReveal = await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').innerText();
    assert.ok(editorAfterReveal.includes('SELECT 3 AS WrongCol;'), 'H3: Revealing/copying answer must not overwrite editor');
    assert.equal(await page.locator('[data-testid="db-test-solved-badge"]').count(), 0, 'H3: Revealing/copying answer must not mark Solved');

    // PL6 K1: Reject closes diff bar & keeps editor byte-for-byte
    await page.click('[data-testid="ai-fix-reject"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { state: 'detached', timeout: 5000 });
    assert.equal((await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').innerText()).trim(), 'SELECT 3 AS WrongCol;', 'PL6 K1: Reject keeps editor unchanged');

    // PL6 K1: Reopen -> switch to Q2 clears diff -> back to Q1 -> Accept puts answer into editor without Solved
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="db-test-answer-box"]', { state: 'detached', timeout: 5000 });
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 5000 });
    await page.click('[data-testid="db-test-next-btn"]');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-testid="ai-fix-review-bar"]').count(), 0, 'PL6 K1: Switching question clears Q1 diff');
    assert.equal(await page.locator('[data-testid="db-test-hint-box"]').count(), 0, 'H3: Q2 counter must be independent from Q1');
    assert.equal(await page.locator('[data-testid="db-test-reveal-answer-btn"]').count(), 0, 'H3: Q2 Show Answer must stay hidden');
    await page.click('[data-testid="db-test-prev-btn"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 30000 });
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 5000 });
    await page.click('[data-testid="ai-fix-accept"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { state: 'detached', timeout: 5000 });
    const q1AcceptedText = await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').innerText();
    assert.ok(q1AcceptedText.includes("Color = 'Red'") && q1AcceptedText.includes('ListPrice > 1000'), 'PL6 K1: Accept puts Q1 answer into editor');
    assert.equal(await page.locator('[data-testid="db-test-solved-badge"]').count(), 0, 'PL6 K1: Accept alone must not mark Solved');
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass', { timeout: 15000 });
    await page.waitForSelector('[data-testid="db-test-solved-badge"]', { timeout: 5000 });
    // PL6 K1: After Accept, panel already reports matching SQL; toggling Hide -> Show answer again shows notice & no diff bar
    await page.waitForSelector('[data-testid="db-test-answer-matches"]', { timeout: 5000 });
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="db-test-answer-box"]', { state: 'detached', timeout: 5000 });
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="db-test-answer-matches"]', { timeout: 5000 });
    assert.ok(
      ((await page.locator('[data-testid="db-test-answer-matches"]').innerText()) || '').includes('Your SQL already matches the answer'),
      'PL6 K1: Already matching SQL must display English match notice'
    );
    assert.equal(await page.locator('[data-testid="ai-fix-review-bar"]').count(), 0, 'PL6 K1: Already matching SQL must not show diff bar');

    // Edit draft + Reset + reload -> counter remains unlocked; Q2 remains independent (0)
    await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
    await page.keyboard.press(SELECT_ALL_KEY);
    await page.keyboard.type('SELECT 999 AS TempDraft;');
    await page.click('[data-testid="db-test-reset-btn"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 30000 });
    await page.waitForSelector('[data-testid="db-test-hint-box"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="db-test-reveal-answer-btn"]', { timeout: 5000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="db-test-item-db-mock1-q01"]', { timeout: 15000 });
    await page.click('[data-testid="db-test-item-db-mock1-q01"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 15000 });
    await page.waitForSelector('[data-testid="db-test-hint-box"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="db-test-reveal-answer-btn"]', { timeout: 5000 });
    assert.equal(await page.locator('[data-testid="db-test-solved-badge"]').count(), 1, 'Solved Q1 persists across reload');

    // A fresh isolated browser has no shared auth or IndexedDB. Restore from Firestore.
    await page.locator('.zc-progress-sync[data-sync="synced"]').waitFor({ timeout: 30000 });
    const second = await browser.newContext({ viewport: { width: 375, height: 812 } });
    try {
      await second.route('**/*', route => LOOPBACK_HOSTS.has(new URL(route.request().url()).hostname)
        ? route.continue() : route.abort('blockedbyclient'));
      const other = await second.newPage();
      other.setDefaultTimeout(20000);
      await other.goto(BASE_URL + '/auth');
      await other.fill('input[type="email"]', USER_BLUE_2.email);
      await other.click('button[type="submit"]');
      await other.fill('input[type="password"]', PASSWORD);
      await other.click('button[type="submit"]');
      await other.getByTestId('home-course-card-database').waitFor();
      await other.goto(BASE_URL + getDestinationUrl('database', 'final', 'tests'));
      await other.getByTestId('db-test-item-db-mock1-q01').click();
      await other.getByTestId('db-test-solved-badge').waitFor();
      await other.getByTestId('db-test-reveal-answer-btn').waitFor();
      await other.locator('.zc-progress-sync[data-sync="synced"]').waitFor();
      await second.setOffline(true);
      await other.locator('.zc-progress-sync[data-sync="offline"]').waitFor();
      const editor = other.locator('[data-testid="db-mock-test-workspace"] .cm-content');
      await editor.click();
      await other.keyboard.press(SELECT_ALL_KEY);
      await other.keyboard.type('SELECT 42 AS offline_smoke;');
      await other.waitForFunction(async () => {
        const database = await new Promise((resolve, reject) => {
          const req = indexedDB.open('zerocoder_progress_v1');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const rows = await new Promise((resolve, reject) => {
          const req = database.transaction('fields').objectStore('fields').getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        database.close();
        return rows.some(r => r.pending && r.key === 'd_db-mock1-q01' && r.value.includes('offline_smoke;'));
      });
      await second.setOffline(false);
      await other.locator('.zc-progress-sync[data-sync="synced"]').waitFor({ timeout: 30000 });
      await page.bringToFront();
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.waitForFunction(() => document.querySelector('[data-testid="db-mock-test-workspace"] .cm-content')
        ?.textContent.includes('offline_smoke;'));
    } finally {
      await second.close();
    }

    // Upgrade from 94d477a on a slow disk: the cloud draft arrives before the old store.
    const upgraded = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      await upgraded.route('**/*', route => LOOPBACK_HOSTS.has(new URL(route.request().url()).hostname)
        ? route.continue() : route.abort('blockedbyclient'));
      const old = await upgraded.newPage();
      old.setDefaultTimeout(20000);
      await old.goto(BASE_URL + '/auth');
      await old.fill('input[type="email"]', USER_BLUE_2.email);
      await old.click('button[type="submit"]');
      await old.fill('input[type="password"]', PASSWORD);
      await old.click('button[type="submit"]');
      await old.getByTestId('home-course-card-database').waitFor();
      await old.evaluate(({ name, store, uid }) => new Promise((resolve, reject) => {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(store, { keyPath: 'uid' });
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction(store, 'readwrite');
          tx.objectStore(store).put({ uid, draftsByQuestion: { 'db-mock1-q01': 'SELECT 1 AS old_store;' },
            solvedByQuestion: {}, flaggedByQuestion: {}, failedChecksByQuestion: {}, updatedAt: 1 });
          tx.oncomplete = () => { req.result.close(); resolve(); };
          tx.onabort = () => reject(tx.error);
        };
      }), { name: SQL_MOCK_TEST_DB_NAME, store: SQL_MOCK_TEST_STORE, uid: USER_BLUE_2.uid });
      await old.addInitScript(name => {
        const open = indexedDB.open.bind(indexedDB);
        IDBFactory.prototype.open = (...args) => {
          if (args[0] !== name) return open(...args);
          const slow = {};
          setTimeout(() => {
            const req = open(...args);
            for (const type of ['onsuccess', 'onerror', 'onupgradeneeded']) {
              req[type] = event => { slow.result = req.readyState === 'done' && !req.error ? req.result : undefined; slow.error = req.error; slow[type]?.(event); };
            }
          }, 1000);
          return slow;
        };
      }, SQL_MOCK_TEST_DB_NAME);
      const download = old.getByRole('button', { name: 'Download conflicting drafts' });
      for (let visit = 0; visit < 2; visit += 1) {
        await old.goto(BASE_URL + getDestinationUrl('database', 'final', 'tests'));
        await old.getByTestId('db-test-item-db-mock1-q01').click();
        await old.waitForFunction(() => document.querySelector('[data-testid="db-mock-test-workspace"] .cm-content')
          ?.textContent.includes('offline_smoke;'));
        await download.waitFor();
        await old.waitForTimeout(1500);
        const saved = old.waitForEvent('download');
        await download.click();
        const copies = JSON.parse(readFileSync(await (await saved).path(), 'utf8'));
        assert.deepEqual(copies.map(c => [c.originalKey, c.value]), [['d_db-mock1-q01', '"SELECT 1 AS old_store;"']]);
      }
      console.log('[E2E] Upgrade conflict copy PASS (slow old store, reopened once)');
    } finally {
      await upgraded.close();
    }

    // Verify Q15 shows Claude-authored reference answer verbatim after 3 failed Checks, Copy works, editor & Solved unchanged
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-mock1-q15"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-mock1-q15"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 30000 });
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
      await page.keyboard.press(SELECT_ALL_KEY);
      await page.keyboard.press('Backspace');
      await page.keyboard.insertText(`SELECT ${attempt} AS BadQ15;`);
      await page.click('[data-testid="db-test-check-btn"]');
      await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 15000 });
    }
    await page.waitForSelector('[data-testid="db-test-reveal-answer-btn"]', { timeout: 5000 });
    assert.equal(((await page.locator('[data-testid="db-test-reveal-answer-btn"]').innerText()) || '').trim(), 'Show answer', 'Q15 button must say Show answer');
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="db-test-answer-box"]', { timeout: 10000 });
    assert.equal(((await page.locator('[data-testid="db-test-reveal-answer-btn"]').innerText()) || '').trim(), 'Hide answer', 'Q15 button must say Hide answer when open');
    const q15AnswerCodeText = await page.locator('[data-testid="db-test-answer-box"] code').textContent();
    assert.strictEqual(
      q15AnswerCodeText,
      MOCK_TEST_1_Q15_EXPECTED_SQL,
      'H3 (Phụ lục 5 Phần A): Revealed Q15 answer <code> must match Section 2 SQL verbatim'
    );
    await page.click('[data-testid="db-test-copy-answer-btn"]');
    const copiedQ15Answer = await page.evaluate(() => navigator.clipboard.readText());
    assert.strictEqual(copiedQ15Answer, MOCK_TEST_1_Q15_EXPECTED_SQL, 'H3: Copy Q15 answer button must copy exact Q15 SQL');
    const q15EditorAfterReveal = await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').innerText();
    assert.ok(q15EditorAfterReveal.includes('SELECT 3 AS BadQ15;'), 'H3: Revealing/copying Q15 answer must not overwrite editor');
    assert.equal(await page.locator('[data-testid="db-test-solved-badge"]').count(), 0, 'H3: Revealing/copying Q15 answer must not mark Solved');

    // Exercise 1 pilot: a single Check grades both SQL parts, and Run remains exploratory.
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-ex1-q07-v2"]', { timeout: 10000 });
    assert.match(await page.locator('[data-testid="db-tests-solved-badge"]').innerText(), /\/ 253 Solved/);
    const openPilotQuestion = async (id) => {
      console.log('[E2E] Opening pilot question', id);
      const item = page.getByTestId(`db-test-item-${id}`);
      // Position the row away from the sticky category bar before a real pointer click.
      await item.evaluate(row => row.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await item.click();
      await page.waitForSelector('[data-testid="db-test-check-btn"]:enabled', { timeout: 45000 });
      const state = await readSqlState();
      assert.equal(state.qid, id, 'Check must belong to the requested pilot question');
      if (/^db-ex[123]-/.test(id)) {
        for (const lang of id.startsWith('db-ex2-') ? ['vn'] : ['vn', 'en']) {
          const prompt = page.getByTestId('db-test-prompt-' + lang);
          assert.ok(await prompt.locator('code').count(), id);
          assert.ok(await prompt.locator('strong:not(.zc-db-lang-tag)').count(), id);
        }
      }
    };
    const setPilotSql = async (sql) => {
      await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
      await page.keyboard.press(SELECT_ALL_KEY);
      await page.keyboard.press('Backspace');
      await page.keyboard.insertText(sql);
    };
    const pilotVerdict = page.getByTestId('db-test-check-verdict');
    const pilotCheck = page.getByTestId('db-test-check-btn');
    const pilotSolved = page.getByTestId('db-test-solved-badge');
    const pilotHint = page.getByTestId('db-test-hint-box');
    const pilotReveal = page.getByTestId('db-test-reveal-answer-btn');
    const shippingDetails = finalExercisesRefFixture['db-ex1-q07'];
    const shippingSummary = "SELECT CASE WHEN ShipDate IS NULL THEN 'Awaiting Shipment' ELSE 'Shipped' END AS ShippingStatus, COUNT(*) AS OrderCount FROM SalesLT.SalesOrderHeader GROUP BY CASE WHEN ShipDate IS NULL THEN 'Awaiting Shipment' ELSE 'Shipped' END;";
    const completeShipping = `${shippingDetails}\n${shippingSummary}`;
    const originalPilotViewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await openPilotQuestion('db-ex1-q07-v2');
    assert.match(await page.getByTestId('db-test-discussion-note').innerText(), /Solved chỉ xác nhận phần SQL/);
    assert.equal(await pilotHint.count(), 0);
    assert.equal(await pilotReveal.count(), 0);
    await setPilotSql(completeShipping);
    await page.getByTestId('db-test-run-btn').click();
    await page.getByRole('tab', { name: 'Results (2)' }).waitFor();
    assert.equal(await pilotVerdict.count(), 0);
    assert.equal(await pilotSolved.count(), 0);

    await setPilotSql(shippingSummary);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail');
    assert.match(await pilotVerdict.innerText(), /Expected 2 result sets, but received 1/);
    await pilotHint.waitFor();
    assert.equal(await pilotReveal.count(), 0);

    await setPilotSql(`${shippingDetails}\n${shippingSummary.replace('COUNT(*)', 'COUNT(ShipDate)')}`);
    await pilotCheck.click();
    await page.waitForFunction(() => document.querySelector('[data-testid="db-test-check-verdict"]')?.textContent.includes('Result 2:'));
    assert.equal(await pilotSolved.count(), 0);
    assert.equal(await pilotReveal.count(), 0);

    await setPilotSql(`${shippingSummary}\n${shippingDetails}`);
    await pilotCheck.click();
    await page.waitForFunction(() => document.querySelector('[data-testid="db-test-check-verdict"]')?.textContent.includes('Result 1:'));
    await pilotReveal.waitFor();

    await setPilotSql(completeShipping);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
    await pilotSolved.waitFor();
    assert.match(await pilotSolved.innerText(), /SQL Solved/);
    assert.match(await page.getByTestId('db-test-discussion-note').innerText(), /discussion is ungraded/);
    assert.equal(exercise1AnswerChunkRequests.length, 0, 'Run and Check must not download reference SQL');

    await page.setViewportSize(originalPilotViewport);
    await page.getByTestId('db-test-back-btn').click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('db-test-item-db-ex1-q07-v2').waitFor();
    await openPilotQuestion('db-ex1-q07-v2');
    await pilotSolved.waitFor();
    await pilotReveal.waitFor();
    await page.getByTestId('db-test-back-btn').click();
    await openPilotQuestion('db-ex1-q01');
    await setPilotSql(finalExercisesRefFixture['db-ex1-q01']);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
    await pilotSolved.waitFor();

    // Exercise 2 Q30 uses the actual DW2020 dataset and full grading on a mobile viewport.
    await page.getByTestId('db-test-back-btn').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await openPilotQuestion('db-ex2-q30');
    const rfmSql = EXERCISE_2_ANSWERS['db-ex2-q30'];
    await setPilotSql(rfmSql);
    await page.getByTestId('db-test-run-btn').click();
    await page.waitForFunction(() =>
      document.querySelector('.zc-sql-resultset-meta')?.innerText.includes('1000 rows')
      && document.querySelector('.zc-sql-resultset-meta')?.innerText.includes('truncated')
    );
    assert.equal(await pilotSolved.count(), 0, 'Exploratory Run must not set Solved');

    const mobileBenchmarkFailures = [];
    const benchmarkMobileCheck = async (label, rows) => {
      const mobileSession = await context.newCDPSession(page);
      const timings = [];
      try {
        await mobileSession.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        for (let attempt = 0; attempt < 3; attempt += 1) {
          await page.evaluate(() => {
            const benchmark = { start: 0, rendered: 0, longestTask: 0 };
            const button = document.querySelector('[data-testid="db-test-check-btn"]');
            const observer = new PerformanceObserver((entries) => {
              for (const entry of entries.getEntries()) {
                if (entry.startTime >= benchmark.start) benchmark.longestTask = Math.max(benchmark.longestTask, entry.duration);
              }
            });
            const verdictObserver = new MutationObserver(() => {
              if (benchmark.start && document.querySelector('[data-testid="db-test-check-verdict"].is-pass')) {
                requestAnimationFrame(() => requestAnimationFrame(() => { benchmark.rendered = performance.now(); }));
                verdictObserver.disconnect();
              }
            });
            button.addEventListener('click', () => {
              benchmark.start = performance.now();
              observer.observe({ entryTypes: ['longtask'] });
              verdictObserver.observe(document.querySelector('[data-testid="db-mock-test-workspace"]'), {
                childList: true, subtree: true,
              });
            }, { once: true, capture: true });
            window.mobileCheckBenchmark = { benchmark, observer };
          });
          await pilotCheck.click();
          await page.waitForFunction(() => window.mobileCheckBenchmark.benchmark.rendered > 0, null, { timeout: 15000 });
          timings.push(await page.evaluate(() => {
            const { benchmark, observer } = window.mobileCheckBenchmark;
            observer.disconnect();
            delete window.mobileCheckBenchmark;
            return { checkMs: Math.round(benchmark.rendered - benchmark.start), longestTaskMs: benchmark.longestTask };
          }));
          assert.match(await page.locator('.zc-sql-resultset-meta').innerText(), new RegExp(`${rows} rows.*showing first 100 rows`));
          assert.equal(await page.locator('.zc-sql-resultset tbody tr').count(), 100);
          await pilotSolved.waitFor();
        }
      } finally {
        await mobileSession.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        await mobileSession.detach();
      }
      console.log(`[E2E] ${label} mobile Check:`, JSON.stringify({ viewport: '390x844', cpuThrottle: 4, rows, timings }));
      for (const timing of timings) {
        if (timing.checkMs > 3000 || timing.longestTaskMs > 250) mobileBenchmarkFailures.push({ label, ...timing });
      }
    };
    await benchmarkMobileCheck('Exercise 2 Q30', 6865);

    const rfmBody = rfmSql.replace(/\s+ORDER BY Monetary DESC, Recency ASC, CustomerKey;$/, '');
    await setPilotSql(`WITH Scores AS (${rfmBody})
SELECT * FROM Scores UNION ALL SELECT * FROM Scores WHERE CustomerKey = (SELECT MIN(CustomerKey) FROM Scores)
ORDER BY Monetary DESC, Recency ASC, CustomerKey;`);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail');
    assert.match(await pilotVerdict.innerText(), /got 6866 row\(s\), expected 6865/);
    await page.setViewportSize(originalPilotViewport);

    // Lecture 10 uses a separate catalog and the same full-result grading path.
    await page.getByTestId('db-test-back-btn').click();
    await page.getByTestId('db-cat-pill-exercise').click();
    await openPilotQuestion('db-lec10-q05');
    assert.match(await page.getByTestId('db-test-prompt-en').innerText(), /NULL.*round up.*ProductKey/s);
    await setPilotSql(LECTURE_10_EXERCISE_ANSWERS['db-lec10-q05']);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
    assert.equal(await page.locator('.zc-sql-resultset tbody tr').count(), 40);
    await page.getByTestId('db-test-back-btn').click();

    await page.setViewportSize({ width: 390, height: 844 });
    await openPilotQuestion('db-lec10-q11');
    await setPilotSql(LECTURE_10_EXERCISE_ANSWERS['db-lec10-q11']);
    await page.getByTestId('db-test-run-btn').click();
    await page.waitForFunction(() =>
      document.querySelector('.zc-sql-resultset-meta')?.innerText.includes('1000 rows')
      && document.querySelector('.zc-sql-resultset-meta')?.innerText.includes('truncated')
    );
    assert.match(await page.locator('.zc-sql-resultset-meta').innerText(), /showing first 100 rows/);
    assert.equal(await page.locator('.zc-sql-resultset tbody tr').count(), 100);
    assert.equal(await pilotSolved.count(), 0);
    await benchmarkMobileCheck('Lecture 10 Q11', 4949);
    await page.setViewportSize(originalPilotViewport);

    // Lecture 11 grades the outer join and the approved Promotion variant.
    await page.getByTestId('db-test-back-btn').click();
    await page.getByTestId('db-cat-pill-exercise').click();
    await openPilotQuestion('db-lec11-q03');
    const customersWithOrders = LECTURE_11_EXERCISE_ANSWERS['db-lec11-q03'];
    await setPilotSql(customersWithOrders.replace('LEFT JOIN', 'INNER JOIN'));
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail');
    await setPilotSql(customersWithOrders);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
    await pilotSolved.waitFor();
    assert.match(await page.locator('.zc-sql-resultset-meta').innerText(), /847 rows/);
    await page.getByTestId('db-test-back-btn').click();

    await page.setViewportSize({ width: 390, height: 844 });
    await openPilotQuestion('db-lec11-q10');
    await setPilotSql(LECTURE_11_EXERCISE_ANSWERS['db-lec11-q10']);
    await page.getByTestId('db-test-run-btn').click();
    await page.waitForFunction(() =>
      document.querySelector('.zc-sql-resultset-meta')?.innerText.includes('1000 rows')
      && document.querySelector('.zc-sql-resultset-meta')?.innerText.includes('truncated')
    );
    assert.equal(await pilotSolved.count(), 0);
    await benchmarkMobileCheck('Lecture 11 order bands', 1662);
    const bandPrompts = ['en', 'vn'].map(lang => {
      const prompt = page.getByTestId('db-test-prompt-' + lang);
      return ['lecture11-q10-' + lang, prompt];
    });
    for (const [, prompt] of bandPrompts) assert.match(await prompt.innerText(), /10-19, 20-29, 30-39/);
    await captureMidnight(page, dashDir, bandPrompts);
    await page.getByTestId('db-test-back-btn').click();
    await openPilotQuestion('db-lec11-q06');
    const promotion = LECTURE_11_EXERCISE_ANSWERS['db-lec11-q06'];
    assert.match(await page.getByTestId('db-test-prompt-vn').innerText(), /đề gốc dùng Marketing nhưng trả 0 dòng trên DW2019 gốc/);
    await setPilotSql(promotion.replace("= 'Promotion'", "= 'Marketing'"));
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail');
    assert.match(await pilotVerdict.innerText(), /got 0 row\(s\), expected 3515/);
    assert.equal(await pilotSolved.count(), 0);
    await setPilotSql(promotion);
    await benchmarkMobileCheck('Lecture 11 Promotion + Bikes', 3515);
    await page.setViewportSize(originalPilotViewport);

    // Lecture 12 checks percent selection on LT and ranked results on DW2019.
    await page.getByTestId('db-test-back-btn').click();
    await page.getByTestId('db-cat-pill-exercise').click();
    await openPilotQuestion('db-lec12-q02');
    for (const lang of ['vn', 'en']) {
      const prompt = page.getByTestId('db-test-prompt-' + lang);
      assert.equal(await prompt.locator('strong code').textContent(), 'ProductID');
      assert.equal(await prompt.locator('strong:not(.zc-db-lang-tag)').count(), 3);
    }
    if (phaseEScreenshotDir) await page.screenshot({ path: join(phaseEScreenshotDir, 'lecture12-q02.png') });
    assert.match(await page.getByTestId('db-test-prompt-vn').innerText(), /NULL.*làm tròn lên.*ProductID/s);
    await setPilotSql(LECTURE_12_EXERCISE_ANSWERS['db-lec12-q02']);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
    assert.equal(await page.locator('.zc-sql-resultset tbody tr').count(), 20);
    await page.getByTestId('db-test-back-btn').click();

    await openPilotQuestion('db-lec12-q12');
    const topCities = LECTURE_12_EXERCISE_ANSWERS['db-lec12-q12'];
    await setPilotSql(topCities.replace('SalesAmountRankCountry <= 5', 'SalesAmountRankCountry <= 4'));
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail');
    await setPilotSql(topCities);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
    assert.equal(await page.locator('.zc-sql-resultset tbody tr').count(), 133);
    await page.getByTestId('db-test-back-btn').click();

    await page.setViewportSize({ width: 390, height: 844 });
    await openPilotQuestion('db-lec12-q07');
    await setPilotSql(LECTURE_12_EXERCISE_ANSWERS['db-lec12-q07']);
    await page.getByTestId('db-test-run-btn').click();
    await page.waitForFunction(() =>
      document.querySelector('.zc-sql-resultset-meta')?.innerText.includes('1000 rows')
      && document.querySelector('.zc-sql-resultset-meta')?.innerText.includes('truncated')
    );
    await benchmarkMobileCheck('Lecture 12 customer orders', 3523);
    await page.setViewportSize(originalPilotViewport);

    // Test 2: every question highlights its prompt, rejects an empty result and passes Check in the browser.
    const test2Emphasis = [0, 1, 1, 0, 1, 0, 2, 3, 3, 3, 3];
    for (const [i, [qid, sql]] of Object.entries(TEST_2_ANSWERS).entries()) {
      await page.setViewportSize(i % 2 ? { width: 390, height: 844 } : originalPilotViewport);
      await page.getByTestId('db-test-back-btn').click();
      await openPilotQuestion(qid);
      for (const lang of ['vn', 'en']) {
        const prompt = page.getByTestId('db-test-prompt-' + lang);
        assert.ok(await prompt.locator('code').count() > 0, qid + ' code spans');
        assert.equal(await prompt.locator('strong:not(.zc-db-lang-tag)').count(), test2Emphasis[i], qid + ' emphasis');
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, qid + ' overflow');
      await setPilotSql('SELECT 1 AS WrongColumn;');
      await pilotCheck.click();
      await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail');
      assert.equal(await pilotSolved.count(), 0, qid);
      if (phaseEScreenshotDir) await page.screenshot({ path: join(phaseEScreenshotDir, qid + '-fail.png') });
      await setPilotSql(sql);
      await pilotCheck.click();
      await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
      await pilotSolved.waitFor();
      if (phaseEScreenshotDir) await page.screenshot({ path: join(phaseEScreenshotDir, qid + '-pass.png') });
    }
    await page.setViewportSize(originalPilotViewport);
    const freshTab = await page.context().newPage();
    try {
      await freshTab.goto(BASE_URL + getDestinationUrl('database', 'final', 'tests'));
      await freshTab.waitForFunction(() => document.querySelectorAll(
        '#db-cat-section-database-test-2 .problem-list-icon svg[stroke="var(--accent-primary)"]').length === 11,
      null, { timeout: 15000 });
    } finally {
      await freshTab.close();
    }
    console.log('[E2E] Test 2 PASS (11 questions, highlight, wrong and correct Check, solved in a fresh tab)');

    // Exercise 3: local Run/USE, rollup answer unlock, and the two-part fixed-date exercise.
    await page.getByTestId('db-test-back-btn').click();
    await openPilotQuestion('db-ex3-q03');
    await setPilotSql('USE [AdventureWorksDW2019]\nGO\nSELECT TOP 2 ProductKey, EnglishProductName FROM dbo.DimProduct ORDER BY ProductKey ASC;');
    await page.getByTestId('db-test-run-btn').click();
    await page.waitForSelector('.zc-sql-resultset tbody tr');
    assert.equal(await page.locator('.zc-sql-resultset tbody tr').count(), 2);
    assert.equal(await pilotHint.count(), 0);
    assert.equal(await pilotReveal.count(), 0);
    assert.equal(exercise3AnswerChunkRequests.length, 0);
    await page.getByTestId('db-test-back-btn').click();

    await openPilotQuestion('db-ex3-q06');
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await setPilotSql(`SELECT ${attempt} AS WrongRollup${attempt};`);
      await pilotCheck.click();
      await page.waitForFunction((n) => document.querySelector('[data-testid="db-test-check-verdict"]')
        ?.textContent.includes(`WrongRollup${n}`), attempt);
      await pilotHint.waitFor();
      assert.equal(await pilotReveal.count(), attempt === 3 ? 1 : 0);
    }
    assert.equal(exercise3AnswerChunkRequests.length, 0, 'Check failures must not prefetch Exercise 3 answers');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('db-test-item-db-ex3-q06').waitFor();
    await openPilotQuestion('db-ex3-q06');
    await pilotReveal.waitFor();
    await pilotReveal.click();
    await page.getByTestId('db-test-answer-box').waitFor();
    await page.getByTestId('ai-fix-review-bar').waitFor();
    assert.match(await page.locator('.zc-ai-review-title').innerText(), /Compare with answer/);
    await page.getByTestId('ai-fix-reject').click();
    assert.ok(exercise3AnswerChunkRequests.length > 0);
    const rollup = EXERCISE_3_ANSWERS['db-ex3-q06'];
    assert.equal(await page.getByTestId('db-test-answer-box').locator('code').textContent(), rollup);
    assert.match(rollup, /SQL Server[\s\S]+ROLLUP/);
    assert.match(await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').innerText(), /WrongRollup3/);
    await page.getByTestId('db-test-copy-answer-btn').click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), rollup);
    assert.equal(await pilotSolved.count(), 0);
    await setPilotSql(rollup);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
    await pilotSolved.waitFor();
    assert.equal(await page.locator('.zc-sql-resultset tbody tr').count(), 65);
    await page.getByTestId('db-test-back-btn').click();

    await page.setViewportSize({ width: 390, height: 844 });
    await openPilotQuestion('db-ex3-q11');
    await setPilotSql(EXERCISE_3_ANSWERS['db-ex3-q11']);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
    assert.match(await page.locator('.zc-sql-resultset-meta').innerText(), /1059 rows.*showing first 100 rows/);
    await page.getByTestId('db-test-back-btn').click();
    await openPilotQuestion('db-ex3-q12-v2');
    const twoParts = EXERCISE_3_ANSWERS['db-ex3-q12-v2'];
    assert.match(await page.getByTestId('db-test-prompt-en').innerText(), /2025-06-08/);
    await setPilotSql(twoParts.split(';')[0] + ';');
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail');
    assert.match(await pilotVerdict.innerText(), /Expected 2 result sets, but received 1/);
    assert.equal(await pilotSolved.count(), 0);
    await setPilotSql(twoParts);
    await pilotCheck.click();
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass');
    await pilotSolved.waitFor();
    await page.getByRole('tab', { name: 'Results (2)' }).waitFor();
    await page.setViewportSize(originalPilotViewport);

    // B.2: Bài 15 shows the full VIP condition, with VI/EN on separate lines
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-ex2-q15"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-ex2-q15"]');
    await page.waitForSelector('[data-testid="db-test-prompt-vn"]', { timeout: 10000 });
    const ex15PromptText = await page.locator('[data-testid="db-test-prompt-vn"]').innerText();
    assert.ok(ex15PromptText.replace(/\s+/g, ' ').includes('trên 10.000 và mua ít nhất 3 đơn hàng'), 'B.2: Bài 15 must show the full VIP condition');
    assert.ok(/\nEN: /.test(ex15PromptText) && /\nYêu cầu \/ Requirements\n/.test(ex15PromptText), 'B.2: Bài 15 sections and VI/EN must render on separate lines');

    // B.3: Bài 27 runs its reference answer on AdventureWorksDW2020 and returns rows; (a)/(b) on separate lines
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-ex2-q27"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-ex2-q27"]');
    await page.waitForSelector('[data-testid="db-test-problem-description"]', { timeout: 10000 });
    assert.ok((await page.locator('[data-testid="db-test-problem-description"]').innerText()).includes('adventureworksdw2020'), 'B.3: Bài 27 must target adventureworksdw2020');
    assert.ok(/\n\(b\) /.test(await page.locator('[data-testid="db-test-prompt-vn"]').innerText()), 'B.2: Bài 27 sub-item (b) must render on its own line');
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 60000 });
    await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
    await page.keyboard.press(SELECT_ALL_KEY);
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText(finalExercisesRefFixture['db-ex2-q27']);
    await page.click('[data-testid="db-test-run-btn"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"] table tbody tr', { timeout: 30000 });
    assert.ok(await page.locator('[data-testid="db-mock-test-workspace"] table tbody tr').count() >= 1, 'B.3: Bài 27 answer must return rows on DW2020');
    assert.equal(await page.locator('[data-testid="db-mock-test-workspace"] .zc-sql-msg.is-error').count(), 0, 'B.3: Bài 27 run must not error');
    await page.click('[data-testid="db-test-reset-btn"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 30000 });
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-quiz5-q01"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-quiz5-q01"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 30000 });

    assert.equal(await page.locator('[data-testid="db-test-hint-box"]').count(), 0, 'H3: Quiz 5 Q1 must hide Hint at 0 failed checks');
    assert.equal(await page.locator('[data-testid="db-test-reveal-answer-btn"]').count(), 0, 'H3: Quiz 5 Q1 must hide Show Answer at 0 failed checks');
    assert.equal(await page.locator('[data-testid="db-test-solved-badge"]').count(), 0, 'H3: Quiz 5 Q1 starts unsolved');

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
      await page.keyboard.press(SELECT_ALL_KEY);
      await page.keyboard.press('Backspace');
      await page.keyboard.insertText(`SELECT ${attempt} AS BadQuiz5;`);
      await page.click('[data-testid="db-test-check-btn"]');
      await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 15000 });
    }
    await page.waitForSelector('[data-testid="db-test-reveal-answer-btn"]', { timeout: 5000 });
    assert.equal(quiz5AnswerChunkRequests.length, 0, 'H3 (Phụ lục 5 Phần A): quiz5Answers chunk must NOT be requested after 3rd failed Check before clicking Show Answer');
    assert.equal(((await page.locator('[data-testid="db-test-reveal-answer-btn"]').innerText()) || '').trim(), 'Show answer', 'Quiz 5 button must say Show answer');

    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="db-test-answer-box"]', { timeout: 10000 });
    assert.equal(((await page.locator('[data-testid="db-test-reveal-answer-btn"]').innerText()) || '').trim(), 'Hide answer', 'Quiz 5 button must say Hide answer when open');
    assert.ok(quiz5AnswerChunkRequests.length >= 1, 'H3 (Phụ lục 5 Phần A): clicking Show Answer on Quiz 5 must request lazy quiz5Answers chunk');

    const quiz5Q1Expected = quiz5RefFixture.referenceSqlByQuestionId['db-quiz5-q01'];
    const quiz5AnswerCodeText = await page.locator('[data-testid="db-test-answer-box"] code').textContent();
    assert.strictEqual(
      quiz5AnswerCodeText,
      quiz5Q1Expected,
      'H3 (Phụ lục 5 Phần A): Revealed Quiz 5 Q1 answer <code> must match fixture verbatim'
    );
    await page.click('[data-testid="db-test-copy-answer-btn"]');
    const copiedQuiz5Answer = await page.evaluate(() => navigator.clipboard.readText());
    assert.strictEqual(copiedQuiz5Answer, quiz5Q1Expected, 'H3: Copy Quiz 5 Q1 answer button must copy exact fixture SQL');
    const quiz5EditorAfterReveal = await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').innerText();
    assert.ok(quiz5EditorAfterReveal.includes('SELECT 3 AS BadQuiz5;'), 'H3: Revealing/copying Quiz 5 answer must not overwrite editor');
    assert.equal(await page.locator('[data-testid="db-test-solved-badge"]').count(), 0, 'H3: Revealing/copying unsolved Quiz 5 answer must not mark Solved');

    await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
    await page.keyboard.press(SELECT_ALL_KEY);
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText(quiz5Q1Expected);
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass', { timeout: 15000 });
    await page.waitForSelector('[data-testid="db-test-solved-badge"]', { timeout: 5000 });

    // Already Solved: toggling/revealing/copying answer keeps Solved badge intact
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="db-test-answer-box"]', { state: 'detached', timeout: 5000 });
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="db-test-answer-box"]', { timeout: 5000 });
    await page.click('[data-testid="db-test-copy-answer-btn"]');
    assert.equal(await page.locator('[data-testid="db-test-solved-badge"]').count(), 1, 'H3: Revealing/copying answer on Solved Quiz 5 question must preserve Solved badge');

    // Phase A: switching questions while answer module is loading must not show old question answer on new question
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="db-test-item-db-ex3-q01-v2"]', { timeout: 15000 });
    await page.click('[data-testid="db-test-item-db-ex3-q01-v2"]');
    await pilotCheck.waitFor();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await setPilotSql(`SELECT ${attempt} AS WrongEmployee${attempt};`);
      await pilotCheck.click();
      await page.waitForFunction((n) => document.querySelector('[data-testid="db-test-check-verdict"]')
        ?.textContent.includes(`WrongEmployee${n}`), attempt);
    }
    await pilotReveal.waitFor();
    let markAnswerReqSeen;
    const answerReqSeen = new Promise((resolve) => { markAnswerReqSeen = resolve; });
    let releaseAnswerReq;
    const answerReqGate = new Promise((resolve) => { releaseAnswerReq = resolve; });
    await page.route('**/exercise3Answers*', async (route) => {
      markAnswerReqSeen();
      await answerReqGate;
      await route.continue();
    });
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await answerReqSeen;
    await page.click('[data-testid="db-test-next-btn"]');
    await page.waitForFunction(
      () => document.body.innerText.includes('Practical Problem 2'),
      null,
      { timeout: 5000 }
    );
    releaseAnswerReq();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-testid="db-test-answer-box"]').count(), 0, 'Phase A: stale answer must not appear after switching question mid-load');
    assert.equal(await pilotReveal.count(), 0, 'A fresh graded question must keep its answer locked');
    await page.unroute('**/exercise3Answers*');

    // Phase B: Quiz 10 3x wrong Check -> English message + Show answer reveals exact Quiz 10 Q1 SQL
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-quiz10-q01"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-quiz10-q01"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 30000 });
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
      await page.keyboard.press(SELECT_ALL_KEY);
      await page.keyboard.press('Backspace');
      await page.keyboard.insertText(`SELECT ${attempt} AS BadQuiz10;`);
      await page.click('[data-testid="db-test-check-btn"]');
      await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 15000 });
    }
    const q10VerdictText = (await page.locator('[data-testid="db-test-check-verdict"]').innerText()).trim();
    assert.match(q10VerdictText, /Result does not match|Check failed|Output differs|Column/i, 'Phase B: Quiz 10 Check message must be in English');
    await page.waitForSelector('[data-testid="db-test-reveal-answer-btn"]', { timeout: 5000 });
    assert.equal(((await page.locator('[data-testid="db-test-reveal-answer-btn"]').innerText()) || '').trim(), 'Show answer');
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="db-test-answer-box"] code', { timeout: 10000 });
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 5000 });
    assert.ok(
      ((await page.locator('[data-testid="ai-fix-review-bar"] .zc-ai-review-title').innerText()) || '').includes('Compare with answer'),
      'PL6 K1: Quiz 10 diff bar must show Compare with answer'
    );
    const q10RevealedSql = await page.locator('[data-testid="db-test-answer-box"] code').textContent();
    assert.ok(q10RevealedSql.includes('ORDER BY soh.SalesOrderID, sod.OrderQty, p.Name, sod.SalesOrderDetailID'), 'Phase B: Quiz 10 Q1 answer must show tie-safe SQL');
    await page.click('[data-testid="db-test-reveal-answer-btn"]');

    // Phase C: Quiz 12 no warning + Bonus badge inside workspace + PL6 K1 3x wrong Show answer + diff on Bonus question
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-quiz12-q11-r2"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-quiz12-q11-r2"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 30000 });
    assert.equal(await page.locator('.zc-db-reconstructed-note').count(), 0);
    assert.ok(
      (await page.locator('[data-testid="db-test-problem-description"] .zc-db-test-badge.is-bonus').innerText()).includes('Bonus'),
      'D8: Quiz 12 q11 workspace must display Bonus badge'
    );
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
      await page.keyboard.press(SELECT_ALL_KEY);
      await page.keyboard.press('Backspace');
      await page.keyboard.insertText(`SELECT ${attempt} AS BadBonusQ12;`);
      await page.click('[data-testid="db-test-check-btn"]');
      await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 15000 });
    }
    await page.waitForSelector('[data-testid="db-test-reveal-answer-btn"]', { timeout: 5000 });
    await page.click('[data-testid="db-test-reveal-answer-btn"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 5000 });
    assert.strictEqual(
      await page.locator('[data-testid="db-test-answer-box"] code').textContent(),
      quiz12RefFixture.referenceSqlByQuestionId['db-quiz12-q11-r2'],
      'PL6 K1 regression: Quiz 12 Bonus q11 Show answer + diff must match fixture SQL'
    );
    await page.click('[data-testid="db-test-reveal-answer-btn"]');

    // Phase D: Solving/flagging Quiz 12 Bonus q11 must not affect the Gen Bonus question (db-gen912-q08-r2)
    await page.click('[data-testid="db-test-flag-btn"]');
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-gen912-q08-r2"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-gen912-q08-r2"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    assert.equal(await page.locator('[data-testid="db-test-solved-badge"]').count(), 0, 'D9: Gen question must remain unsolved');
    assert.equal(await page.locator('[data-testid="db-test-flag-btn"].is-flagged').count(), 0, 'D9: Gen question must remain unflagged');
    assert.equal(await page.locator('[data-testid="db-test-reveal-answer-btn"]').count(), 0, 'D9: Gen question failed-check count must start at 0');

    // Phase E: verify Run + Check PASS and 3x wrong -> Show answer across Quiz 9, 10, 11, 12, and Gen
    const phaseESamples = [
      { qid: 'db-test1-q09', rows: 10, hint: 'FactInternetSales', sql: test1RefFixture.referenceSqlByQuestionId['db-test1-q09'], alreadyFailed3: false },
      { qid: 'db-test1-q10', rows: 847, hint: 'SalesOrderHeader', sql: test1RefFixture.referenceSqlByQuestionId['db-test1-q10'], alreadyFailed3: false },
      { qid: 'db-quiz9-q01', sql: quiz9to11RefFixture.referenceSqlByQuestionId['db-quiz9-q01'], alreadyFailed3: false },
      { qid: 'db-quiz10-q01', sql: quiz9to11RefFixture.referenceSqlByQuestionId['db-quiz10-q01'], alreadyFailed3: true },
      { qid: 'db-quiz11-q01', sql: quiz9to11RefFixture.referenceSqlByQuestionId['db-quiz11-q01'], alreadyFailed3: false },
      { qid: 'db-quiz12-q01', sql: quiz12RefFixture.referenceSqlByQuestionId['db-quiz12-q01'], alreadyFailed3: false },
      { qid: 'db-gen912-q01-r2', sql: gen9to12RefFixture.referenceSqlByQuestionId['db-gen912-q01-r2'], alreadyFailed3: false },
      { qid: 'db-gen912-2-q02-r2', sql: gen2RefFixture.referenceSqlByQuestionId['db-gen912-2-q02-r2'], alreadyFailed3: false },
    ];
    // The editor caption is static. Log the question target and the DB actually
    // reported by the workspace separately, including when Run times out.
    const phaseEDatabases = new Map(
      ['test1', 'quiz9', 'quiz10', 'quiz11', 'quiz12', 'genQuiz9to12', 'genQuiz9to12_2'].flatMap(name => {
        const file = new URL(`../../src/data/database/${name}.json`, import.meta.url);
        return JSON.parse(readFileSync(file, 'utf8')).questions.map(q => [q.id, q.databaseId]);
      })
    );
    for (const sample of phaseESamples) {
      await page.click('[data-testid="db-test-back-btn"]');
      await page.waitForSelector(`[data-testid="db-test-item-${sample.qid}"]`, { timeout: 10000 });
      await page.click(`[data-testid="db-test-item-${sample.qid}"]`);
      await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
      const target = { qid: sample.qid, targetDb: phaseEDatabases.get(sample.qid) ?? null };
      console.log('[E2E] Phase E waiting for Run', JSON.stringify(target));
      try {
        await page.waitForFunction(() => document.querySelector('[data-testid="db-test-run-btn"]')?.disabled === false, null, { timeout: 30000 });
      } finally {
        const state = await readSqlState();
        console.log('[E2E] Phase E Run state', JSON.stringify({ ...target, ...state }));
      }
      if (sample.hint) {
        assert.equal(await page.getByTestId('db-test-hint-box').count(), 0);
        assert.equal(await page.getByTestId('db-test-reveal-answer-btn').count(), 0);
        assert.equal(await page.getByTestId('db-test-solved-badge').count(), 0);
      }
      if (!sample.alreadyFailed3) {
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
          await page.keyboard.press(SELECT_ALL_KEY);
          await page.keyboard.press('Backspace');
          await page.keyboard.insertText(`SELECT ${attempt} AS BadPhaseE;`);
          await page.click('[data-testid="db-test-check-btn"]');
          await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 15000 });
          if (sample.hint && attempt < 3) {
            if (attempt === 1) {
              await page.getByTestId('db-test-hint-toggle').click();
              const hint = await page.getByTestId('db-test-hint-body').innerText();
              assert.ok(hint.includes(sample.hint) && !hint.includes(sample.sql));
            }
            assert.equal(await page.getByTestId('db-test-reveal-answer-btn').count(), 0);
          }
        }
        const failText = (await page.locator('[data-testid="db-test-check-verdict"]').innerText()).trim();
        assert.match(failText, /Result does not match|Check failed|Output differs|Column|Row/i, `Phase E: ${sample.qid} fail verdict must be English`);
        await page.waitForSelector('[data-testid="db-test-reveal-answer-btn"]', { timeout: 5000 });
        await page.click('[data-testid="db-test-reveal-answer-btn"]');
        await page.waitForSelector('[data-testid="db-test-answer-box"] code', { timeout: 10000 });
        const revealedSql = await page.locator('[data-testid="db-test-answer-box"] code').textContent();
        if (sample.hint) assert.equal(await page.getByTestId('db-test-solved-badge').count(), 0);
        assert.strictEqual(revealedSql, sample.sql, `Phase E: ${sample.qid} Show answer must match reference SQL`);
        await page.click('[data-testid="db-test-reveal-answer-btn"]');
      }
      await page.locator('[data-testid="db-mock-test-workspace"] .cm-content').click();
      await page.keyboard.press(SELECT_ALL_KEY);
      await page.keyboard.press('Backspace');
      await page.keyboard.insertText(sample.sql);
      await page.click('[data-testid="db-test-run-btn"]');
      if (sample.rows) {
        const results = page.locator('.zc-sql-results-body .zc-sql-resultset tbody tr');
        await results.nth(sample.rows - 1).waitFor({ state: 'attached', timeout: 15000 });
        assert.equal(await results.count(), sample.rows);
      } else {
        await page.waitForSelector('[data-testid="db-mock-test-workspace"] table tbody tr', { timeout: 15000 });
      }
      assert.equal(await page.locator('[data-testid="db-mock-test-workspace"] .zc-sql-msg.is-error').count(), 0, `Phase E: ${sample.qid} Run must not error`);
      await page.click('[data-testid="db-test-check-btn"]');
      await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass', { timeout: 15000 });
      await page.waitForSelector('[data-testid="db-test-solved-badge"]', { timeout: 5000 });
    }

    // Re-open both datasets after a real reload to verify persisted progress and drafts.
    await page.reload({ waitUntil: 'domcontentloaded' });
    for (const sample of phaseESamples.filter(item => item.hint)) {
      await page.getByTestId('db-test-item-' + sample.qid).click();
      await page.getByTestId('db-test-solved-badge').waitFor();
      await page.getByTestId('db-test-reveal-answer-btn').waitFor();
      const lines = await page.locator('[data-testid="db-mock-test-workspace"] .cm-content .cm-line').allTextContents();
      assert.equal(lines.join('\n').trim(), sample.sql.trim());
      await page.getByTestId('db-test-back-btn').click();
    }

    // Verify Mid-term -> Tests renders 1 summary card per Quiz (B4) with zero notice/Hỗ trợ & zero pill bar
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'tests')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="workspace-database-mid-tests"]', { timeout: 15000 });
    await page.waitForSelector('[data-testid="database-tests-view"]', { timeout: 10000 });
    assert.equal(await page.locator('.zc-db-test-disclaimer, .zc-db-test-notice').count(), 0, 'Mid-term Tests must have 0 notice/disclaimer banner');
    assert.equal((await page.locator('[data-testid="workspace-database-mid-tests"]').first().innerText()).includes('Hỗ trợ'), false, 'Mid-term must not contain Hỗ trợ');
    assert.equal(await page.locator('[data-testid="db-tests-category-nav"]').count(), 0, 'Mid-term summary list must omit pill bar');
    assert.equal(await page.locator('[data-testid^="db-test-item-db-quiz"]').count(), 0, 'Mid-term must not expand individual questions on outer Tests list');
    assert.equal(await page.locator('[data-testid^="db-quiz-card-"]').count(), 4, 'Mid-term must render exactly 4 Quiz summary cards');
    assert.equal(await page.locator('[data-testid="db-quiz-progress-database-quiz-1"]').innerText(), '0 / 10 Solved');
    assert.equal(await page.locator('[data-testid="db-quiz-progress-database-quiz-2"]').innerText(), '0 / 10 Solved');
    assert.equal(await page.locator('[data-testid="db-quiz-progress-database-quiz-3"]').innerText(), '0 / 20 Solved');
    assert.equal(await page.locator('[data-testid="db-quiz-progress-database-quiz-7"]').innerText(), '0 / 7 Solved');
    // Phụ lục 5 Phần B (B.5): denominators identical to before Phần B (Quiz 3 = 20, Mid-term total = 47)
    assert.equal((await page.locator('[data-testid="db-tests-solved-badge"]').innerText()).trim(), '0 / 47 Solved', 'B.5: Mid-term Solved denominator stays 47');
    assert.ok(
      (await page.locator('[data-testid="db-quiz-card-database-quiz-3"]').innerText()).includes('22 câu hỏi (20 câu chấm điểm, 2 câu không chấm điểm)'),
      'B.5: Quiz 3 card must describe 20 graded + 2 not-graded questions'
    );
    assert.ok((await page.locator('[data-testid="db-quiz-card-database-quiz-7"]').innerText()).includes('Solve'), 'Mid-term Quiz card must show Solve action');

    // Phụ lục 5C Lượt 1 control assertion: db-quiz1-q02 (graded text question without custom hint) keeps original default hint
    await page.click('[data-testid="db-quiz-card-database-quiz-1"]');
    await page.waitForSelector('[data-testid="db-midterm-quiz-workspace"]', { timeout: 10000 });
    await page.click('[data-testid="midterm-jump-btn-2"]');
    await page.locator('[data-testid="quiz-text-input-db-quiz1-q02"]').click();
    await page.click('[data-testid="midterm-hint-toggle"]');
    await page.waitForSelector('[data-testid="midterm-hint-body"]', { timeout: 5000 });
    const quiz1Q02Hint = ((await page.locator('[data-testid="midterm-hint-body"]').textContent()) || '').trim();
    assert.strictEqual(
      quiz1Q02Hint,
      'Nhập từ khóa hoặc biểu thức chính xác, không dư khoảng trắng thừa.',
      'Phụ lục 5C Lượt 1 control: db-quiz1-q02 graded text question must keep original default hint'
    );
    console.log('[E2E] Phụ lục 5C Lượt 1 control db-quiz1-q02 hint: PASS');
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-quiz-card-database-quiz-7"]', { timeout: 10000 });

    // Quiz 7 continuous render via B4 card: verify P0f full-bleed 0px gap, B7 Terminal icon, 7 cards, Check, Flag sync & Reset
    await page.click('[data-testid="db-quiz-card-database-quiz-7"]');
    await page.waitForSelector('[data-testid="db-midterm-quiz-workspace"]', { timeout: 10000 });
    await page.waitForSelector('[data-testid="midterm-progress-card"]', { timeout: 5000 });
    assert.equal(await page.locator('[data-testid="midterm-ask-ai-btn"] [data-testid="terminal-node-ai-icon"]').count(), 1, 'Midterm Ask AI button must use Terminal (>_) icon');
    assert.equal(await page.locator('.zc-ws-compact-header').count(), 0, 'MidtermQuizWorkspace must hide Dashboard banner');
    assert.equal(await page.locator('[data-testid="db-midterm-quiz-workspace"] button:has-text("Run")').count(), 0, 'MidtermQuizWorkspace must not have Run button');
    assert.equal(await page.locator('[data-testid="midterm-prev-quiz-btn"]').isVisible(), true);
    const midFullBleed = await page.evaluate(() => {
      const header = document.querySelector('.zc-command-header, header.global-header, .global-header');
      const topbar = document.querySelector('[data-testid="db-midterm-quiz-workspace"] .zc-db-test-ws-topbar');
      const leftPane = document.querySelector('[data-testid="midterm-problem-pane"]');
      const hRect = header.getBoundingClientRect();
      const tRect = topbar.getBoundingClientRect();
      const lRect = leftPane.getBoundingClientRect();
      return {
        topbarGap: Math.abs(tRect.top - hRect.bottom),
        topbarLeft: tRect.left,
        topbarRightDiff: Math.abs(tRect.right - window.innerWidth),
        leftTopGap: Math.abs(lRect.top - tRect.bottom),
        leftX: lRect.left,
        leftRatio: lRect.width / window.innerWidth,
      };
    });
    assert.ok(midFullBleed.topbarGap <= 2, `Midterm topbarGap=${midFullBleed.topbarGap}`);
    assert.ok(midFullBleed.topbarLeft <= 2, `Midterm topbarLeft=${midFullBleed.topbarLeft}`);
    assert.ok(midFullBleed.topbarRightDiff <= 2, `Midterm topbarRightDiff=${midFullBleed.topbarRightDiff}`);
    assert.ok(midFullBleed.leftTopGap <= 2, `Midterm leftTopGap=${midFullBleed.leftTopGap}`);
    assert.ok(midFullBleed.leftX <= 2, `Midterm leftX=${midFullBleed.leftX}`);
    assert.ok(midFullBleed.leftRatio <= 0.36, `Midterm leftRatio=${midFullBleed.leftRatio.toFixed(2)} must be <= 0.36`);
    assert.equal(await page.locator('[data-testid^="midterm-jump-btn-"]').count(), 7, 'Quiz 7 must show 7 jump pills');
    assert.equal(await page.locator('[data-testid^="midterm-question-card-db-quiz7-"]').count(), 7, 'Quiz 7 must render all 7 cards continuously');
    assert.equal(await page.locator('[data-testid="db-test-back-btn"]').getAttribute('aria-label'), 'Back to tests');
    assert.equal(await page.locator('button:has-text("Nộp & Chấm")').count(), 0, 'Must have 0 Nộp & Chấm buttons');
    assert.equal(await page.locator('[data-testid="midterm-next-quiz-btn"]').isDisabled(), true, 'Next quiz must be disabled on last quiz');
    assert.equal(await page.locator('[data-testid^="midterm-verdict-"]').count(), 0, 'Verdict/explanation must not leak before Check');
    assert.equal(await page.locator('[data-testid="midterm-test-results"]').count(), 0, 'Left sidebar Test Results must remain hidden before Check');
    const q7StemCheck = await page.locator('[data-testid="midterm-question-prompt-db-quiz7-q01"]').evaluate((el) => ({
      textLen: (el.textContent || '').trim().length,
      offsetHeight: el.offsetHeight,
    }));
    assert.ok(q7StemCheck.textLen > 0 && q7StemCheck.offsetHeight > 0, `Quiz 7 Q1 stem must be visible: ${JSON.stringify(q7StemCheck)}`);

    await page.click('[data-testid="midterm-jump-btn-5"]');
    const firstOrderItem = page.locator('[data-testid="quiz-ordering-list"] [data-testid^="ordering-item-"]').first();
    const secondOrderItem = page.locator('[data-testid="quiz-ordering-list"] [data-testid^="ordering-item-"]').nth(1);
    const secondTestId = await secondOrderItem.getAttribute('data-testid');
    const secondId = secondTestId.replace('ordering-item-', '');
    await page.click(`[data-testid="ordering-up-${secondId}"]`);
    await firstOrderItem.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(midtermKeyChunkRequests.length, 0, 'B.5: midtermQuizKeys must not be requested before the first Midterm Check');
    await page.click('[data-testid="midterm-check-btn"]');
    await page.waitForSelector('[data-testid="midterm-verdict-db-quiz7-q05"].is-fail', { timeout: 5000 });
    assert.ok(midtermKeyChunkRequests.length >= 1, 'B.5: clicking Midterm Check must lazy-load midtermQuizKeys');
    await page.waitForSelector('[data-testid="midterm-test-results"]', { timeout: 5000 });
    assert.ok(
      ((await page.locator('[data-testid="midterm-results-score"]').textContent()) || '').includes('0 / 7'),
      'Left sidebar Test Results score must show 0 / 7'
    );
    assert.equal(
      (await page.locator('[data-testid="midterm-results-status-badge"]').textContent())?.trim(),
      'Needs Review',
      'Left sidebar Test Results status must show Needs Review'
    );
    const breakdownText = (await page.locator('[data-testid="midterm-results-breakdown"]').textContent()) || '';
    assert.ok(breakdownText.includes('Correct: 0') && breakdownText.includes('Incorrect: 1') && breakdownText.includes('Unanswered: 6'), `Unexpected Test Results breakdown: ${breakdownText}`);
    assert.equal(await page.locator('[data-testid="midterm-unanswered-db-quiz7-q01"]').isVisible(), true, 'Unanswered Q1 must show Unanswered');
    assert.equal(((await page.locator('[data-testid="midterm-unanswered-db-quiz7-q01"]').textContent()) || '').trim(), 'Unanswered');
    assert.equal(((await page.locator('[data-testid="midterm-verdict-db-quiz7-q01"] .zc-midterm-verdict-title').textContent()) || '').trim(), 'Unanswered');
    assert.equal(
      ((await page.locator('[data-testid="midterm-question-card-db-quiz7-q05"] .zc-midterm-status-tag.is-fail').textContent()) || '').trim(),
      'Incorrect'
    );
    const q7Q5Verdict = (await page.locator('[data-testid="midterm-verdict-db-quiz7-q05"]').innerText()) || '';
    assert.ok(
      q7Q5Verdict.includes('The step order does not match the expected answer.') &&
        q7Q5Verdict.includes('Correct answer:') &&
        q7Q5Verdict.includes('Explanation:'),
      `Quiz 7 Q5 verdict must show English reason, Correct answer:, and Explanation:: ${q7Q5Verdict}`
    );
    const q7StatusTags = await page.locator('.zc-midterm-status-tag').allInnerTexts();
    for (const tag of q7StatusTags) {
      assert.ok(/^(Correct|Incorrect|Unanswered)$/.test(tag.trim()), `Unexpected Mid-term status tag: ${tag}`);
    }

    // Card Flag syncs with topbar Flag, and Reset clears verdicts + Test Results while keeping Flagged
    await page.click('[data-testid="midterm-card-flag-db-quiz7-q05"]');
    assert.equal(await page.locator('[data-testid="midterm-topbar-flag-btn"]').getAttribute('aria-pressed'), 'true');
    await page.click('[data-testid="midterm-topbar-reset-btn"]');
    assert.equal(await page.locator('[data-testid^="midterm-verdict-"]').count(), 0, 'Reset must clear verdicts');
    assert.equal(await page.locator('[data-testid="midterm-test-results"]').count(), 0, 'Topbar Reset must hide left sidebar Test Results');
    assert.equal(await page.locator('[data-testid="midterm-topbar-flag-btn"]').getAttribute('aria-pressed'), 'true', 'Reset must preserve Flagged');

    // Re-check and verify Test Results Reset All button also clears verdicts & hides Test Results
    await page.click('[data-testid="midterm-check-btn"]');
    await page.waitForSelector('[data-testid="midterm-test-results"]', { timeout: 5000 });
    await page.click('[data-testid="midterm-results-reset-btn"]');
    assert.equal(await page.locator('[data-testid^="midterm-verdict-"]').count(), 0, 'Test Results Reset All must clear verdicts');
    assert.equal(await page.locator('[data-testid="midterm-test-results"]').count(), 0, 'Test Results Reset All must hide left sidebar Test Results');
    assert.equal(await page.locator('[data-testid="midterm-topbar-flag-btn"]').getAttribute('aria-pressed'), 'true', 'Test Results Reset All must preserve Flagged');

    // Prev quiz navigates from Quiz 7 -> Quiz 3 (where Q1..Q22 stems, option italics, Q15 SVG & Q17 Matching live)
    await page.click('[data-testid="midterm-prev-quiz-btn"]');
    await page.waitForSelector('[data-testid="midterm-question-card-db-quiz3-q15"]', { timeout: 10000 });
    const q3Audit = await page.evaluate(() => {
      const q1Prompt = document.querySelector('[data-testid="midterm-question-prompt-db-quiz3-q01"]');
      const allPrompts = Array.from(document.querySelectorAll('[data-testid^="midterm-question-prompt-db-quiz3-"]'));
      const q1Options = Array.from(document.querySelectorAll('[data-testid="midterm-question-card-db-quiz3-q01"] .zc-midterm-option-content span'));
      return {
        q1Text: (q1Prompt?.textContent || '').trim(),
        q1Height: q1Prompt?.offsetHeight || 0,
        q1HasRawStars: /\*\*|\*\(/.test(q1Prompt?.textContent || ''),
        allNonEmptyVisible: allPrompts.length === 22 && allPrompts.every((el) => (el.textContent || '').trim().length > 0 && el.offsetHeight > 0),
        optionCount: q1Options.length,
        optionsHaveRawStars: q1Options.some((el) => /\*\(/.test(el.textContent || '')),
        optionsHaveEmTag: q1Options.every((el) => Boolean(el.querySelector('em'))),
      };
    });
    assert.ok(q3Audit.q1Text.length > 0 && q3Audit.q1Height > 0, `Quiz 3 Q1 prompt must be visible: ${JSON.stringify(q3Audit)}`);
    assert.equal(q3Audit.q1HasRawStars, false, 'Quiz 3 Q1 prompt must not display raw ** or *(');
    assert.equal(q3Audit.allNonEmptyVisible, true, 'All 22 Quiz 3 prompts must have non-empty visible stems');
    assert.equal(q3Audit.optionCount, 4, 'Quiz 3 Q1 must display 4 A-D options');
    assert.equal(q3Audit.optionsHaveRawStars, false, 'Quiz 3 Q1 options must not display raw *(');
    assert.equal(q3Audit.optionsHaveEmTag, true, 'Quiz 3 Q1 options must render italicized <em> spans');

    // B.5: Q19–Q20 are shown with a text box and a "Không chấm điểm" badge; typing does not move the graded progress (x / 20)
    const q3ProgressText = async () => ((await page.locator('[data-testid="midterm-progress-card"]').innerText()) || '').replace(/\s+/g, ' ');
    const q3ProgressBefore = await q3ProgressText();
    assert.ok(q3ProgressBefore.includes('Tiến độ làm bài: 0 / 20 câu'), `B.5: Quiz 3 progress denominator must be 20: ${q3ProgressBefore}`);
    for (const qid of ['db-quiz3-q19', 'db-quiz3-q20']) {
      assert.equal(await page.locator(`[data-testid="midterm-ungraded-badge-${qid}"]`).count(), 1, `B.5: ${qid} must show the Không chấm điểm badge`);
      assert.equal(await page.locator(`[data-testid="midterm-question-card-${qid}"] [data-testid="midterm-inactive-notice"]`).count(), 0, `B.5: ${qid} must no longer be inactive`);
      await page.locator(`[data-testid="quiz-text-input-${qid}"]`).click();
      await page.locator(`[data-testid="quiz-text-input-${qid}"]`).fill('Câu trả lời của người học');
      if ((await page.locator('[data-testid="midterm-hint-body"]').count()) === 0) {
        await page.click('[data-testid="midterm-hint-toggle"]');
        await page.waitForSelector('[data-testid="midterm-hint-body"]', { timeout: 5000 });
      }
      const ungradedHintText = ((await page.locator('[data-testid="midterm-hint-body"]').textContent()) || '').trim();
      assert.strictEqual(
        ungradedHintText,
        'Câu tự luận, không chấm điểm. Viết câu trả lời theo ý bạn, rồi bấm Check để xem đáp án mẫu.',
        `Phụ lục 5C Lượt 1: ${qid} ungraded hint must match approved copy`
      );
    }
    if ((await page.locator('[data-testid="midterm-hint-body"]').count()) > 0) {
      await page.click('[data-testid="midterm-hint-toggle"]');
      await page.waitForSelector('[data-testid="midterm-hint-body"]', { state: 'detached', timeout: 5000 });
    }
    assert.equal(await q3ProgressText(), q3ProgressBefore, 'B.5: answering Q19–Q20 must not change the Quiz 3 progress');
    assert.equal(await page.locator('[data-testid^="midterm-sample-answer-"]').count(), 0, 'B.5: sample answers must stay hidden before Check');
    const progressBeforeScroll = await page.locator('[data-testid="midterm-progress-card"]').evaluate((el) => el.getBoundingClientRect());
    await page.click('[data-testid="midterm-jump-btn-15"]');
    await page.evaluate(() => new Promise((resolve) => {
      const pane = document.querySelector('.zc-quiz-right-pane');
      const getPos = () => (pane ? pane.scrollTop : window.scrollY);
      let lastPos = getPos();
      let stable = 0;
      let moved = lastPos > 100;
      const timer = setTimeout(resolve, 1800);
      const tick = () => {
        const curPos = getPos();
        if (curPos > 100) moved = true;
        if (moved && Math.abs(curPos - lastPos) < 0.5) {
          stable += 1;
          if (stable >= 3) { clearTimeout(timer); resolve(); return; }
        } else {
          stable = 0;
          lastPos = curPos;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }));
    const scrollAlignment = await page.evaluate(() => {
      const header = document.querySelector('.zc-command-header, header.global-header, .global-header');
      const topbar = document.querySelector('[data-testid="db-midterm-quiz-workspace"] .zc-db-test-ws-topbar');
      const leftPane = document.querySelector('[data-testid="midterm-problem-pane"]');
      const rightPane = document.querySelector('.zc-quiz-right-pane');
      const progressCard = document.querySelector('[data-testid="midterm-progress-card"]');
      const card = document.querySelector('[data-testid="midterm-question-card-db-quiz3-q15"]');
      const flagBtn = document.querySelector('[data-testid="midterm-card-flag-db-quiz3-q15"]');
      return {
        topbarGap: Math.abs(topbar.getBoundingClientRect().top - header.getBoundingClientRect().bottom),
        leftTopGap: Math.abs(leftPane.getBoundingClientRect().top - topbar.getBoundingClientRect().bottom),
        topbarBottom: topbar.getBoundingClientRect().bottom,
        progressTop: progressCard.getBoundingClientRect().top,
        progressBottom: progressCard.getBoundingClientRect().bottom,
        cardTop: card.getBoundingClientRect().top,
        flagRightOk: flagBtn.getBoundingClientRect().right <= rightPane.getBoundingClientRect().right + 2,
      };
    });
    assert.ok(scrollAlignment.topbarGap <= 2 && scrollAlignment.leftTopGap <= 2, 'Midterm topbar & left pane must stay locked after right pane scroll');
    assert.ok(Math.abs(scrollAlignment.progressTop - progressBeforeScroll.top) <= 2, `B6: Pinned progress card must stay fixed on scroll (before=${progressBeforeScroll.top}, after=${scrollAlignment.progressTop})`);
    assert.ok(
      scrollAlignment.cardTop >= scrollAlignment.progressBottom - 2 && scrollAlignment.cardTop <= scrollAlignment.progressBottom + 36,
      `Scrolled cardTop (${scrollAlignment.cardTop}) must align below pinned progressBottom (${scrollAlignment.progressBottom})`
    );
    assert.equal(scrollAlignment.flagRightOk, true, 'Card Flag button must not be clipped by right pane');
    assert.equal(await page.locator('[data-testid="midterm-jump-btn-15"]').evaluate((el) => el.classList.contains('is-current')), true, 'Jump pill 15 must be active');

    // B6: Manual scroll-spy check inside Quiz 3 questions pane -> Q10 becomes current
    await page.evaluate(() => {
      const pane = document.querySelector('.zc-quiz-right-pane');
      const q10 = document.getElementById('midterm-question-db-quiz3-q10');
      if (pane && q10) {
        pane.scrollTop += q10.getBoundingClientRect().top - pane.getBoundingClientRect().top - 8;
      }
    });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="midterm-jump-btn-10"]')?.classList.contains('is-current'),
      null,
      { timeout: 5000 }
    );

    // Open Ask AI & Cheatsheet in MidtermQuizWorkspace and verify neither is clipped
    await page.click('[data-testid="midterm-ask-ai-btn"]');
    await page.waitForSelector('.zc-midterm-ai-drawer', { timeout: 5000 });
    const midAiRect = await page.locator('.zc-midterm-ai-drawer').evaluate((el) => el.getBoundingClientRect());
    assert.ok(midAiRect.top >= -2 && midAiRect.bottom <= 802 && midAiRect.left >= -2 && midAiRect.right <= 1282, 'Midterm Ask AI drawer must fit in viewport');
    await page.click('[data-testid="midterm-ask-ai-btn"]');

    await page.click('[data-testid="midterm-cheatsheet-btn"]');
    await page.waitForSelector('[data-testid="midterm-cheatsheet-modal"]', { timeout: 5000 });
    const midCsRect = await page.locator('[data-testid="midterm-cheatsheet-modal"] .zc-midterm-modal-card').evaluate((el) => el.getBoundingClientRect());
    assert.ok(midCsRect.top >= -2 && midCsRect.bottom <= 802 && midCsRect.left >= -2 && midCsRect.right <= 1282, 'Midterm Cheatsheet modal must fit in viewport');
    await page.click('[data-testid="midterm-cheatsheet-modal"] button[aria-label="Close Cheatsheet"]');
    await page.click('[data-testid="midterm-jump-btn-15"]');
    await page.waitForSelector('[data-testid="midterm-question-card-db-quiz3-q15"] svg', { timeout: 10000 });
    const q15PromptText = await page.locator('[data-testid="midterm-question-prompt-db-quiz3-q15"]').innerText();
    assert.equal(/<svg|<rect|xmlns=|<\/svg>/i.test(q15PromptText), false, `Quiz 3 Q15 prompt must not show raw SVG code: ${q15PromptText}`);

    // Quiz 3 Q17 Matching: test click-to-assign + card/chip slot buttons (no <select>, no horizontal overflow) -> Check passes
    await page.click('[data-testid="midterm-jump-btn-17"]');
    await page.waitForSelector('[data-testid="midterm-question-card-db-quiz3-q17"] [data-testid="quiz-matching-board"]', { timeout: 10000 });
    assert.equal(await page.locator('[data-testid="quiz-matching-board"] select').count(), 0, 'Matching must not render native <select>');
    const matchOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(matchOverflow, false, 'Matching board must not overflow horizontally');
    await page.click('[data-testid="matching-chip-db-quiz3-q17-m1"]');
    await page.click('[data-testid="matching-slot-db-quiz3-q17-s1"]', { position: { x: 10, y: 10 } });
    await page.click('[data-testid="matching-slot-btn-db-quiz3-q17-s2-db-quiz3-q17-m2"]');
    await page.click('[data-testid="matching-slot-btn-db-quiz3-q17-s3-db-quiz3-q17-m3"]');
    await page.click('[data-testid="midterm-check-btn"]');
    await page.waitForSelector('[data-testid="midterm-verdict-db-quiz3-q17"].is-pass', { timeout: 5000 });
    assert.equal(
      ((await page.locator('[data-testid="midterm-question-card-db-quiz3-q17"] .zc-midterm-status-tag.is-pass').textContent()) || '').trim(),
      'Correct'
    );
    const q3Q17Verdict = (await page.locator('[data-testid="midterm-verdict-db-quiz3-q17"]').innerText()) || '';
    assert.ok(
      q3Q17Verdict.includes('All pairs matched correctly!') &&
        q3Q17Verdict.includes('Correct answer:') &&
        q3Q17Verdict.includes('Explanation:'),
      `Quiz 3 Q17 pass verdict must show English reason, Correct answer:, and Explanation:: ${q3Q17Verdict}`
    );

    // B.5: after Check, Q19–Q20 show the sample answer, are neither right nor wrong, and the score stays x / 20
    for (const [qid, sample] of Object.entries(QUIZ_3_SAMPLE_ANSWERS)) {
      await page.waitForSelector(`[data-testid="midterm-sample-answer-${qid}"]`, { timeout: 5000 });
      assert.ok(
        (await page.locator(`[data-testid="midterm-sample-answer-${qid}"]`).innerText()).includes(`Đáp án mẫu: ${sample}`),
        `B.5: ${qid} must show the sample answer verbatim`
      );
      assert.equal(await page.locator(`[data-testid="midterm-verdict-${qid}"]`).count(), 0, `B.5: ${qid} must not be graded right/wrong`);
      const num = Number(qid.slice(-2));
      const jumpClass = await page.locator(`[data-testid="midterm-jump-btn-${num}"]`).getAttribute('class');
      assert.equal(/\b(correct|wrong|unanswered)\b/.test(jumpClass), false, `B.5: jump pill ${num} must not show a verdict (${jumpClass})`);
    }
    const q3ScoreText = ((await page.locator('[data-testid="midterm-results-score"]').textContent()) || '').replace(/\s+/g, ' ');
    assert.ok(q3ScoreText.includes('1 / 20'), `B.5: Quiz 3 score denominator must stay 20: ${q3ScoreText}`);
    const q3Breakdown = (await page.locator('[data-testid="midterm-results-breakdown"]').textContent()) || '';
    assert.ok(
      q3Breakdown.includes('Correct: 1') && q3Breakdown.includes('Incorrect: 0') && q3Breakdown.includes('Unanswered: 19'),
      `B.5: Quiz 3 breakdown must only count the 20 graded questions: ${q3Breakdown}`
    );
    assert.equal(((await page.locator('[data-testid="midterm-unanswered-db-quiz3-q01"]').textContent()) || '').trim(), 'Unanswered');
    assert.ok((await q3ProgressText()).includes('/ 20 câu'), 'B.5: Quiz 3 progress denominator must stay 20 after Check');

    // B3: Global Search Modal (Ctrl+K) in Database workspace must cover full viewport, close via Esc & backdrop click
    await page.keyboard.press('Control+k');
    await page.waitForSelector('[data-testid="global-search-backdrop"]', { timeout: 5000 });
    const dbBackdropAudit = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="global-search-backdrop"]');
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left, width: r.width, height: r.height, vw: window.innerWidth, vh: window.innerHeight };
    });
    assert.ok(
      dbBackdropAudit.top <= 1 && dbBackdropAudit.left <= 1 && dbBackdropAudit.width >= dbBackdropAudit.vw - 1 && dbBackdropAudit.height >= dbBackdropAudit.vh - 1,
      `B3 Database Search backdrop must cover full viewport: ${JSON.stringify(dbBackdropAudit)}`
    );
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-testid="global-search-backdrop"]').count(), 0, 'Search modal must close on Escape in Database');
    await page.keyboard.press('Control+k');
    await page.waitForSelector('[data-testid="global-search-backdrop"]', { timeout: 5000 });
    await page.locator('[data-testid="global-search-backdrop"]').click({ position: { x: 16, y: 400 } });
    assert.equal(await page.locator('[data-testid="global-search-backdrop"]').count(), 0, 'Search modal must close on backdrop click in Database');

    // B4: Back to Mid-term list verifies aggregated Solved & Flagged counts on Quiz summary cards
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-quiz-card-database-quiz-3"]', { timeout: 10000 });
    assert.equal(await page.locator('[data-testid="db-quiz-progress-database-quiz-3"]').innerText(), '1 / 20 Solved');
    assert.equal((await page.locator('[data-testid="db-tests-solved-badge"]').innerText()).trim(), '1 / 47 Solved', 'B.5: Mid-term Solved total must count graded questions only');
    assert.ok((await page.locator('[data-testid="db-quiz-flagged-database-quiz-7"]').innerText()).includes('1 Flagged'), 'Quiz 7 card must reflect 1 Flagged');

    // B3: Global Search Modal (Ctrl+K) on Programming route must also cover full viewport & close cleanly
    await page.goto(`${BASE_URL}${getDestinationUrl('programming', 'final', 'tests')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.category-nav-container', { timeout: 15000 });
    await page.keyboard.press('Control+k');
    await page.waitForSelector('[data-testid="global-search-backdrop"]', { timeout: 5000 });
    const progBackdropAudit = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="global-search-backdrop"]');
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left, width: r.width, height: r.height, vw: window.innerWidth, vh: window.innerHeight };
    });
    assert.ok(
      progBackdropAudit.top <= 1 && progBackdropAudit.left <= 1 && progBackdropAudit.width >= progBackdropAudit.vw - 1 && progBackdropAudit.height >= progBackdropAudit.vh - 1,
      `B3 Programming Search backdrop must cover full viewport: ${JSON.stringify(progBackdropAudit)}`
    );
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-testid="global-search-backdrop"]').count(), 0, 'Search modal must close on Escape in Programming');
    await page.keyboard.press('Control+k');
    await page.waitForSelector('[data-testid="global-search-backdrop"]', { timeout: 5000 });
    await page.locator('[data-testid="global-search-backdrop"]').click({ position: { x: 16, y: 400 } });
    assert.equal(await page.locator('[data-testid="global-search-backdrop"]').count(), 0, 'Search modal must close on backdrop click in Programming');

    // Verify Home Database course card is ACTIVE and About Project modal shows Database Available
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="home-course-card-database"]', { timeout: 10000 });
    assert.equal(await page.locator('[data-testid="home-course-card-database"] .zc-home-course-badge').innerText(), 'ACTIVE');
    await page.click('button[aria-label="About Project"]');
    await page.waitForSelector('[data-testid="about-modal"]', { timeout: 5000 });
    assert.equal(await page.locator('[data-testid="about-course-database-badge"]').innerText(), 'Available');
    await captureMidnight(page, dashDir, [['about', page.locator('.zc-about-course-sep').first()]]);
    await page.keyboard.press('Escape');

    assert.equal(sqlWorker4xx5xx.length, 0, `Worker >=400 responses: ${sqlWorker4xx5xx.join('; ')}`);
    assert.equal(http4xx5xx.length, 0, `Unexpected HTTP >=400 during SQL phase: ${http4xx5xx.join('; ')}`);
    assert.equal(sqlPhaseConsoleErrors.length, 0, `Unexpected SQL console errors: ${sqlPhaseConsoleErrors.join('; ')}`);
    assert.equal(pageErrors.length, 0, `Unexpected pageErrors: ${pageErrors.join('; ')}`);
    assert.equal(networkPolicy.typeB.length, 0, `Forbidden Type B requests: ${networkPolicy.typeB.join(', ')}`);

    assert.ok(rollingPeak < 60, `SQL requests in a rolling 60s window: ${rollingPeak}`);
    assert.ok(sqlPeak() < 60, `SQL requests/min must stay below 60, observed ${sqlPeak()}`);
    console.log('[E2E] All checks before the final mobile benchmark assertion: PASS');
    assert.deepEqual(mobileBenchmarkFailures, [],
      'Mobile Check must render within 3 s with no main-thread task over 250 ms after dataset warmup');
    console.log('SQL_PLAYGROUND_E2E: PASS', JSON.stringify({
      isolatedPorts: { auth: ISO_AUTH_PORT, firestore: ISO_FS_PORT, worker: ISO_WORKER_PORT, vite: ISO_VITE_PORT },
      wranglerLocalR2Seeded: seedInfo.uploaded.length,
      scenarios: ['auth-term-nav-lectures-intact', 'lazy-load-aw-deferred-view', 'mutate-refresh-reset-zero-http', 'dw2019-dw2020-switch-q14', 'examples-collation-help-csv-save-idb-cancel', 'signout-user2-isolation', 'themes-6x3-matrix', 'exercise-1-multipart-mobile-and-reload', 'exercise-2-mobile-check-6865', 'exercise-3-rollup-and-two-part-check', 'lecture-10-top-percent-and-mobile-check-4949', 'lecture-11-outer-join-and-mobile-check-1662', 'lecture-11-promotion-bikes-check-3515', 'lecture-12-window-top-and-mobile-check-3523'],
      idbCheck,
      sqlWorker4xx5xxCount: sqlWorker4xx5xx.length,
      firestoreCommit409Count,
      sqlPhaseConsoleErrorCount: sqlPhaseConsoleErrors.length,
      pageErrorCount: pageErrors.length,
      networkPolicy: { typeA: networkPolicy.typeA, typeB: networkPolicy.typeB.length, typeC: Array.from(new Set(networkPolicy.typeC)) },
    }));
  } catch (error) {
    if (page && error.name === 'TimeoutError') {
      console.error('[E2E] SQL timeout', JSON.stringify(await readSqlState()));
      const dir = process.env.PHASE_E_SCREENSHOT_DIR || join(process.cwd(), '.local', 'sql-e2e');
      try {
        mkdirSync(dir, { recursive: true });
        const path = join(dir, 'timeout-' + Date.now() + '.png');
        await page.screenshot({ path, timeout: 5000 });
        console.error('[E2E] Screenshot', path);
      } catch (captureError) {
        console.error('[E2E] Screenshot failed:', captureError.name);
      }
    }
    throw error;
  } finally {
    console.log('[E2E] SQL requests/min', JSON.stringify({
      byMinute: Object.fromEntries(sqlMinutes), peak: sqlPeak(), rollingPeak,
    }));
    await browser?.close().catch(() => { });
    killProc(viteProc);
    killProc(wranglerProc);
    killProc(emuProc);
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
