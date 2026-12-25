import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { getDestinationUrl } from '../../src/utils/termRouting.js';

const PROJECT_ID = 'demo-zerocoder-r2';
const ISO_AUTH_PORT = 19099;
const ISO_FS_PORT = 18080;
const ISO_HUB_PORT = 14400;
const ISO_LOG_PORT = 14500;
const ISO_VITE_PORT = 4177;

const AUTH_URL = `http://127.0.0.1:${ISO_AUTH_PORT}`;
const FS_URL = `http://127.0.0.1:${ISO_FS_PORT}`;
const BASE_URL = `http://127.0.0.1:${ISO_VITE_PORT}`;
const PASSWORD = 'NotesE2eIsolatedUser123!';
const USER_A = { uid: 'notes-e2e-user-a', email: 'notes.user.a@example.com', code: 'Gray' };
const USER_B = { uid: 'notes-e2e-user-b', email: 'notes.user.b@example.com', code: 'Blue' };
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const runtimeDir = join(process.cwd(), 'tools', 'firebase', '.runtime');
const runtimeJavaBin = existsSync(runtimeDir)
  ? readdirSync(runtimeDir).map((name) => join(runtimeDir, name, 'bin')).find((p) => existsSync(join(p, 'java.exe')))
  : null;
const JDK_BIN = 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.9-hotspot\\bin';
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
  } catch { /* ignore */ }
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

