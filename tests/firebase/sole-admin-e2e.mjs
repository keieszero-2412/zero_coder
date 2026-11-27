import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import {
  SOLE_ADMIN_UID,
  SOLE_ADMIN_EMAIL,
  resolveAccess,
} from '../../src/utils/accessPolicy.js';
import { maskEmail, maskUid } from '../../src/utils/migration/accessMigration.js';

const PROJECT_ID = 'demo-zerocoder-r2';
const ISO_AUTH_PORT = 19099;
const ISO_FS_PORT = 18080;
const ISO_HUB_PORT = 14400;
const ISO_LOG_PORT = 14500;
const ISO_VITE_PORT = 4176;

const AUTH_URL = `http://127.0.0.1:${ISO_AUTH_PORT}`;
const FS_URL = `http://127.0.0.1:${ISO_FS_PORT}`;
const BASE_URL = `http://127.0.0.1:${ISO_VITE_PORT}`;
const TEST_PASSWORD = 'SoleAdminIsolated123!';
const JDK_BIN = 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.9-hotspot\\bin';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const STATIC_C_HOSTS = new Set([
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]);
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
  const candidates = [
    process.env.FIREBASE_CLI_PATH,
    join(process.env.APPDATA || '', 'npm', 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js'),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || null;
}

function killProc(proc) {
  if (!proc?.pid) return;
  if (process.platform === 'win32') {
    try {
      execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      // ignore if already exited
    }
  } else {
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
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

function decodeJwtClaims(idToken) {
  const parts = String(idToken || '').split('.');
  assert.equal(parts.length, 3, 'Expected a 3-segment JWT ID token');
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

async function lookupSoleAdminAccount() {
  const res = await fetch(
    `${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: [SOLE_ADMIN_UID] }),
    }
  );
  assert.equal(res.ok, true, `Auth lookup failed: ${res.status}`);
  const data = await res.json();
  return data?.users?.[0] || null;
}

async function signInAndInspectJwt() {
  const res = await fetch(
    `${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: SOLE_ADMIN_EMAIL,
        password: TEST_PASSWORD,
        returnSecureToken: true,
      }),
    }
  );
  assert.equal(res.ok, true, `signInWithPassword failed: ${res.status}`);
  const data = await res.json();
  return decodeJwtClaims(data.idToken);
}

async function seedIsolatedSoleAdminWithoutClaim() {
  const createRes = await fetch(
    `${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        localId: SOLE_ADMIN_UID,
        email: SOLE_ADMIN_EMAIL,
        password: TEST_PASSWORD,
        emailVerified: true,
      }),
    }
  );
  assert.equal(createRes.ok, true, `Auth create failed: ${await createRes.text()}`);

  const fsRes = await fetch(
    `${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/settings/auth`,
    {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          schemaVersion: { integerValue: '2' },
          bypassGrayCode: { booleanValue: false },
        },
      }),
    }
  );
  assert.equal(fsRes.ok, true, `Firestore seed failed: ${await fsRes.text()}`);
}

async function grantSoleAdminClaim() {
  const updateRes = await fetch(
    `${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        localId: SOLE_ADMIN_UID,
        customAttributes: JSON.stringify({ admin: true }),
      }),
    }
  );
  assert.equal(updateRes.ok, true, `accounts:update failed: ${await updateRes.text()}`);
}

async function main() {
  for (const port of [ISO_AUTH_PORT, ISO_FS_PORT, ISO_HUB_PORT, ISO_LOG_PORT, ISO_VITE_PORT]) {
    const busy = await isReachable(`http://127.0.0.1:${port}/`);
    if (busy) {
      throw new Error(`Isolated test port ${port} is already occupied; aborting to stay isolated.`);
    }
  }

  const tmpDir = join(os.tmpdir(), `zc-sole-admin-emu-${process.pid}-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });
  const emuConfigPath = join(tmpDir, 'emulators.json');
  writeFileSync(
    emuConfigPath,
    JSON.stringify({
      firestore: { rules: join(process.cwd(), 'firestore.rules') },
      emulators: {
        auth: { host: '127.0.0.1', port: ISO_AUTH_PORT },
        firestore: { host: '127.0.0.1', port: ISO_FS_PORT },
        hub: { host: '127.0.0.1', port: ISO_HUB_PORT },
        logging: { host: '127.0.0.1', port: ISO_LOG_PORT },
        ui: { enabled: false },
        singleProjectMode: true,
      },
    })
  );

  let emuProc = null;
  let viteProc = null;
  let browser = null;

  try {
    // 1. Start isolated Firebase Auth + Firestore Emulators
    const firebaseCli = resolveFirebaseCli();
    const emuArgs = [
      'emulators:start',
      '--config',
      emuConfigPath,
      '--project',
      PROJECT_ID,
      '--only',
      'auth,firestore',
    ];
    let emuLogs = '';
    emuProc = firebaseCli
      ? spawn(process.execPath, [firebaseCli, ...emuArgs], {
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
      60000,
      () => emuLogs
    );

    await seedIsolatedSoleAdminWithoutClaim();

    // 2. Start isolated Vite pointing ONLY at isolated Emulators (19099/18080)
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
          VITE_IMAGES_WORKER_URL: '',
          VITE_LOCAL_PREAUTH_URL: '',
        },
      }
    );
    viteProc.stdout.on('data', (d) => { viteLogs += d.toString(); });
    viteProc.stderr.on('data', (d) => { viteLogs += d.toString(); });

    await waitForCheck(`Isolated Vite (${BASE_URL})`, () => isReachable(`${BASE_URL}/auth`), 45000, () => viteLogs);

    // 3. Run Playwright Chromium checks under Offline Network Policy A/B/C (B = 0)
    browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
    const context = await browser.newContext();
    const networkPolicy = { typeA: 0, typeB: [], typeC: [] };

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

    const signInViaBrowser = async (page) => {
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.fill('input[type="email"]', SOLE_ADMIN_EMAIL);
      await page.click('button[type="submit"]');
      await page.waitForSelector('input[type="password"]', { timeout: 15000 });
      const step2Text = await page.locator('body').innerText();
      assert.match(step2Text, /Access Code:\s*Green/i);
      await page.fill('input[type="password"]', TEST_PASSWORD);
      await page.click('button[type="submit"]');
      await page.waitForSelector('.global-header', { timeout: 15000 });
    };

    // === Branch A: Missing admin: true claim ===
    const accountBefore = await lookupSoleAdminAccount();
    assert.equal(accountBefore?.localId, SOLE_ADMIN_UID);
    const claimsBefore = await signInAndInspectJwt();
    assert.equal(claimsBefore.sub, SOLE_ADMIN_UID);
    assert.notEqual(claimsBefore.admin, true);
    const policyBefore = resolveAccess(claimsBefore);
    assert.deepEqual(policyBefore, {
      role: 'User',
      colorCode: 'Green',
      adminClaimVerified: false,
      authorizationStatus: 'ADMIN_CLAIM_MISSING',
    });

    const pageA = await context.newPage();
    const errorsA = [];
    pageA.on('pageerror', (e) => errorsA.push(e.message));
    await signInViaBrowser(pageA);
    await pageA.waitForSelector('span[role="status"]:has-text("Admin Claim Missing")', { timeout: 10000 });
    const headerA = await pageA.locator('.global-header').innerText();
    const headerATextContent = await pageA.locator('.global-header').textContent();
    assert.match(headerA, /Code:\s*Green \(Admin Unverified\)/i);
    assert.match(headerATextContent, /Admin Claim Missing/i);
    assert.equal(await pageA.locator('button[aria-label="Admin Dashboard"]').count(), 0);
    assert.equal(await pageA.locator('[role="dialog"][aria-labelledby="admin-panel-title"]').count(), 0);
    assert.equal(errorsA.length, 0, `Branch A page errors: ${errorsA.join('; ')}`);
    await pageA.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first().click();
    await pageA.waitForURL('**/auth', { timeout: 15000 });
    await pageA.close();

    // === Branch B: Valid admin: true custom claim ===
    await grantSoleAdminClaim();
    const accountAfter = await lookupSoleAdminAccount();
    assert.equal(accountAfter?.localId, SOLE_ADMIN_UID);
    assert.deepEqual(JSON.parse(accountAfter?.customAttributes || '{}'), { admin: true });
    const claimsAfter = await signInAndInspectJwt();
    assert.equal(claimsAfter.sub, SOLE_ADMIN_UID);
    assert.equal(claimsAfter.admin, true);
    const policyAfter = resolveAccess(claimsAfter);
    assert.deepEqual(policyAfter, {
      role: 'Admin',
      colorCode: 'Green',
      adminClaimVerified: true,
      authorizationStatus: 'AUTHORIZED',
    });

    const pageB = await context.newPage();
    const errorsB = [];
    pageB.on('pageerror', (e) => errorsB.push(e.message));
    await signInViaBrowser(pageB);
    await pageB.waitForSelector('button[aria-label="Admin Dashboard"]', { timeout: 15000 });
    const headerB = await pageB.locator('.global-header').innerText();
    const headerBTextContent = await pageB.locator('.global-header').textContent();
    assert.match(headerB, /Code:\s*Green/i);
    assert.ok(!/Admin Unverified/i.test(headerB), 'Authorized Sole Admin must not show Admin Unverified');
    assert.ok(!/Admin Claim Missing/i.test(headerBTextContent), 'Authorized Sole Admin must not show Admin Claim Missing');
    assert.equal(await pageB.locator('button[aria-label="Admin Dashboard"]').count(), 1);

    await pageB.click('button[aria-label="Admin Dashboard"]');
    const dialog = pageB.locator('[role="dialog"][aria-labelledby="admin-panel-title"]');
    await dialog.waitFor({ state: 'visible', timeout: 10000 });
    const dialogText = await dialog.innerText();
    assert.match(dialogText, /Admin Panel/i);

    // Close modal via Escape (or backdrop fallback) and verify persistence on reload
    await pageB.keyboard.press('Escape').catch(() => {});
    if (await dialog.isVisible()) {
      await dialog.evaluate((el) => {
        el.parentElement?.click();
      });
    }
    await dialog.waitFor({ state: 'hidden', timeout: 10000 });

    await pageB.reload({ waitUntil: 'domcontentloaded' });
    await pageB.waitForSelector('button[aria-label="Admin Dashboard"]', { timeout: 15000 });
    const headerReload = await pageB.locator('.global-header').innerText();
    assert.match(headerReload, /Code:\s*Green/i);
    assert.ok(!/Admin Unverified/i.test(headerReload));
    assert.equal(errorsB.length, 0, `Branch B page errors: ${errorsB.join('; ')}`);

    await pageB.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first().click();
    await pageB.waitForURL('**/auth', { timeout: 15000 });
    await pageB.close();

    assert.equal(networkPolicy.typeB.length, 0, `Forbidden Type B requests: ${networkPolicy.typeB.join(', ')}`);
    await context.close();

    console.log('SOLE_ADMIN_E2E: PASS', JSON.stringify({
      isolatedPorts: { auth: ISO_AUTH_PORT, firestore: ISO_FS_PORT, vite: ISO_VITE_PORT },
      uid: maskUid(SOLE_ADMIN_UID),
      email: maskEmail(SOLE_ADMIN_EMAIL),
      branchA_missingClaim: {
        jwtAdminClaim: claimsBefore.admin === true,
        policy: policyBefore,
        headerMatched: ['Code: Green (Admin Unverified)', 'Admin Claim Missing'],
        adminButtonCount: 0,
        adminDialogCount: 0,
      },
      branchB_validClaim: {
        jwtAdminClaim: claimsAfter.admin === true,
        policy: policyAfter,
        headerMatched: ['Code: Green', 'Admin Dashboard'],
        adminPanelOpened: true,
        reloadPersisted: true,
      },
      networkPolicy: {
        typeA: networkPolicy.typeA,
        typeB: networkPolicy.typeB.length,
        typeC: Array.from(new Set(networkPolicy.typeC)),
      },
    }));
  } finally {
    if (browser) await browser.close();
    killProc(viteProc);
    killProc(emuProc);
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
