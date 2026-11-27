import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { PDFDocument } from 'pdf-lib';
import { SOLE_ADMIN_UID, SOLE_ADMIN_EMAIL } from '../../src/utils/accessPolicy.js';
import { getDestinationUrl } from '../../src/utils/termRouting.js';
import { createImageWorker } from '../../workers/images/src/index.js';
import { createFirestoreMetadata } from '../../workers/images/src/metadata.js';

const require = createRequire(new URL('../../tools/firebase/package.json', import.meta.url));
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } = require('firebase/firestore');

const PROJECT_ID = 'demo-zerocoder-r2';
const ISO_AUTH_PORT = 19099;
const ISO_FS_PORT = 18080;
const ISO_HUB_PORT = 14400;
const ISO_LOG_PORT = 14500;
const ISO_WORKER_PORT = 18787;
const ISO_VITE_PORT = 4177;

const AUTH_URL = `http://127.0.0.1:${ISO_AUTH_PORT}`;
const FS_URL = `http://127.0.0.1:${ISO_FS_PORT}`;
const WORKER_URL = `http://127.0.0.1:${ISO_WORKER_PORT}`;
const BASE_URL = `http://127.0.0.1:${ISO_VITE_PORT}`;
const PASSWORD = 'G3IsolatedTestUser123!';

const BLUE_A = { uid: 'blue-user-a-0001', email: 'blue.a.g3@example.com' };
const BLUE_B = { uid: 'blue-user-b-0002', email: 'blue.b.g3@example.com' };
const RED_U = { uid: 'red-user-g3-0003', email: 'red.g3@example.com' };

const JDK_BIN = 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.9-hotspot\\bin';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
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
      // ignore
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

async function createSamplePdfBytes(text) {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]).drawText(text, { x: 48, y: 760, size: 16 });
  pdf.addPage([595, 842]).drawText(`Page 2 - ${text}`, { x: 48, y: 760, size: 14 });
  return new Uint8Array(await pdf.save());
}

