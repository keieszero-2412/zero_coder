import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const require = createRequire(new URL('../../tools/firebase/package.json', import.meta.url));
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');

const CHROME_PATH = process.env.CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
const VITE_PORT = 4174;
const BASE_URL = `http://127.0.0.1:${VITE_PORT}`;
const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const PROJECT_ID = 'demo-zerocoder-r2';

function waitForUrl(url, timeoutMs = 25000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = async () => {
      try {
        const res = await fetch(url);
        if (res.ok) {
          resolve();
          return;
        }
      } catch {
        // retry
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timeout waiting for ${url}`));
        return;
      }
      setTimeout(check, 300);
    };
    check();
  });
}

async function createAuthUser({ localId, email, password, emailVerified }) {
  const adminRes = await fetch(
    `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: 'Bearer owner',
      },
      body: JSON.stringify({
        localId,
        email,
        password,
        emailVerified: Boolean(emailVerified),
      }),
    }
  );
  const adminData = await adminRes.json();
  if (!adminRes.ok) throw new Error(`Admin create failed for ${email}: ${JSON.stringify(adminData)}`);
  return adminData.localId || localId;
}

async function lookupAuthAccounts(emails) {
  const res = await fetch(
    `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: 'Bearer owner',
      },
      body: JSON.stringify({ email: emails }),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(`Auth lookup failed: ${JSON.stringify(data)}`);
  return data.users || [];
}

async function main() {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') {
    throw new Error('Must run inside firebase emulators:exec with FIRESTORE_EMULATOR_HOST=127.0.0.1:8080');
  }

  // Clear Auth Emulator
  await fetch(`${AUTH_EMULATOR}/emulator/v1/projects/${PROJECT_ID}/accounts`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer owner' },
  });

  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  const env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { host: '127.0.0.1', port: 8080, rules },
  });
  await env.clearFirestore();

  const password = 'TestPassword123!';
  const uidBlueVerified = await createAuthUser({
    localId: 'uid-blue-verified',
    email: 'blue1@ftu.edu.vn',
    password,
    emailVerified: true,
  });
  const uidBlueUnverified = await createAuthUser({
    localId: 'uid-blue-unverified',
    email: 'blue2@gmail.com',
    password,
    emailVerified: false,
  });
  const uidBlueEmailOnlyVerified = await createAuthUser({
    localId: 'uid-blue-email-only-v',
    email: 'blue-email-v@gmail.com',
    password,
    emailVerified: true,
  });
  const uidBlueLegacyAccessCode = await createAuthUser({
    localId: 'uid-blue-legacy-field',
    email: 'blue-legacy@gmail.com',
    password,
    emailVerified: false,
  });
  const uidGray = await createAuthUser({
    localId: 'uid-gray-user',
    email: 'gray@gmail.com',
    password,
    emailVerified: true,
  });
  const uidRed = await createAuthUser({
    localId: 'uid-red-user',
    email: 'red@gmail.com',
    password,
    emailVerified: true,
  });
  const uidBlueLiveSchema = await createAuthUser({
    localId: 'uid-blue-live-schema',
    email: 'blue-live-schema@ftu.edu.vn',
    password,
    emailVerified: false,
  });
  const uidBlueLegacyEmailNoCode = await createAuthUser({
    localId: 'uid-blue-legacy-email-nocode',
    email: 'blue-legacy-email-nocode@gmail.com',
    password,
    emailVerified: true,
  });
  const uidUnmappedGrayProfile = await createAuthUser({
    localId: 'uid-unmapped-gray-profile',
    email: 'unmapped-gray-profile@gmail.com',
    password,
    emailVerified: false,
  });

  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('settings/auth').set({ schemaVersion: 2, bypassBlueCode: false });
    await db.doc('authorized_emails/bypass@zerocoder.admin').set({ bypassBlueCode: false });

    await db.doc(`user_access/${uidBlueVerified}`).set({ code: 'Blue', email: 'blue1@ftu.edu.vn' });
    await db.doc(`users/${uidBlueVerified}`).set({ username: 'BlueOne', email: 'blue1@ftu.edu.vn', role: 'User', colorCode: 'Blue' });

    await db.doc(`user_access/${uidBlueUnverified}`).set({ code: 'Blue', email: 'blue2@gmail.com' });
    await db.doc(`users/${uidBlueUnverified}`).set({ username: 'BlueTwo', email: 'blue2@gmail.com', role: 'User', colorCode: 'Blue' });

    await db.doc('authorized_emails/blue-email-v@gmail.com').set({ code: 'Blue', addedBy: 'Admin' });
    await db.doc(`users/${uidBlueEmailOnlyVerified}`).set({ username: 'BlueEmailOnly', email: 'blue-email-v@gmail.com', role: 'User', colorCode: 'Red' });

    await db.doc(`user_access/${uidBlueLegacyAccessCode}`).set({ accessCode: 'Blue', email: 'blue-legacy@gmail.com' });
    await db.doc(`users/${uidBlueLegacyAccessCode}`).set({ username: 'BlueLegacy', email: 'blue-legacy@gmail.com', role: 'User', colorCode: 'Red' });

    await db.doc(`user_access/${uidGray}`).set({ code: 'Gray', email: 'gray@gmail.com' });
    await db.doc(`users/${uidGray}`).set({ username: 'GrayUser', email: 'gray@gmail.com', role: 'User', colorCode: 'Gray' });

    await db.doc(`user_access/${uidRed}`).set({ code: 'Red', email: 'red@gmail.com' });
    await db.doc(`users/${uidRed}`).set({ username: 'RedUser', email: 'red@gmail.com', role: 'User', colorCode: 'Red' });

    // Exact live zerocoder-8cb6b schema: phase6_production_alignment user_access + legacy authorized_emails without code + unverified email
    await db.doc(`user_access/${uidBlueLiveSchema}`).set({
      uid: uidBlueLiveSchema,
      email: 'blue-live-schema@ftu.edu.vn',
      code: 'Blue',
      accessCode: 'Blue',
      approved: true,
      migratedFrom: 'phase6_production_alignment',
      updatedAt: 1794655723235,
    });
    await db.doc('authorized_emails/blue-live-schema@ftu.edu.vn').set({
      addedAt: '2026-09-27T18:00:48.469Z',
      addedBy: 'Admin',
    });
    await db.doc(`users/${uidBlueLiveSchema}`).set({
      username: 'BlueLiveSchema',
      email: 'blue-live-schema@ftu.edu.vn',
      role: 'User',
      colorCode: 'Blue',
    });

    // Exact live legacy authorized_emails doc without code field + verified email + missing user_access
    await db.doc('authorized_emails/blue-legacy-email-nocode@gmail.com').set({
      addedAt: '2026-09-27T18:00:47.511Z',
      addedBy: 'Admin',
    });
    await db.doc(`users/${uidBlueLegacyEmailNoCode}`).set({
      username: 'BlueLegacyNoCode',
      email: 'blue-legacy-email-nocode@gmail.com',
      role: 'User',
      colorCode: 'Gray',
    });

    // Exact live unmapped account: users.colorCode === 'Gray' but no user_access or authorized_emails (must resolve to Red)
    await db.doc(`users/${uidUnmappedGrayProfile}`).set({
      username: 'UnmappedGrayProfile',
      email: 'unmapped-gray-profile@gmail.com',
      role: 'User',
      colorCode: 'Gray',
    });

    // BlueCode grant in authorized_emails with NO Firebase Auth account yet (must never auto-register)
    await db.doc('authorized_emails/blue-no-auth@ftu.edu.vn').set({
      code: 'Blue',
      accessCode: 'Blue',
      addedBy: 'Admin',
    });
  });

  const viteProc = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(VITE_PORT), '--strictPort'],
    {
      shell: false,
      stdio: 'pipe',
      env: {
        ...process.env,
        VITE_APP_ENV: 'local-emulator',
        VITE_USE_FIREBASE_EMULATOR: 'true',
        VITE_IMAGES_WORKER_URL: '',
      },
    }
  );

  let browser;
  try {
    await waitForUrl(BASE_URL, 30000);
    browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });

    const testLoginFlow = async (email, expectedPostCode, { expectUnauthorized = false, checkReload = false } = {}) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));

      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.fill('input[type="email"]', email);
      await page.click('button[type="submit"]');

      // Step 2: check what Access Code banner & fields show before password
      await page.waitForSelector('button:has-text("Use a different email")', { timeout: 10000 });
      const step2Text = await page.locator('body').innerText();
      const usernameInputCount = await page.locator('input[placeholder*="Username"], input[placeholder*="Leave blank"]').count();
      const passwordInputCount = await page.locator('input[type="password"]').count();
      const step2HasNewAccountLabel =
        step2Text.includes('Username (new accounts only)') ||
        step2Text.includes('Enter password to sign in or create account') ||
        step2Text.includes('Password Authentication');
      const step2BannerMatch = step2Text.match(/Access Code:\s*(Green|Blue|Gray|Red|Unverified)/i);
      const step2SubtitleMatch = step2Text.match(/(BlueCode verified — Enter your password to sign in|Admin verified — Enter your password to sign in|GrayCode verified — Enter your password to continue|Access status could not be verified — Enter your password to sign in|Access Denied — This email is not authorized)/i);

      assert.equal(usernameInputCount, 0, `Expected Username input hidden on Step 2 for ${email}, got count=${usernameInputCount}`);
      assert.equal(step2HasNewAccountLabel, false, `Expected no legacy new-account/generic prompt on Step 2 for ${email}`);

      if (expectUnauthorized) {
        assert.equal(step2BannerMatch?.[0], 'Access Code: Red', `Expected Access Code: Red on Step 2 for ${email}, got ${step2BannerMatch?.[0]}`);
        assert.match(step2Text, /Access Denied/i);
        assert.equal(passwordInputCount, 0, `Expected password input hidden on blocked Step 2 for ${email}`);
        await context.close();
        return {
          email,
          step2Banner: step2BannerMatch ? step2BannerMatch[0] : 'neutral/none',
          step2Subtitle: step2SubtitleMatch ? step2SubtitleMatch[0] : 'none',
          usernameInputCount,
          passwordInputCount,
          submitButtonText: 'Blocked (Step 2)',
          postUrl: '/auth (blocked at Step 2)',
          postCode: 'Red',
          errors,
        };
      }

      assert.equal(passwordInputCount, 1, `Expected Password input visible on Step 2 for ${email}`);
      assert.equal(step2BannerMatch?.[0], `Access Code: ${expectedPostCode}`, `Expected Access Code: ${expectedPostCode} on Step 2 for ${email}, got ${step2BannerMatch?.[0]}`);
      if (expectedPostCode === 'Blue') {
        assert.match(step2Text, /BlueCode verified — Enter your password to sign in/i);
      } else if (expectedPostCode === 'Gray') {
        assert.match(step2Text, /GrayCode verified — Enter your password to continue/i);
      }
      const submitButtonText = (await page.locator('button[type="submit"]').innerText()).trim();

      await page.fill('input[type="password"]', password);
      await page.click('button[type="submit"]');

      await page.waitForSelector('.global-header', { timeout: 15000 });
      const headerText = await page.locator('.global-header').innerText();
      const postMatch = headerText.match(/Code:\s*(Green|Blue|Gray|Red)/i);

      let reloadCode = null;
      if (checkReload) {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.global-header', { timeout: 15000 });
        const reloadText = await page.locator('.global-header').innerText();
        const reloadMatch = reloadText.match(/Code:\s*(Green|Blue|Gray|Red)/i);
        reloadCode = reloadMatch ? reloadMatch[1] : null;
      }

      await context.close();
      return {
        email,
        step2Banner: step2BannerMatch ? step2BannerMatch[0] : 'neutral/none',
        step2Subtitle: step2SubtitleMatch ? step2SubtitleMatch[0] : 'none',
        usernameInputCount,
        passwordInputCount,
        submitButtonText,
        postUrl: '/',
        postCode: postMatch ? postMatch[1] : null,
        reloadCode,
        expectedPostCode,
        errors,
      };
    };

    const results = [];
    results.push(await testLoginFlow('blue1@ftu.edu.vn', 'Blue', { checkReload: true }));
    results.push(await testLoginFlow('  BLUE2@GMAIL.COM  ', 'Blue', { checkReload: true }));
    results.push(await testLoginFlow('blue-email-v@gmail.com', 'Blue'));
    results.push(await testLoginFlow('blue-legacy@gmail.com', 'Blue'));
    results.push(await testLoginFlow('gray@gmail.com', 'Gray'));
    results.push(await testLoginFlow('red@gmail.com', 'Red', { expectUnauthorized: true }));
    results.push(await testLoginFlow('blue-live-schema@ftu.edu.vn', 'Blue', { checkReload: true }));
    results.push(await testLoginFlow('blue-legacy-email-nocode@gmail.com', 'Blue'));
    results.push(await testLoginFlow('unmapped-gray-profile@gmail.com', 'Red', { expectUnauthorized: true }));

    console.log('LOCALHOST_E2E_RESULTS:', JSON.stringify(results, null, 2));

    // Real Worker path (Vite middleware -> createImageWorker -> Auth/Firestore Emulators): HTTP status + exact response schema
    const postEmailStatus = (body, ip) => fetch(`${BASE_URL}/v1/auth/email-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
      body: JSON.stringify(body),
    });
    const schemaCases = [
      ['blue1@ftu.edu.vn', { accessCode: 'Blue', allowedToContinue: true, registrationEligible: false, verificationStatus: 'VERIFIED_BLUE' }],
      ['blue-email-v@gmail.com', { accessCode: 'Blue', allowedToContinue: true, registrationEligible: false, verificationStatus: 'VERIFIED_BLUE' }],
      ['blue-legacy@gmail.com', { accessCode: 'Blue', allowedToContinue: true, registrationEligible: false, verificationStatus: 'VERIFIED_BLUE' }],
      ['blue2@gmail.com', { accessCode: 'Blue', allowedToContinue: true, registrationEligible: false, verificationStatus: 'VERIFIED_BLUE' }],
      ['keieszero2412@gmail.com', { accessCode: 'Green', allowedToContinue: true, registrationEligible: false, verificationStatus: 'VERIFIED_GREEN' }],
      ['gray@gmail.com', { accessCode: 'Gray', allowedToContinue: true, registrationEligible: false, verificationStatus: 'VERIFIED_GRAY' }],
      ['red@gmail.com', { accessCode: 'Red', allowedToContinue: false, registrationEligible: false, verificationStatus: 'VERIFIED_RED' }],
      ['unmapped-gray-profile@gmail.com', { accessCode: 'Red', allowedToContinue: false, registrationEligible: false, verificationStatus: 'VERIFIED_RED' }],
      ['nobody-at-all@virtual.local', { accessCode: 'Red', allowedToContinue: false, registrationEligible: false, verificationStatus: 'VERIFIED_RED' }],
    ];
    const schemaEvidence = [];
    for (const [email, expected] of schemaCases) {
      const res = await postEmailStatus({ email, projectId: 'demo-zerocoder-r2' }, '198.51.100.7');
      const body = await res.json();
      schemaEvidence.push({ email, status: res.status, body });
      assert.equal(res.status, 200, `Worker HTTP status for ${email}`);
      assert.deepEqual(body, expected, `Worker response for ${email}`);
    }
    const mismatchRes = await postEmailStatus({ email: 'blue1@ftu.edu.vn', projectId: 'zerocoder-8cb6b' }, '198.51.100.8');
    const mismatchBody = await mismatchRes.json();
    schemaEvidence.push({ email: 'blue1@ftu.edu.vn (projectId=zerocoder-8cb6b)', status: mismatchRes.status, body: mismatchBody });
    assert.equal(mismatchRes.status, 409);
    assert.ok(!('accessCode' in mismatchBody), 'Project mismatch must not return an access code');
    console.log('LOCALHOST_WORKER_SCHEMA_EVIDENCE:', JSON.stringify(schemaEvidence));
    console.log('LOCALHOST_WORKER_REAL_PATH_SCHEMA_AND_PROJECT_MISMATCH: PASS');

    for (const r of results) {
      if (r.expectedPostCode) {
        assert.equal(r.postCode, r.expectedPostCode, `Expected ${r.email} postCode=${r.expectedPostCode}, got ${r.postCode}`);
      }
      if (r.reloadCode) {
        assert.equal(r.reloadCode, r.expectedPostCode, `Expected ${r.email} reloadCode=${r.expectedPostCode}, got ${r.reloadCode}`);
      }
    }
    // Account switching in the same browser context: blue1 -> logout -> gray -> logout -> blue2
    const switchCtx = await browser.newContext();
    const switchPage = await switchCtx.newPage();
    const switchSignIn = async (email, expectedCode) => {
      await switchPage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await switchPage.fill('input[type="email"]', email);
      await switchPage.click('button[type="submit"]');
      await switchPage.waitForSelector('input[type="password"]', { timeout: 10000 });
      await switchPage.fill('input[type="password"]', password);
      await switchPage.click('button[type="submit"]');
      await switchPage.waitForSelector('.global-header', { timeout: 15000 });
      const text = await switchPage.locator('.global-header').innerText();
      const match = text.match(/Code:\s*(Green|Blue|Gray|Red)/i);
      assert.equal(match?.[1], expectedCode, `Account switch ${email} expected ${expectedCode}, got ${match?.[1]}`);
      // Sign out via header button
      const signOutBtn = switchPage.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first();
      await signOutBtn.click();
      await switchPage.waitForURL('**/auth', { timeout: 15000 });
    };
    await switchSignIn('blue1@ftu.edu.vn', 'Blue');
    await switchSignIn('gray@gmail.com', 'Gray');
    await switchSignIn('blue2@gmail.com', 'Blue');
    await switchCtx.close();
    console.log('LOCALHOST_ACCOUNT_SWITCH: PASS');

    // Case A: BlueCode in authorized_emails WITHOUT a Firebase Auth account must NEVER auto-register
    const noAuthCtx = await browser.newContext();
    const noAuthPage = await noAuthCtx.newPage();
    await noAuthPage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await noAuthPage.fill('input[type="email"]', 'blue-no-auth@ftu.edu.vn');
    await noAuthPage.click('button[type="submit"]');
    await noAuthPage.waitForSelector('input[type="password"]', { timeout: 10000 });
    const noAuthStep2Text = await noAuthPage.locator('body').innerText();
    assert.match(noAuthStep2Text, /Access Code:\s*Blue/i);
    assert.match(noAuthStep2Text, /BlueCode verified — Enter your password to sign in/i);
    const noAuthUsernameCount = await noAuthPage.locator('input[placeholder*="Username"], input[placeholder*="Leave blank"]').count();
    assert.equal(noAuthUsernameCount, 0, 'blue-no-auth must hide Username input');
    await noAuthPage.fill('input[type="password"]', password);
    await noAuthPage.click('button[type="submit"]');
    await noAuthPage.waitForFunction(() => /Please contact the admin/i.test(document.body.innerText), null, { timeout: 10000 });
    assert.ok(noAuthPage.url().includes('/auth'), 'blue-no-auth must stay on /auth');
    const noAuthLookup = await lookupAuthAccounts(['blue-no-auth@ftu.edu.vn']);
    assert.equal(noAuthLookup.length, 0, 'blue-no-auth must NOT be auto-created in Firebase Auth');
    await noAuthCtx.close();
    console.log('LOCALHOST_BLUE_NO_AUTH_NO_AUTO_REGISTER: PASS');

    // Case B: BlueCode with wrong password shows error and creates zero duplicate accounts
    const wrongPwdCtx = await browser.newContext();
    const wrongPwdPage = await wrongPwdCtx.newPage();
    await wrongPwdPage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await wrongPwdPage.fill('input[type="email"]', 'blue1@ftu.edu.vn');
    await wrongPwdPage.click('button[type="submit"]');
    await wrongPwdPage.waitForSelector('input[type="password"]', { timeout: 10000 });
    assert.match(await wrongPwdPage.locator('body').innerText(), /Access Code:\s*Blue/i);
    assert.equal(await wrongPwdPage.locator('input[placeholder*="Username"], input[placeholder*="Leave blank"]').count(), 0);
    await wrongPwdPage.fill('input[type="password"]', 'WrongPassword999!');
    await wrongPwdPage.click('button[type="submit"]');
    await wrongPwdPage.waitForFunction(() => /Please contact the admin|Incorrect email or password/i.test(document.body.innerText), null, { timeout: 10000 });
    assert.ok(wrongPwdPage.url().includes('/auth'), 'Wrong password must remain on /auth');
    const wrongPwdLookup = await lookupAuthAccounts(['blue1@ftu.edu.vn']);
    assert.equal(wrongPwdLookup.length, 1);
    assert.equal(wrongPwdLookup[0].localId, uidBlueVerified);
    await wrongPwdCtx.close();
    console.log('LOCALHOST_BLUE_WRONG_PASSWORD: PASS');

    // Case E: Sole Admin pre-auth verified check on Step 2 (Access Code: Green, hides Username)
    const adminCheckCtx = await browser.newContext();
    const adminCheckPage = await adminCheckCtx.newPage();
    await adminCheckPage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await adminCheckPage.fill('input[type="email"]', 'keieszero2412@gmail.com');
    await adminCheckPage.click('button[type="submit"]');
    await adminCheckPage.waitForSelector('input[type="password"]', { timeout: 10000 });
    const adminStep2Text = await adminCheckPage.locator('body').innerText();
    assert.match(adminStep2Text, /Access Code:\s*Green/i);
    assert.match(adminStep2Text, /Admin verified — Enter your password to sign in/i);
    assert.equal(await adminCheckPage.locator('input[placeholder*="Username"], input[placeholder*="Leave blank"]').count(), 0);
    await adminCheckCtx.close();
    console.log('LOCALHOST_SOLE_ADMIN_STEP2_VERIFIED: PASS');

    // Case F: Changing email on Step 2 clears previous verified code cleanly (Blue -> Red -> Gray)
    const emailChangeCtx = await browser.newContext();
    const emailChangePage = await emailChangeCtx.newPage();
    await emailChangePage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await emailChangePage.fill('input[type="email"]', 'blue1@ftu.edu.vn');
    await emailChangePage.click('button[type="submit"]');
    await emailChangePage.waitForSelector('input[type="password"]', { timeout: 10000 });
    assert.match(await emailChangePage.locator('body').innerText(), /Access Code:\s*Blue/i);

    await emailChangePage.click('button:has-text("Use a different email")');
    await emailChangePage.fill('input[type="email"]', 'red@gmail.com');
    await emailChangePage.click('button[type="submit"]');
    await emailChangePage.waitForSelector('button:has-text("Use a different email")', { timeout: 10000 });
    assert.match(await emailChangePage.locator('body').innerText(), /Access Code:\s*Red/i);
    assert.equal(await emailChangePage.locator('input[type="password"]').count(), 0);

    await emailChangePage.click('button:has-text("Use a different email")');
    await emailChangePage.fill('input[type="email"]', 'gray@gmail.com');
    await emailChangePage.click('button[type="submit"]');
    await emailChangePage.waitForSelector('input[type="password"]', { timeout: 10000 });
    const grayAfterSwitch = await emailChangePage.locator('body').innerText();
    assert.match(grayAfterSwitch, /Access Code:\s*Gray/i);
    assert.match(grayAfterSwitch, /GrayCode verified — Enter your password to continue/i);
    assert.equal(await emailChangePage.locator('input[placeholder*="Username"]').count(), 0);
    await emailChangeCtx.close();
    console.log('LOCALHOST_EMAIL_SWITCH_NO_STALE_CODE: PASS');

    // Case G: Endpoint failure (network abort, HTTP 401/403/404/500/503, 409 mismatch, malformed JSON, invalid schema)
    // never fakes a code, distinguishes technical failure from NO_GRANT/Red, hides Username, and shows virtual-email notice
    const verifyUnverifiedCase = async (name, handler, expectedDetailRegex) => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.route('**/v1/auth/email-status', handler);
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.fill('input[type="email"]', 'blue1@ftu.edu.vn');
      await page.click('button[type="submit"]');
      await page.waitForSelector('input[type="password"]', { timeout: 10000 });
      const text = await page.locator('body').innerText();
      assert.match(text, /Access Code:\s*Unverified/i, `${name}: expected Access Code: Unverified`);
      assert.match(text, /Access status could not be verified — Enter your password to sign in/i, `${name}: expected unverified subtitle`);
      assert.match(text, /This does not mean the email lacks access\./i, `${name}: must state it does not mean email lacks access`);
      if (expectedDetailRegex) {
        assert.match(text, expectedDetailRegex, `${name}: expected detail ${expectedDetailRegex}`);
      }
      assert.ok(!/Access Code:\s*(Blue|Green|Gray|Red|None)/i.test(text), `${name}: must never fake an Access Code`);
      assert.equal(await page.locator('input[placeholder*="Username"]').count(), 0, `${name}: Username must stay hidden`);
      if (name === 'http_503') {
        await page.click('button:has-text("Forgot password?")');
        assert.match(await page.locator('body').innerText(), /no longer have access to this email/i);
        await page.click('button:has-text("Back to login")');
      }
      await ctx.close();
    };

    await verifyUnverifiedCase('network_abort', (route) => route.abort('failed'), /Network or CORS error/i);
    for (const status of [400, 401, 403, 404, 409, 429, 500, 503]) {
      await verifyUnverifiedCase(`http_${status}`, (route) => route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ error: `Simulated HTTP ${status}` }),
      }), new RegExp(`HTTP ${status}`));
    }
    await verifyUnverifiedCase('malformed_json', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{invalid-json',
    }), /returned an invalid response/i);
    await verifyUnverifiedCase('invalid_schema', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ accessCode: 'Blue', allowedToContinue: true }),
    }), /returned an invalid response/i);
    console.log('LOCALHOST_ENDPOINT_FAILURE_UNVERIFIED_NO_FAKE_CODE: PASS');

    // Bypass ON (bypassGrayCode: true): ungranted user gets Gray (never Blue); Blue user stays Blue
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.doc('settings/auth').set({ schemaVersion: 2, bypassGrayCode: true, bypassBlueCode: true });
      await db.doc('authorized_emails/bypass@zerocoder.admin').set({ bypassGrayCode: true, bypassBlueCode: true });
    });
    const bypassUngranted = await testLoginFlow('unmapped-gray-profile@gmail.com', 'Gray');
    assert.equal(bypassUngranted.postCode, 'Gray', `Bypass ON ungranted user expected Gray, got ${bypassUngranted.postCode}`);
    const bypassBlue = await testLoginFlow('blue1@ftu.edu.vn', 'Blue');
    assert.equal(bypassBlue.postCode, 'Blue', `Bypass ON Blue user expected Blue, got ${bypassBlue.postCode}`);
    console.log('LOCALHOST_BYPASS_GRAYCODE_ON: PASS');

    // Turning bypass OFF while signed in as bypass-granted Gray user immediately revokes GrayCode -> /unauthorized
    const bypassRevokeCtx = await browser.newContext();
    const bypassRevokePage = await bypassRevokeCtx.newPage();
    await bypassRevokePage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await bypassRevokePage.fill('input[type="email"]', 'unmapped-gray-profile@gmail.com');
    await bypassRevokePage.click('button[type="submit"]');
    await bypassRevokePage.waitForSelector('input[type="password"]', { timeout: 10000 });
    await bypassRevokePage.fill('input[type="password"]', password);
    await bypassRevokePage.click('button[type="submit"]');
    await bypassRevokePage.waitForSelector('.global-header', { timeout: 15000 });
    const beforeBypassOffText = await bypassRevokePage.locator('.global-header').innerText();
    assert.match(beforeBypassOffText, /Code:\s*Gray/i);

    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.doc('settings/auth').set({ schemaVersion: 2, bypassGrayCode: false, bypassBlueCode: false });
      await db.doc('authorized_emails/bypass@zerocoder.admin').set({ bypassGrayCode: false, bypassBlueCode: false });
    });
    await bypassRevokePage.waitForURL('**/unauthorized', { timeout: 15000 });
    await bypassRevokeCtx.close();
    console.log('LOCALHOST_BYPASS_OFF_LIVE_REVOCATION: PASS');

    // Real-time BlueCode revocation while signed in -> immediately redirects to /unauthorized (no stale cache)
    const revokeCtx = await browser.newContext();
    const revokePage = await revokeCtx.newPage();
    await revokePage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await revokePage.fill('input[type="email"]', 'blue1@ftu.edu.vn');
    await revokePage.click('button[type="submit"]');
    await revokePage.waitForSelector('input[type="password"]', { timeout: 10000 });
    await revokePage.fill('input[type="password"]', password);
    await revokePage.click('button[type="submit"]');
    await revokePage.waitForSelector('.global-header', { timeout: 15000 });
    const beforeRevokeText = await revokePage.locator('.global-header').innerText();
    assert.match(beforeRevokeText, /Code:\s*Blue/i);

    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`user_access/${uidBlueVerified}`).set({ code: 'Red', accessCode: 'Red', email: 'blue1@ftu.edu.vn' });
    });
    await revokePage.waitForURL('**/unauthorized', { timeout: 15000 });
    await revokeCtx.close();
    console.log('LOCALHOST_LIVE_REVOCATION: PASS');

    // Case C: Unknown email with bypassGrayCode=false under REAL firestore.rules -> Access Code: None (NO_GRANT), blocked at Step 2, 0 accounts created
    const newBlockedCtx = await browser.newContext();
    const newBlockedPage = await newBlockedCtx.newPage();
    await newBlockedPage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await newBlockedPage.fill('input[type="email"]', 'new-blocked@virtual.local');
    await newBlockedPage.click('button[type="submit"]');
    await newBlockedPage.waitForSelector('button:has-text("Use a different email")', { timeout: 10000 });
    const step2BlockedText = await newBlockedPage.locator('body').innerText();
    assert.ok(!/Account Verification Required/i.test(step2BlockedText), 'Step 2 must not show Account Verification Required');
    assert.match(step2BlockedText, /Access Code:\s*Red/i);
    assert.match(step2BlockedText, /Access Denied/i);
    assert.equal(await newBlockedPage.locator('input[type="password"]').count(), 0);
    assert.equal(await newBlockedPage.locator('input[placeholder*="Username"]').count(), 0);
    const newBlockedLookup = await lookupAuthAccounts(['new-blocked@virtual.local']);
    assert.equal(newBlockedLookup.length, 0, 'bypassGrayCode=false must NOT auto-register unknown email');
    await newBlockedCtx.close();
    console.log('LOCALHOST_GRAY_BYPASS_OFF_BLOCKED: PASS');

    // Case D: New GrayCode account creation with bypassGrayCode=true under REAL firestore.rules (NO permissive rule overrides!)
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.doc('settings/auth').set({ schemaVersion: 2, bypassGrayCode: true, bypassBlueCode: true });
      await db.doc('authorized_emails/bypass@zerocoder.admin').set({ bypassGrayCode: true, bypassBlueCode: true });
    });
    const newGrayCtx = await browser.newContext();
    const newGrayPage = await newGrayCtx.newPage();
    await newGrayPage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await newGrayPage.fill('input[type="email"]', 'new-gray-bypass@virtual.local');
    await newGrayPage.click('button[type="submit"]');
    await newGrayPage.waitForSelector('input[type="password"]', { timeout: 10000 });
    const newGrayStep2Text = await newGrayPage.locator('body').innerText();
    assert.match(newGrayStep2Text, /Access Code:\s*Gray/i);
    assert.match(newGrayStep2Text, /GrayCode verified — Enter your password to continue/i);
    assert.match(newGrayStep2Text, /Choose a Username/i);
    assert.equal(await newGrayPage.locator('input[placeholder="Username"]').count(), 1);
    await newGrayPage.fill('input[placeholder="Username"]', 'NewGrayUser');
    await newGrayPage.fill('input[type="password"]', password);
    await newGrayPage.click('button[type="submit"]');
    await newGrayPage.waitForSelector('.global-header', { timeout: 15000 });
    const newGrayHeader = await newGrayPage.locator('.global-header').innerText();
    assert.match(newGrayHeader, /Code:\s*Gray/i);
    const [registered] = await lookupAuthAccounts(['new-gray-bypass@virtual.local']);
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      const grant = (await db.doc('user_access/' + registered.localId).get()).data();
      assert.equal(grant.code, 'Gray');
      assert.equal(grant.grantedBy, 'bypass');
      await db.doc('settings/auth').set({ schemaVersion: 2, bypassGrayCode: false });
      await db.doc('authorized_emails/bypass@zerocoder.admin').set({ bypassGrayCode: false });
    });
    await newGrayPage.reload();
    await newGrayPage.waitForSelector('.global-header', { timeout: 15000 });
    assert.match(await newGrayPage.locator('.global-header').innerText(), /Code:\s*Gray/i);
    await newGrayPage.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first().click();
    await newGrayPage.waitForURL('**/auth', {timeout:15000});
    await newGrayCtx.close();
    const returning = await browser.newPage();
    await returning.goto(BASE_URL + '/auth');
    await returning.fill('input[type="email"]', 'new-gray-bypass@virtual.local');
    await returning.click('button[type="submit"]');
    await returning.fill('input[type="password"]', password);
    await returning.click('button[type="submit"]');
    await returning.waitForSelector('.global-header', {timeout:15000});
    assert.match(await returning.locator('.global-header').innerText(), /Code:\s*Gray/i);
    await returning.close();
    const blocked = await postEmailStatus({email:'blocked-after-lock@virtual.local'}, '198.51.100.103');
    assert.equal((await blocked.json()).registrationEligible, false);
    console.log('LOCALHOST_NEW_ACCOUNT_BYPASS_ON_GRAY: PASS');

    // Case H: Rate limiting & distinct-email enumeration burst on /v1/auth/email-status -> HTTP 429
    let rateLimited = false;
    for (let i = 0; i < 30; i++) {
      const res = await fetch(`${BASE_URL}/v1/auth/email-status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.99',
        },
        body: JSON.stringify({ email: `enum-probe-${i}@example.com` }),
      });
      if (res.status === 429) {
        rateLimited = true;
        break;
      }
      assert.equal(res.status, 200);
    }
    assert.equal(rateLimited, true, 'Expected HTTP 429 rate-limit response during distinct-email enumeration burst');
    console.log('LOCALHOST_RATE_LIMIT_429: PASS');

    // Case I: Changing email while previous request is in-flight & out-of-order stale response arriving after newer request
    const raceCtx = await browser.newContext();
    const racePage = await raceCtx.newPage();
    let slowBlueResolved = false;
    await racePage.route('**/v1/auth/email-status', async (route) => {
      const reqBody = JSON.parse(route.request().postData() || '{}');
      if (reqBody.email === 'blue2@gmail.com') {
        await new Promise((r) => setTimeout(r, 700));
        const resp = await route.fetch();
        await route.fulfill({ response: resp });
        slowBlueResolved = true;
        return;
      }
      await route.continue();
    });
    await racePage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await racePage.fill('input[type="email"]', 'blue2@gmail.com');
    await racePage.click('button[type="submit"]');
    // Change email BEFORE slow blue2@gmail.com response arrives, then submit red@gmail.com immediately
    await racePage.fill('input[type="email"]', 'red@gmail.com');
    await racePage.click('button[type="submit"]');
    await racePage.waitForSelector('button:has-text("Use a different email")', { timeout: 10000 });
    assert.match(await racePage.locator('body').innerText(), /Access Code:\s*Red/i);
    // Wait until the slow stale blue2@gmail.com response finishes and confirm it does NOT overwrite Red
    await racePage.waitForTimeout(900);
    assert.equal(slowBlueResolved, true, 'Expected delayed stale Blue response to settle during observation window');
    const raceBodyAfter = await racePage.locator('body').innerText();
    assert.match(raceBodyAfter, /Access Code:\s*Red/i);
    assert.ok(!/Access Code:\s*Blue/i.test(raceBodyAfter), 'Stale out-of-order Blue response must never overwrite Red');
    await raceCtx.close();
    console.log('LOCALHOST_RACE_EMAIL_CHANGE_AND_OUT_OF_ORDER: PASS');
  } finally {
    if (browser) await browser.close();
    if (viteProc?.pid) {
      if (process.platform === 'win32') {
        try {
          execSync(`taskkill /pid ${viteProc.pid} /T /F`, { stdio: 'ignore' });
        } catch {}
      } else {
        viteProc.kill('SIGTERM');
      }
    }
    await env.cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