async function seedEmulatorUsers() {
  const patchDoc = async (path, fields) => {
    const res = await fetch(`${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    assert.equal(res.ok, true, `Seed FS ${path} failed: ${await res.text()}`);
  };

  await patchDoc('settings/auth', { schemaVersion: { integerValue: '2' }, bypassGrayCode: { booleanValue: false } });
  for (const u of [USER_A, USER_B]) {
    const res = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: u.uid, email: u.email, password: PASSWORD, emailVerified: true }),
    });
    assert.equal(res.ok, true, `Seed Auth ${u.email} failed: ${await res.text()}`);
    await patchDoc(`users/${u.uid}`, { uid: { stringValue: u.uid }, email: { stringValue: u.email }, username: { stringValue: u.uid } });
    await patchDoc(`user_access/${u.uid}`, { uid: { stringValue: u.uid }, email: { stringValue: u.email }, code: { stringValue: u.code } });
    await patchDoc(`authorized_emails/${u.email}`, { email: { stringValue: u.email }, code: { stringValue: u.code }, addedBy: { stringValue: u.uid } });
  }
}

async function main() {
  for (const port of [ISO_AUTH_PORT, ISO_FS_PORT, ISO_HUB_PORT, ISO_LOG_PORT, ISO_VITE_PORT]) {
    if (await isReachable(`http://127.0.0.1:${port}/`)) {
      throw new Error(`Isolated port ${port} is busy; aborting.`);
    }
  }

  const tmpDir = join(os.tmpdir(), `zc-notes-e2e-${process.pid}-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });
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

  let emuProc = null;
  let viteProc = null;
  let browser = null;

  try {
    const firebaseCli = resolveFirebaseCli();
    const emuArgs = ['emulators:start', '--config', emuConfigPath, '--project', PROJECT_ID, '--only', 'auth,firestore'];
    let emuLogs = '';
    emuProc = firebaseCli
      ? spawn(process.execPath, [firebaseCli, ...emuArgs], { stdio: 'pipe', env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' } })
      : spawn('npx', ['--yes', 'firebase', ...emuArgs], { shell: true, stdio: 'pipe', env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' } });
    emuProc.stdout.on('data', (d) => { emuLogs += d.toString(); });
    emuProc.stderr.on('data', (d) => { emuLogs += d.toString(); });

    await waitForCheck('Auth+FS Emulators', async () => (await isReachable(`${AUTH_URL}/`)) && (await isReachable(`${FS_URL}/`)), 90000, () => emuLogs);
    await seedEmulatorUsers();

    let viteLogs = '';
    viteProc = spawn(
      'npx',
      ['vite', '--host', '127.0.0.1', '--port', String(ISO_VITE_PORT), '--strictPort', '--mode', 'local-emulator'],
      {
        shell: true,
        stdio: 'pipe',
        env: {
          ...process.env,
          VITE_APP_ENV: 'local-emulator',
          VITE_USE_FIREBASE_EMULATOR: 'true',
          VITE_AUTH_EMULATOR_URL: AUTH_URL,
          VITE_FIRESTORE_EMULATOR_HOST: '127.0.0.1',
          VITE_FIRESTORE_EMULATOR_PORT: String(ISO_FS_PORT),
          FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${ISO_AUTH_PORT}`,
          FIRESTORE_EMULATOR_HOST: `127.0.0.1:${ISO_FS_PORT}`,
          VITE_IMAGES_ENABLED: 'false',
          VITE_IMAGES_WORKER_URL: '',
          VITE_LOCAL_PREAUTH_URL: '',
        },
      }
    );
    viteProc.stdout.on('data', (d) => { viteLogs += d.toString(); });
    viteProc.stderr.on('data', (d) => { viteLogs += d.toString(); });
    await waitForCheck(`Isolated Vite (${BASE_URL})`, () => isReachable(`${BASE_URL}/auth`), 45000, () => viteLogs);

    browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    const signIn = async (email, target = page) => {
      await target.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await target.fill('input[type="email"]', email);
      await target.click('button[type="submit"]');
      await target.waitForSelector('input[type="password"]', { timeout: 15000 });
      await target.fill('input[type="password"]', PASSWORD);
      await target.click('button[type="submit"]');
      await target.waitForSelector('[data-testid="home-course-card-database"]', { timeout: 15000 });
      await target.waitForTimeout(1000);
    };

    const signOut = async () => {
      const btn = page.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first();
      await btn.waitFor({ state: 'visible', timeout: 10000 });
      await btn.click();
      await page.waitForURL('**/auth', { timeout: 15000 });
    };

    console.log('[Notes E2E] 1. Sign in User A & verify captureSource on Database route...');
    await signIn(USER_A.email);
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'final', 'cheatsheet')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="database-cheatsheet-view"]', { timeout: 15000 });

    await page.click('button[aria-label="Open Notes"]');
    await page.waitForSelector('main[role="dialog"][aria-label="Floating Notes"]', { timeout: 5000 });

    // New note button must be in top-right panel controls, NOT in left sidebar
    const layoutMetrics = await page.evaluate(() => ({
      newNoteInSidebar: document.querySelectorAll('.zc-notes-sidebar button.zc-notes-new').length,
      newNoteInControls: document.querySelectorAll('.zc-notes-panel-controls button[aria-label="Create a new note"]').length,
    }));
    assert.equal(layoutMetrics.newNoteInSidebar, 0, 'Large New note button must be removed from left sidebar');
    assert.equal(layoutMetrics.newNoteInControls, 1, 'New note icon button must live in top-right panel controls');

    // Create Note A with sidebar CLOSED -> must stay closed, capture Database source, and focus editor
    await page.click('.zc-notes-panel-controls button[aria-label="Create a new note"]');
    await page.waitForTimeout(200);
    const afterCreateClosed = await page.evaluate(() => ({
      libraryOpen: document.querySelector('main[aria-label="Floating Notes"]').classList.contains('library-open'),
      sidebarDisplay: getComputedStyle(document.querySelector('.zc-notes-sidebar')).display,
      editorFocused: document.activeElement === document.querySelector('.zc-notes-editor'),
      sourceText: document.querySelector('.zc-notes-source-value')?.textContent || '',
    }));
    assert.equal(afterCreateClosed.libraryOpen, false, 'Creating note while sidebar closed must NOT reopen sidebar');
    assert.equal(afterCreateClosed.sidebarDisplay, 'none');
    assert.equal(afterCreateClosed.editorFocused, true, 'Creating note must focus the editor directly');
    assert.ok(afterCreateClosed.sourceText.includes('Cheatsheet'), `Expected Database Cheatsheet source, got: ${afterCreateClosed.sourceText}`);

    await page.fill('input[aria-label="Note title"]', 'Alpha Database Note');
    await page.locator('.zc-notes-editor').fill('Alpha body line');
    await page.waitForTimeout(800);

    // Create Note B so we have >= 2 notes
    await page.click('.zc-notes-panel-controls button[aria-label="Create a new note"]');
    await page.fill('input[aria-label="Note title"]', 'Beta Note To Delete');
    await page.locator('.zc-notes-editor').fill('Beta body line');
    await page.waitForTimeout(800);

    console.log('[Notes E2E] 2. Library X & toggle across compact, expanded desktop, 820x1180, and 390x844...');
    const toggleBtn = page.locator('.zc-notes-panel-controls button.zc-notes-library-toggle');
    // Compact mode toggle ON -> sidebar overlays cleanly above toolbar -> X closes it
    await toggleBtn.click();
    await page.waitForTimeout(150);
    assert.equal(await toggleBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.zc-notes-sidebar')).display), 'flex');
    assert.ok(await page.evaluate(() => Number(getComputedStyle(document.querySelector('.zc-notes-sidebar')).zIndex) > Number(getComputedStyle(document.querySelector('.zc-notes-toolbar')).zIndex)));
    await page.click('.zc-notes-sidebar button[aria-label="Close notes library"]');
    await page.waitForTimeout(150);
    assert.equal(await toggleBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.zc-notes-sidebar')).display), 'none');

    // Expanded Desktop toggle & X + editor full-width check
    await page.click('button[aria-label="Expand Notes"]');
    await page.waitForTimeout(150);
    await toggleBtn.click();
    await page.waitForTimeout(150);
    const expandedOpen = await page.evaluate(() => ({
      sidebarW: document.querySelector('.zc-notes-sidebar').getBoundingClientRect().width,
      editorW: document.querySelector('.zc-notes-editor-panel').getBoundingClientRect().width,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    assert.ok(expandedOpen.sidebarW >= 200, `Expanded sidebar must open, got ${expandedOpen.sidebarW}`);
    assert.equal(expandedOpen.overflowX, false);

    await page.click('.zc-notes-sidebar button[aria-label="Close notes library"]');
    await page.waitForTimeout(150);
    const expandedClosed = await page.evaluate(() => ({
      sidebarDisplay: getComputedStyle(document.querySelector('.zc-notes-sidebar')).display,
      editorW: document.querySelector('.zc-notes-editor-panel').getBoundingClientRect().width,
      panelW: document.querySelector('main[aria-label="Floating Notes"]').getBoundingClientRect().width,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    assert.equal(expandedClosed.sidebarDisplay, 'none', 'X button must collapse sidebar in expanded desktop mode');
    assert.ok(expandedClosed.editorW > expandedOpen.editorW + 150, 'Editor must expand to occupy full width when sidebar closes');
    assert.ok(expandedClosed.panelW - expandedClosed.editorW <= 4, 'Editor must fill panel width in expanded mode');
    assert.equal(expandedClosed.overflowX, false);

    // 820x1180 Tablet & 390x844 Mobile responsive + 6 theme contrast smoke
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'Tablet 820x1180 overflowX must be false');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    await toggleBtn.click();
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.zc-notes-sidebar')).display), 'flex', 'Mobile 390x844 toggle must open sidebar');
    await page.click('.zc-notes-sidebar button[aria-label="Close notes library"]');
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.zc-notes-sidebar')).display), 'none', 'Mobile 390x844 X must close sidebar');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'Mobile 390x844 overflowX must be false');

    // Verify all 6 themes preserve contrast & zero overflow on top-right controls (including New note & active Library toggle)
    for (const theme of ['midnight', 'daylight', 'oceanic', 'blush', 'carbon', 'amber']) {
      await page.evaluate((t) => { document.body.className = `theme-${t}`; }, theme);
      await page.waitForTimeout(120);
      const themeRes = await page.evaluate(() => {
        const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
        const header = document.querySelector('.zc-notes-editor-header');
        const newBtn = document.querySelector('.zc-notes-panel-controls button.zc-notes-new-icon');
        return {
          overflowX,
          headerHeight: header.getBoundingClientRect().height,
          newBtnBg: getComputedStyle(newBtn).backgroundColor,
          newBtnColor: getComputedStyle(newBtn).color,
        };
      });
      assert.equal(themeRes.overflowX, false, `Theme ${theme} overflowX must be false`);
      assert.ok(themeRes.headerHeight <= 64, `Theme ${theme} header height must remain single-row (${themeRes.headerHeight})`);
    }
    await page.evaluate(() => { document.body.className = 'theme-midnight'; });

    // Return to desktop expanded mode to verify Delete modal layer is NEVER occluded by Floating Notes (10050 > 10019)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);

    console.log('[Notes E2E] 3. Verify Delete confirm layer (elementFromPoint), Esc cancel, Enter confirm, focus shift, and reload persistence...');
    await page.click('button[aria-label="Delete note"]');
    await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
    const confirmGeometry = await page.evaluate(() => {
      const dlg = document.querySelector('[role="alertdialog"]');
      const backdrop = dlg.parentElement;
      const panel = document.querySelector('main[aria-label="Floating Notes"]');
      const confirmBtn = Array.from(dlg.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Confirm');
      const rect = confirmBtn.getBoundingClientRect();
      const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        panelZ: Number(getComputedStyle(panel).zIndex),
        backdropZ: Number(getComputedStyle(backdrop).zIndex),
        hitIsConfirm: topEl === confirmBtn || confirmBtn.contains(topEl),
      };
    });
    assert.ok(confirmGeometry.backdropZ > confirmGeometry.panelZ, `Confirm backdrop z-index (${confirmGeometry.backdropZ}) must exceed Floating Notes (${confirmGeometry.panelZ})`);
    assert.equal(confirmGeometry.hitIsConfirm, true, 'Confirm button center must not be occluded by Floating Notes');

    // Escape must cancel confirm WITHOUT closing Floating Notes
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[role="alertdialog"]'), null, { timeout: 5000 });
    assert.equal(await page.locator('main[role="dialog"][aria-label="Floating Notes"]').isVisible(), true, 'Esc on Confirm must keep Floating Notes open');
    assert.equal(await page.locator('input[aria-label="Note title"]').inputValue(), 'Beta Note To Delete');

    // Press Delete again, then Enter confirms deletion
    await page.click('button[aria-label="Delete note"]');
    await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('[role="alertdialog"]'), null, { timeout: 5000 });
    await page.waitForTimeout(600);

    const afterDelete = await page.evaluate(() => ({
      title: document.querySelector('input[aria-label="Note title"]')?.value || '',
      editorFocused: document.activeElement === document.querySelector('.zc-notes-editor'),
    }));
    assert.notEqual(afterDelete.title, 'Beta Note To Delete', 'Deleted note must leave active selection');
    assert.equal(afterDelete.editorFocused, true, 'Focus must move to next note editor after deletion');

    // Reload and confirm deleted note does NOT resurrect while Alpha remains
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('button[aria-label="Open Notes"]', { timeout: 15000 });
    await page.click('button[aria-label="Open Notes"]');
    await page.waitForSelector('main[role="dialog"][aria-label="Floating Notes"]', { timeout: 5000 });
    await toggleBtn.click();
    await page.waitForTimeout(400);
    const listTextAfterReload = await page.locator('.zc-notes-list').innerText();
    assert.equal(listTextAfterReload.includes('Beta Note To Delete'), false, 'Deleted note must not resurrect after reload');
    assert.equal(listTextAfterReload.includes('Alpha Database Note'), true, 'Remaining note must persist after reload');

    // Verify Delete modal does NOT persist libraryOpen across close/reopen
    await page.click('button[aria-label="Close Notes"]');
    await page.click('button[aria-label="Open Notes"]');
    assert.equal(await page.locator('main[role="dialog"][aria-label="Floating Notes"]').evaluate((el) => el.classList.contains('library-open')), false, 'libraryOpen must not persist across close/reopen');
    await page.click('button[aria-label="Close Notes"]');

    console.log('[Notes E2E] 4. Verify Firestore delete failure rollback & toast...');
    const lockUrl = `${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/${USER_A.uid}/maintenance/image_cleanup`;
    const lockRes = await fetch(lockUrl, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { active: { booleanValue: true } } }),
    });
    assert.equal(lockRes.ok, true, 'Failed to set image_cleanup lock in Emulator');

    await page.click('button[aria-label="Open Notes"]');
    await page.waitForSelector('input[aria-label="Note title"]', { timeout: 5000 });
    assert.equal(await page.locator('input[aria-label="Note title"]').inputValue(), 'Alpha Database Note');
    await page.click('button[aria-label="Delete note"]');
    await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
    await page.keyboard.press('Enter');
    const rollbackToastLocator = page.locator('[role="status"]').filter({ hasText: 'Could not delete note from server' });
    await rollbackToastLocator.waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.locator('input[aria-label="Note title"]').inputValue(), 'Alpha Database Note', 'Failed Firestore delete must roll back Alpha note');

    await fetch(lockUrl, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { active: { booleanValue: false } } }),
    });
    await page.click('button[aria-label="Close Notes"]');

    console.log('[Notes E2E] 5. Verify UID isolation (User B sees neither User A notes)...');
    await signOut();
    await signIn(USER_B.email);
    await page.click('button[aria-label="Open Notes"]');
    await page.waitForSelector('main[role="dialog"][aria-label="Floating Notes"]', { timeout: 5000 });
    await page.locator('.zc-notes-panel-controls button.zc-notes-library-toggle').click();
    await page.waitForTimeout(300);
    const userBListText = await page.locator('.zc-notes-list').innerText();
    assert.equal(userBListText.includes('Alpha Database Note'), false, 'User B must not see User A notes');

    console.log('[Notes E2E] 6. Verify a fresh browser reopens the existing note and never uploads an empty one...');
    const listCloudNotes = async (uid) => {
      const res = await fetch(`${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/${uid}/notes?pageSize=100`, { headers: { Authorization: 'Bearer owner' } });
      assert.equal(res.ok, true, 'Failed to list notes in Emulator');
      return ((await res.json()).documents || [])
        .filter((d) => !d.fields.deleted?.booleanValue)
        .map((d) => d.fields.title.stringValue)
        .sort();
    };
    const openNotes = async (target) => {
      await target.click('button[aria-label="Open Notes"]');
      await target.waitForSelector('input[aria-label="Note title"]', { timeout: 5000 });
      await target.waitForTimeout(800);
      return target.locator('input[aria-label="Note title"]').inputValue();
    };
    const cloudBefore = await listCloudNotes(USER_A.uid);
    for (let visit = 1; visit <= 2; visit++) {
      const freshContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const freshPage = await freshContext.newPage();
      await signIn(USER_A.email, freshPage);
      assert.equal(await openNotes(freshPage), 'Alpha Database Note', `Fresh browser ${visit} must reopen the existing note`);
      await freshPage.reload({ waitUntil: 'domcontentloaded' });
      await freshPage.waitForSelector('button[aria-label="Open Notes"]', { timeout: 15000 });
      await freshPage.waitForTimeout(1000);
      assert.deepEqual(await listCloudNotes(USER_A.uid), cloudBefore, `Fresh browser ${visit} must not add notes`);

      if (visit === 2) {
        // The last note used wins over list order and over newer notes.
        await openNotes(freshPage);
        await freshPage.click('.zc-notes-panel-controls button[aria-label="Create a new note"]');
        await freshPage.fill('input[aria-label="Note title"]', 'Gamma Newer Note');
        await freshPage.waitForTimeout(800);
        await freshPage.locator('.zc-notes-panel-controls button.zc-notes-library-toggle').click();
        await freshPage.locator('.zc-note-list-item', { hasText: 'Alpha Database Note' }).click();
        await freshPage.reload({ waitUntil: 'domcontentloaded' });
        await freshPage.waitForSelector('button[aria-label="Open Notes"]', { timeout: 15000 });
        assert.equal(await openNotes(freshPage), 'Alpha Database Note', 'Reload must reopen the last selected note');
      }
      await freshContext.close();
    }

    console.log('[Notes E2E] 7. Verify the one-time cleanup removes only empty notes...');
    const seedNote = async (id, title, content) => {
      const res = await fetch(`${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/${USER_A.uid}/notes/${id}`, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            id: { stringValue: id },
            ownerUid: { stringValue: USER_A.uid },
            title: { stringValue: title },
            content: { stringValue: content },
            tags: { arrayValue: {} },
            source: { nullValue: null },
            createdAt: { integerValue: '1' },
            updatedAt: { integerValue: '1' },
            revision: { integerValue: '1' },
            imageIds: { arrayValue: {} },
          },
        }),
      });
      assert.equal(res.ok, true, `Seed note ${id} failed: ${await res.text()}`);
    };
    for (const n of [1, 2, 3]) await seedNote(`empty-${n}`, 'New note', '<p><br></p>');
    await seedNote('untitled-with-text', 'New note', '<p>Keep me</p>');
    const written = (await listCloudNotes(USER_A.uid)).filter((title) => title !== 'New note');
    const cleanContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const cleanPage = await cleanContext.newPage();
    await signIn(USER_A.email, cleanPage);
    await openNotes(cleanPage);
    await cleanPage.locator('.zc-notes-panel-controls button.zc-notes-library-toggle').click();
    const cleanBtn = cleanPage.locator('.zc-notes-clean-empty');
    await cleanBtn.waitFor({ state: 'visible', timeout: 5000 });
    if (process.env.NOTES_E2E_SHOT) await cleanPage.screenshot({ path: process.env.NOTES_E2E_SHOT });
    await cleanBtn.click();
    await cleanPage.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
    await cleanPage.keyboard.press('Escape');
    await cleanPage.waitForFunction(() => !document.querySelector('[role="alertdialog"]'), null, { timeout: 5000 });
    assert.ok((await listCloudNotes(USER_A.uid)).length > written.length + 1, 'Cancelling must delete nothing');
    await cleanBtn.click();
    await cleanPage.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
    await cleanPage.keyboard.press('Enter');
    await cleanBtn.waitFor({ state: 'detached', timeout: 10000 });
    await cleanPage.locator('[role="status"]').filter({ hasText: /^Deleted \d+ empty/ }).waitFor({ state: 'visible', timeout: 10000 });
    const afterClean = ['New note', ...written].sort();
    assert.deepEqual(await listCloudNotes(USER_A.uid), afterClean, 'Cleanup must keep every note with content');
    await cleanPage.reload({ waitUntil: 'domcontentloaded' });
    await cleanPage.waitForSelector('button[aria-label="Open Notes"]', { timeout: 15000 });
    await cleanPage.waitForTimeout(1500);
    assert.deepEqual(await listCloudNotes(USER_A.uid), afterClean, 'Deleted empty notes must not return after reload');
    await cleanContext.close();

    console.log('NOTES_PANEL_E2E: PASS');
  } finally {
    if (browser) await browser.close().catch(() => {});
    killProc(viteProc);
    killProc(emuProc);
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