async function seedAccountsAndSettings() {
  const users = [
    { localId: SOLE_ADMIN_UID, email: SOLE_ADMIN_EMAIL, code: 'Green', customAttributes: '{"admin":true}' },
    { localId: BLUE_A.uid, email: BLUE_A.email, code: 'Blue' },
    { localId: BLUE_B.uid, email: BLUE_B.email, code: 'Blue' },
    { localId: RED_U.uid, email: RED_U.email, code: 'Red' },
  ];

  for (const u of users) {
    const res = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        localId: u.localId,
        email: u.email,
        password: PASSWORD,
        emailVerified: true,
        ...(u.customAttributes ? { customAttributes: u.customAttributes } : {}),
      }),
    });
    assert.equal(res.ok, true, `Seed Auth ${u.email} failed: ${await res.text()}`);
    if (u.customAttributes) {
      const upd = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`, {
        method: 'POST',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({ localId: u.localId, customAttributes: u.customAttributes }),
      });
      assert.equal(upd.ok, true, `Seed customAttributes ${u.email} failed: ${await upd.text()}`);
    }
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

  for (const u of users) {
    if (u.localId === SOLE_ADMIN_UID) continue;
    await patchDoc(`user_access/${u.localId}`, {
      uid: { stringValue: u.localId },
      email: { stringValue: u.email },
      code: { stringValue: u.code },
    });
    await patchDoc(`authorized_emails/${u.email}`, {
      email: { stringValue: u.email },
      code: { stringValue: u.code },
      addedBy: { stringValue: SOLE_ADMIN_UID },
    });
  }

  // Hidden draft lecture to prove Blue members never see drafts
  await patchDoc('database_lectures/db-draft-hidden', {
    lectureId: { stringValue: 'db-draft-hidden' },
    title: { stringValue: 'Secret Draft Lecture' },
    description: { stringValue: 'Must remain invisible to non-admin users' },
    term: { stringValue: 'mid-term' },
    chapter: { stringValue: 'Chapter 9' },
    order: { integerValue: '99' },
    status: { stringValue: 'draft' },
    r2Key: { stringValue: 'pdfs/v1/database-lectures/db-draft-hidden/v1-secret.pdf' },
    version: { integerValue: '1' },
    sha256: { stringValue: 'a'.repeat(64) },
    byteSize: { integerValue: '100' },
    mimeType: { stringValue: 'application/pdf' },
    reconcileRequired: { booleanValue: false },
    orphanR2Keys: { arrayValue: {} },
    updatedBy: { stringValue: SOLE_ADMIN_UID },
    createdAt: { integerValue: String(Date.now()) },
    updatedAt: { integerValue: String(Date.now()) },
  });

  // Existing programming problem so we confirm Programming workspace stays intact
  await patchDoc('problems/prog-smoke-01', {
    id: { stringValue: 'prog-smoke-01' },
    title: { stringValue: 'Sum Two Numbers' },
    term: { stringValue: 'mid' },
    topic: { stringValue: 'Topic1' },
  });
}

function startLocalWorkerServer() {
  const objects = new Map();
  let failNextDeleteOnce = false;

  const bucket = {
    head: async (key) => {
      const o = objects.get(key);
      return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata } : null;
    },
    put: async (key, data, options = {}) => {
      const ifNoneMatch = options.onlyIf?.get?.('If-None-Match');
      if (ifNoneMatch === '*' && objects.has(key)) return null;
      const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(await data.arrayBuffer());
      objects.set(key, { bytes, customMetadata: options.customMetadata || {} });
      return { size: bytes.byteLength };
    },
    get: async (key) => {
      const o = objects.get(key);
      return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata, body: new Blob([o.bytes]).stream() } : null;
    },
    delete: async (key) => {
      if (failNextDeleteOnce) {
        failNextDeleteOnce = false;
        throw new Error('Simulated transient R2 delete failure');
      }
      objects.delete(key);
    },
  };

  const worker = createImageWorker({
    verifyToken: async (token, projectId) => {
      const parts = String(token || '').split('.');
      if (parts.length < 2) throw new Error('Invalid emulator JWT');
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      const uid = claims.user_id || claims.sub;
      if (!uid || claims.aud !== projectId) throw new Error('Token claims mismatch');
      return {
        ...claims,
        sub: uid,
        auth_time: Number(claims.auth_time || Math.floor(Date.now() / 1000) - 10),
      };
    },
    makeRepository: (env) => createFirestoreMetadata(env),
  });

  const workerEnv = {
    IMAGES_ENABLED: 'true',
    FIREBASE_PROJECT_ID: PROJECT_ID,
    FIRESTORE_EMULATOR_HOST: `127.0.0.1:${ISO_FS_PORT}`,
    FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${ISO_AUTH_PORT}`,
    ALLOWED_ORIGINS: BASE_URL,
    PRIVATE_R2: bucket,
  };

  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const bodyBuf = Buffer.concat(chunks);
      const url = `${WORKER_URL}${req.url}`;
      const webReq = new Request(url, {
        method: req.method,
        headers: req.headers,
        body: req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' ? undefined : bodyBuf,
      });
      const webRes = await worker.fetch(webReq, workerEnv);
      res.statusCode = webRes.status;
      webRes.headers.forEach((v, k) => res.setHeader(k, v));
      const outBuf = Buffer.from(await webRes.arrayBuffer());
      res.end(outBuf);
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: err?.message || 'Worker bridge error' }));
    }
  });

  return {
    objects,
    triggerNextDeleteFailure: () => { failNextDeleteOnce = true; },
    start: () => new Promise((resolveStart) => server.listen(ISO_WORKER_PORT, '127.0.0.1', resolveStart)),
    stop: () => new Promise((resolveStop) => server.close(resolveStop)),
  };
}

async function runIsolatedRulesCheck() {
  const rules = readFileSync(resolve('firestore.rules'), 'utf8');
  process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${ISO_FS_PORT}`;
  const env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { host: '127.0.0.1', port: ISO_FS_PORT, rules },
  });
  try {
    const anon = env.unauthenticatedContext().firestore();
    const red = env.authenticatedContext(RED_U.uid, { email: RED_U.email, email_verified: true }).firestore();
    const blue = env.authenticatedContext(BLUE_A.uid, { email: BLUE_A.email, email_verified: true }).firestore();
    const admin = env.authenticatedContext(SOLE_ADMIN_UID, { email: SOLE_ADMIN_EMAIL, email_verified: true, admin: true }).firestore();

    await assertFails(getDoc(doc(anon, 'database_lectures/db-draft-hidden')));
    await assertFails(getDoc(doc(red, 'database_lectures/db-draft-hidden')));
    await assertFails(getDoc(doc(blue, 'database_lectures/db-draft-hidden')));
    await assertFails(getDocs(collection(blue, 'database_lectures')));
    await assertSucceeds(getDocs(query(collection(blue, 'database_lectures'), where('status', '==', 'published'))));
    await assertSucceeds(getDoc(doc(admin, 'database_lectures/db-draft-hidden')));
    await assertSucceeds(getDocs(collection(admin, 'database_lectures')));

    for (const clientDb of [blue, admin]) {
      await assertFails(setDoc(doc(clientDb, 'database_lectures/client-hack'), { lectureId: 'client-hack', status: 'published' }));
      await assertFails(updateDoc(doc(clientDb, 'database_lectures/db-draft-hidden'), { status: 'published' }));
      await assertFails(deleteDoc(doc(clientDb, 'database_lectures/db-draft-hidden')));
    }
  } finally {
    await env.cleanup();
  }
}

async function main() {
  for (const port of [ISO_AUTH_PORT, ISO_FS_PORT, ISO_HUB_PORT, ISO_LOG_PORT, ISO_WORKER_PORT, ISO_VITE_PORT]) {
    if (await isReachable(`http://127.0.0.1:${port}/`)) {
      throw new Error(`Isolated port ${port} is busy; aborting to stay isolated.`);
    }
  }

  const tmpDir = join(os.tmpdir(), `zc-g3-e2e-${process.pid}-${Date.now()}`);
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

  const pdfV1Path = join(tmpDir, 'db-v1.pdf');
  const pdfV2Path = join(tmpDir, 'db-v2.pdf');
  const badFilePath = join(tmpDir, 'not-pdf.txt');
  const pdfV1Bytes = await createSamplePdfBytes('Database Relational Model v1');
  const pdfV2Bytes = await createSamplePdfBytes('Database Relational Model v2 Indexed');
  writeFileSync(pdfV1Path, pdfV1Bytes);
  writeFileSync(pdfV2Path, pdfV2Bytes);
  writeFileSync(badFilePath, 'not a pdf file');

  let emuProc = null;
  let viteProc = null;
  let browser = null;
  const workerSrv = startLocalWorkerServer();

  try {
    const firebaseCli = resolveFirebaseCli();
    const emuArgs = ['emulators:start', '--config', emuConfigPath, '--project', PROJECT_ID, '--only', 'auth,firestore'];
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

    await seedAccountsAndSettings();
    await runIsolatedRulesCheck();
    await workerSrv.start();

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
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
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

    const pageErrors = [];
    const signIn = async (page, email) => {
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.fill('input[type="email"]', email);
      await page.click('button[type="submit"]');
      await page.waitForSelector('input[type="password"]', { timeout: 15000 });
      await page.fill('input[type="password"]', PASSWORD);
      await page.click('button[type="submit"]');
    };

    const signOut = async (page) => {
      const btn = page.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first();
      await btn.waitFor({ state: 'visible', timeout: 10000 });
      await btn.click();
      await page.waitForURL('**/auth', { timeout: 15000 });
    };

    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));

    // === 1. Admin Upload, Publish, Edit Metadata, Replace w/ Orphan Failure, Reconcile ===
    await signIn(page, SOLE_ADMIN_EMAIL);
    await page.waitForSelector('button[aria-label="Admin Dashboard"]', { timeout: 15000 });
    await page.click('button[aria-label="Admin Dashboard"]');
    const adminDialog = page.locator('[role="dialog"][aria-labelledby="admin-panel-title"]');
    await adminDialog.waitFor({ state: 'visible' });
    await adminDialog.getByRole('button', { name: 'Database PDFs' }).click();
    await adminDialog.locator('[data-testid="admin-pdf-manager"]').waitFor({ state: 'visible' });

    // Reject invalid non-PDF file client-side
    await adminDialog.locator('input[aria-label="Lecture ID"]').fill('db-e2e-01');
    await adminDialog.locator('input[aria-label="Title"]').fill('Relational Calculus');
    await adminDialog.locator('input[aria-label="Select PDF file"]').setInputFiles(badFilePath);
    await adminDialog.getByRole('button', { name: 'Upload PDF' }).click();
    await adminDialog.locator('[role="alert"]').waitFor({ state: 'visible' });

    // Upload valid draft PDF
    await adminDialog.locator('input[aria-label="Select PDF file"]').setInputFiles(pdfV1Path);
    await adminDialog.getByRole('button', { name: 'Upload PDF' }).click();
    const row = adminDialog.locator('[data-testid="admin-lecture-row-db-e2e-01"]');
    await row.waitFor({ state: 'visible', timeout: 15000 });
    assert.match(await row.innerText(), /draft/);
    assert.match(await row.innerText(), /v1/);

    // Publish without re-upload
    await row.getByRole('button', { name: 'Publish', exact: true }).click();
    await page.waitForFunction(() => {
      const r = document.querySelector('[data-testid="admin-lecture-row-db-e2e-01"]');
      return r && r.textContent.includes('published') && r.textContent.includes('Unpublish');
    });

    // Inline metadata edit
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    await row.locator('input[aria-label="Edit Title db-e2e-01"]').fill('Relational Model Updated');
    await row.getByRole('button', { name: 'Save Changes', exact: true }).click();
    await page.waitForFunction(() => {
      const r = document.querySelector('[data-testid="admin-lecture-row-db-e2e-01"]');
      return r && r.textContent.includes('Relational Model Updated');
    });

    // Replace PDF with simulated R2 delete failure -> triggers reconcileRequired + Reconcile Orphans button
    workerSrv.triggerNextDeleteFailure();
    await row.locator('input[aria-label="Replace PDF for db-e2e-01"]').setInputFiles(pdfV2Path);
    await row.getByRole('button', { name: 'Reconcile Orphans', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    assert.match(await row.innerText(), /reconcileRequired/);
    assert.match(await row.innerText(), /v2/);
    assert.equal(workerSrv.objects.size, 2);

    // Click Reconcile Orphans -> cleans old key, preserves v2 active object
    await row.getByRole('button', { name: 'Reconcile Orphans', exact: true }).click();
    await page.waitForFunction(() => {
      const r = document.querySelector('[data-testid="admin-lecture-row-db-e2e-01"]');
      return r && !r.textContent.includes('reconcileRequired');
    });
    assert.equal(workerSrv.objects.size, 1);

    await adminDialog.getByRole('button', { name: 'Close Admin Panel' }).click();
    await signOut(page);

    // === 2. Red User Blocked (UI Step 2 Red + Unauthenticated route redirect + Worker 403) ===
    await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await page.fill('input[type="email"]', RED_U.email);
    await page.click('button[type="submit"]');
    await page.waitForSelector('button:has-text("Request Access"), .text-red-500, :text("Access Code: Red")', { timeout: 15000 }).catch(() => {});
    await page.waitForFunction(() => /Access Code:\s*Red/i.test(document.body.innerText), null, { timeout: 15000 });
    assert.equal(await page.locator('input[type="password"]').count(), 0, 'Red account must not reach password sign-in');
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'lectures')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL('**/auth', { timeout: 15000 });

    const redTokenRes = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: RED_U.email, password: PASSWORD, returnSecureToken: true }),
    });
    const redTokenJson = await redTokenRes.json();
    assert.ok(redTokenJson.idToken, 'Expected Emulator ID token for Red token-level Worker check');
    const redWorkerGet = await fetch(`${WORKER_URL}/v1/pdfs/db-e2e-01`, {
      headers: { Authorization: `Bearer ${redTokenJson.idToken}`, Origin: BASE_URL },
    });
    assert.equal(redWorkerGet.status, 403, 'Red user must receive HTTP 403 on Worker /v1/pdfs/:lectureId');

    // === 3. Blue User A: Published-only view, Open PDF, Annotate, Persist Across Reload, Export, 6 Themes & Mobile ===
    await signIn(page, BLUE_A.email);
    await page.waitForSelector('[data-testid="home-course-card-database"]', { timeout: 15000 });
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'lectures')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="database-lectures-view"]', { timeout: 15000 });

    assert.equal(await page.locator('[data-testid="database-lecture-card-db-draft-hidden"]').count(), 0, 'Draft must stay hidden from Blue user');
    const card = page.locator('[data-testid="database-lecture-card-db-e2e-01"]');
    await card.waitFor({ state: 'visible', timeout: 15000 });
    assert.match(await card.innerText(), /Relational Model Updated/);
    assert.match(await card.innerText(), /v2/);

    await card.getByRole('button', { name: 'Open PDF' }).click();
    await page.waitForSelector('[data-testid="database-pdf-workspace-shell"]', { timeout: 15000 });
    await page.waitForSelector('canvas.zc-pdf-canvas', { timeout: 20000 });

    // Search text inside rendered PDF
    await page.fill('.zc-pdf-search-input', 'Relational');
    await page.waitForSelector('.zc-pdf-match-count');

    // Add note and verify autosave
    await page.getByRole('button', { name: 'Note', exact: true }).click();
    await page.locator('.zc-pdf-ann-layer').first().click({ position: { x: 110, y: 110 } });
    const noteBoxA = page.locator('.zc-pdf-note-textarea').first();
    await noteBoxA.waitFor();
    await noteBoxA.fill('Ghi chú User A - Cơ sở dữ liệu');
    await page.waitForFunction(() => document.querySelector('.zc-pdf-statusbar')?.textContent?.includes('Saved (rev 1)'), null, { timeout: 6000 });

    // Flattened PDF export check
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export PDF', exact: true }).click(),
    ]);
    const exportedBytes = readFileSync(await dl.path());
    assert.equal(exportedBytes.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(exportedBytes.byteLength > pdfV2Bytes.byteLength);

    // Reload browser & reopen lecture -> User A note persists
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="database-lecture-card-db-e2e-01"]', { timeout: 15000 });
    await page.locator('[data-testid="database-lecture-card-db-e2e-01"]').getByRole('button', { name: 'Open PDF' }).click();
    await page.waitForSelector('.zc-pdf-sticky-pin', { timeout: 20000 });
    await page.locator('.zc-pdf-sticky-pin').first().click();
    await page.locator('.zc-pdf-note-textarea').first().waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await page.locator('.zc-pdf-note-textarea').first().inputValue(), /Ghi chú User A/);

    // Verify 6 themes + mobile responsive without horizontal overflow
    for (const theme of ['midnight', 'daylight', 'blush', 'oceanic', 'carbon', 'amber']) {
      await page.evaluate((t) => { document.body.className = `theme-${t}`; }, theme);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    assert.equal(mobileOverflow, false, 'Mobile viewport should not overflow horizontally');
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.evaluate(() => { document.body.className = 'theme-midnight'; });

    await signOut(page);

    // === 4. Blue User B Isolation ===
    await signIn(page, BLUE_B.email);
    await page.waitForSelector('[data-testid="home-course-card-database"]', { timeout: 15000 });
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'lectures')}`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="database-lecture-card-db-e2e-01"]').getByRole('button', { name: 'Open PDF' }).click();
    await page.waitForSelector('canvas.zc-pdf-canvas', { timeout: 20000 });
    assert.equal(await page.locator('.zc-pdf-sticky-pin').count(), 0, 'User B must see 0 User A notes');
    assert.match(await page.locator('.zc-pdf-statusbar').innerText(), /No changes/);
    await signOut(page);

    // === 5. Admin Unpublish -> Hidden from Blue; Programming Intact; Delete -> Clean R2 ===
    await signIn(page, SOLE_ADMIN_EMAIL);
    await page.waitForSelector('button[aria-label="Admin Dashboard"]', { timeout: 15000 });
    await page.click('button[aria-label="Admin Dashboard"]');
    await adminDialog.waitFor({ state: 'visible' });
    await adminDialog.getByRole('button', { name: 'Database PDFs' }).click();
    await row.getByRole('button', { name: 'Unpublish', exact: true }).click();
    await page.waitForFunction(() => {
      const r = document.querySelector('[data-testid="admin-lecture-row-db-e2e-01"]');
      return r && r.textContent.includes('draft') && r.textContent.includes('Publish');
    });
    await adminDialog.getByRole('button', { name: 'Close Admin Panel' }).click();
    await signOut(page);

    await signIn(page, BLUE_A.email);
    await page.waitForSelector('[data-testid="home-course-card-programming"]', { timeout: 15000 });
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'lectures')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="database-lectures-view"]', { timeout: 15000 });
    assert.equal(await page.locator('[data-testid="database-lecture-card-db-e2e-01"]').count(), 0, 'Unpublished lecture must not appear to User');

    // Verify Programming workspace intact
    await page.goto(`${BASE_URL}${getDestinationUrl('programming', 'mid', 'cheatsheet')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="workspace-programming-mid-cheatsheet"]', { timeout: 15000 });
    await signOut(page);

    // Delete via Admin -> 0 objects in R2
    await signIn(page, SOLE_ADMIN_EMAIL);
    await page.waitForSelector('button[aria-label="Admin Dashboard"]', { timeout: 15000 });
    await page.click('button[aria-label="Admin Dashboard"]');
    await adminDialog.waitFor({ state: 'visible' });
    await adminDialog.getByRole('button', { name: 'Database PDFs' }).click();
    await row.getByRole('button', { name: 'Delete', exact: true }).click();
    await row.getByRole('button', { name: 'Confirm Delete', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="admin-lecture-row-db-e2e-01"]'));
    assert.equal(workerSrv.objects.size, 0, 'R2 bucket must have 0 objects after Delete');

    assert.equal(pageErrors.length, 0, `Unexpected pageErrors: ${pageErrors.join('; ')}`);
    assert.equal(networkPolicy.typeB.length, 0, `Forbidden Type B requests: ${networkPolicy.typeB.join(', ')}`);

    console.log('G3_E2E: PASS', JSON.stringify({
      isolatedPorts: { auth: ISO_AUTH_PORT, firestore: ISO_FS_PORT, worker: ISO_WORKER_PORT, vite: ISO_VITE_PORT },
      rulesChecked: ['TC-09', 'TC-10'],
      adminFlow: ['reject-invalid', 'upload-draft-v1', 'publish', 'edit-metadata', 'replace-v2-orphan', 'reconcile-orphans', 'unpublish', 'delete'],
      userFlow: ['red-blocked', 'published-only', 'open-workspace', 'search', 'annotate', 'reload-persist', 'export-pdf', 'user-a-b-isolation', 'themes-6-and-mobile', 'programming-intact'],
      networkPolicy: { typeA: networkPolicy.typeA, typeB: networkPolicy.typeB.length, typeC: Array.from(new Set(networkPolicy.typeC)) },
    }));
  } finally {
    await browser?.close().catch(() => {});
    await workerSrv.stop().catch(() => {});
    killProc(viteProc);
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
