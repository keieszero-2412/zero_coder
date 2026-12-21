import assert from 'node:assert/strict';
import { execSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { detectPromptLeaks } from '../../src/config/aiService.js';
import { getDestinationUrl } from '../../src/utils/termRouting.js';
import { resolveLocalWranglerCli, seedLocalSqlR2 } from '../../tools/sql/upload-local-r2.mjs';

function srgbToLuminance(rgbStr) {
  const m = rgbStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!m) return 0;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(rgb1, rgb2) {
  const l1 = srgbToLuminance(rgb1);
  const l2 = srgbToLuminance(rgb2);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

const PROJECT_ID = 'demo-zerocoder-r2';
const ISO_AUTH_PORT = 19099;
const ISO_FS_PORT = 18080;
const ISO_HUB_PORT = 14400;
const ISO_LOG_PORT = 14500;
const ISO_WORKER_PORT = 18787;
const ISO_MOCK_UPSTREAM_PORT = 18888;
const ISO_WRANGLER_INSPECTOR_PORT = 19229;
const ISO_VITE_PORT = 4177;

const AUTH_URL = `http://127.0.0.1:${ISO_AUTH_PORT}`;
const FS_URL = `http://127.0.0.1:${ISO_FS_PORT}`;
const WORKER_URL = `http://127.0.0.1:${ISO_WORKER_PORT}`;
const MOCK_UPSTREAM_URL = `http://127.0.0.1:${ISO_MOCK_UPSTREAM_PORT}`;
const BASE_URL = `http://127.0.0.1:${ISO_VITE_PORT}`;
const PASSWORD = 'AiPanelE2eUser123!';
const USER_BLUE = { uid: 'ai-blue-e2e-0001', email: 'blue.ai.e2e@example.com', code: 'Blue' };

const JDK_BIN = 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.9-hotspot\\bin';
const CHROME_PATH = process.env.CHROME_PATH || (
  process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
);
const STATIC_C_HOSTS = new Set(['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const THEMES = ['midnight', 'carbon', 'daylight', 'blush', 'amber', 'oceanic'];
const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'mobile', width: 390, height: 844 },
];
const SELECT_ALL_KEY = process.platform === 'darwin' ? 'Meta+a' : 'Control+a';

const runtimeDir = join(process.cwd(), 'tools', 'firebase', '.runtime');
const runtimeJavaBin = existsSync(runtimeDir)
  ? readdirSync(runtimeDir).map((name) => join(runtimeDir, name, 'bin')).find((p) => existsSync(join(p, 'java.exe')))
  : null;
const javaBin = runtimeJavaBin || (existsSync(JDK_BIN) ? JDK_BIN : null);
if (process.platform === 'win32' && javaBin && !String(process.env.PATH || '').includes(javaBin)) {
  process.env.PATH = `${javaBin};${process.env.PATH || ''}`;
}

function resolveFirebaseCli() {
  const script = [
    process.env.FIREBASE_CLI_PATH,
    process.env.APPDATA && join(process.env.APPDATA, 'npm', 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js'),
  ].find(p => p && existsSync(p));
  if (script) return { bin: process.execPath, prefixArgs: [resolve(script)] };

  // POSIX installations can expose a symlink or a standalone binary on PATH.
  if (process.platform !== 'win32') {
    const result = spawnSync('which', ['firebase'], { encoding: 'utf8' });
    const bin = result.stdout?.trim().split(/\r?\n/)[0];
    if (result.status === 0 && bin) return { bin: resolve(bin), prefixArgs: [] };
  }
  throw new Error('Firebase CLI not found. Set FIREBASE_CLI_PATH to the installed firebase.js.');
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
  const res = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      localId: USER_BLUE.uid,
      email: USER_BLUE.email,
      password: PASSWORD,
      emailVerified: true,
    }),
  });
  assert.equal(res.ok, true, `Seed Auth failed: ${await res.text()}`);

  const patchDoc = async (path, fields) => {
    const r = await fetch(`${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    assert.equal(r.ok, true, `Seed FS ${path} failed: ${await r.text()}`);
  };

  await patchDoc('settings/auth', {
    schemaVersion: { integerValue: '2' },
    bypassGrayCode: { booleanValue: false },
  });
  await patchDoc(`users/${USER_BLUE.uid}`, {
    uid: { stringValue: USER_BLUE.uid },
    email: { stringValue: USER_BLUE.email },
    username: { stringValue: 'blue_ai_e2e' },
  });
  await patchDoc(`user_access/${USER_BLUE.uid}`, {
    uid: { stringValue: USER_BLUE.uid },
    email: { stringValue: USER_BLUE.email },
    code: { stringValue: USER_BLUE.code },
    role: { stringValue: 'User' },
    updatedAt: { timestampValue: new Date().toISOString() },
  });
}

async function setCodeMirrorText(page, selector, text) {
  const cm = page.locator(selector).first();
  await cm.waitFor({ state: 'visible', timeout: 15000 });
  await cm.click();
  await page.keyboard.press(SELECT_ALL_KEY);
  await page.keyboard.press('Backspace');
  if (text) {
    await page.keyboard.insertText(text);
  }
}

async function getCodeMirrorText(page, selector) {
  return page.locator(selector).first().evaluate((el) =>
    Array.from(el.querySelectorAll('.cm-line')).map((line) => line.textContent || '').join('\n')
  );
}

async function main() {
  const firebaseCli = resolveFirebaseCli();
  for (const port of [ISO_AUTH_PORT, ISO_FS_PORT, ISO_HUB_PORT, ISO_LOG_PORT, ISO_WORKER_PORT, ISO_VITE_PORT]) {
    if (await isReachable(`http://127.0.0.1:${port}/`)) {
      throw new Error(`Isolated port ${port} is busy; aborting.`);
    }
  }

  const refFixture = JSON.parse(
    readFileSync(join(process.cwd(), 'tests', 'sql', 'fixtures', 'mock-test-1-reference-sql.json'), 'utf8')
  );
  const forbiddenRefSqlList = Object.values(refFixture.referenceSqlByQuestionId || refFixture.questions || refFixture)
    .map((v) => (typeof v === 'string' ? v : v?.referenceSql || v?.sql || ''))
    .filter((s) => s.length >= 10);
  assert.ok(forbiddenRefSqlList.length > 0, 'Expected non-empty reference SQL fixture');

  const tmpDir = join(os.tmpdir(), `zc-stage4b-ai-e2e-${Date.now()}`);
  const r2PersistDir = join(tmpDir, 'wrangler-r2');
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

  seedLocalSqlR2({
    rootDir: process.cwd(),
    sourceDir: '.local/sql-dbs',
    persistTo: r2PersistDir,
  });

  let emuProc = null;
  let mockUpstreamServer = null;
  let wranglerProc = null;
  let viteProc = null;
  let browser = null;

  const capturedAiRequests = [];
  let mockSeq = 0;
  let resolveSlowSwitchReceived = null;
  const slowSwitchReceivedPromise = new Promise((resolve) => { resolveSlowSwitchReceived = resolve; });
  let releaseSlowSwitch = null;
  const slowSwitchReleasePromise = new Promise((resolve) => { releaseSlowSwitch = resolve; });

  try {
    mockUpstreamServer = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { }
        const reqPath = String(req.url || '');
        const isGemini = reqPath.includes(':generateContent');
        const isOpenRouter = reqPath.startsWith('/api/v1/chat/completions');
        const providerId = isGemini ? 'gemini' : isOpenRouter ? 'openrouter' : 'groq';
        let modelId = body?.model || '';
        let sys = '';
        let user = '';
        if (isGemini) {
          assert.equal(reqPath.includes('?key='), false, 'Gemini upstream URL must NEVER contain ?key=');
          assert.equal(req.headers['x-goog-api-key'], 'e2e-mock-gemini-key', 'Worker must send x-goog-api-key header');
          const m = reqPath.match(/models\/([^:]+):generateContent/);
          modelId = m ? m[1] : 'gemini';
          sys = (body?.systemInstruction?.parts || []).map((p) => p?.text || '').join('\n');
          user = (body?.contents || []).filter((c) => c.role === 'user').map((c) => (c.parts || []).map((p) => p?.text || '').join('')).join('\n');
        } else {
          sys = (body?.messages || []).find((m) => m.role === 'system')?.content || '';
          user = (body?.messages || []).filter((m) => m.role === 'user').map((m) => m.content).join('\n');
        }
        mockSeq += 1;
        capturedAiRequests.push({ seq: mockSeq, providerId, modelId, systemPrompt: sys, userPrompt: user, raw: JSON.stringify(body) });

        if (user.includes('TRIGGER_CROSS_PROVIDER_429') && providerId === 'groq') {
          res.writeHead(429, { 'Retry-After': '1', 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: `Mock 429 on Groq ${modelId}` } }));
          return;
        }
        if (user.includes('TRIGGER_429_WATERFALL') && modelId === 'qwen/qwen3.8-27b') {
          res.writeHead(429, { 'Retry-After': '1', 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Mock 429 on primary model' } }));
          return;
        }

        const isDatabase = sys.includes('AI SQL & Database assistant');
        let reply;
        if (user.includes('TRIGGER_CROSS_PROVIDER_429')) {
          reply = `Cross-Provider Fallback Reply #${mockSeq} from ${modelId}: Đã chuyển sang Gemini thành công.\n\`\`\`sql\nSELECT TOP 5 ProductID, Name FROM SalesLT.Product;\n\`\`\``;
        } else if (user.includes('SLOW_SWITCH_MARKER')) {
          resolveSlowSwitchReceived?.();
          await slowSwitchReleasePromise;
          reply = `Slow switch reply for Q1 #${mockSeq}: SLOW_SWITCH_REPLY_Q1\n\`\`\`sql\nSELECT TOP 5 Name FROM SalesLT.Product;\n\`\`\``;
        } else if (sys.includes('FEEDBACK_8_ONE_LINE_TO_FOUR_LINE') || user.includes('FEEDBACK_8_ONE_LINE_TO_FOUR_LINE') || sys.includes('SELECT TOP 5 Name, Color, ListPrice FROM SalesLT.Product;')) {
          reply = `Feedback #8 SQL fix #${mockSeq}:\n\`\`\`sql\nSELECT TOP 5 Name, Color, ListPrice\nFROM SalesLT.Product\nWHERE Color = 'Red'\nORDER BY ListPrice DESC;\n\`\`\``;
        } else if (user.includes('TRIGGER_429_WATERFALL')) {
          reply = `Waterfall Fallback Reply #${mockSeq} from ${modelId}: Đã tự động chuyển model thành công.\n\`\`\`sql\nSELECT TOP 5 ProductID, Name FROM SalesLT.Product;\n\`\`\``;
        } else if (sys.includes('WIDE_MOBILE_DIFF')) {
          reply = `Wide mobile diff test:\n\`\`\`sql\nSELECT ProductID, Name, ProductNumber, Color, ListPrice, StandardCost, SellStartDate FROM SalesLT.Product WHERE Name = 'VERRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRY_LONG_TOKEN';\n\`\`\``;
        } else if (sys.includes('OVERSIZED_REWRITE_MARKER')) {
          reply = `Oversized SQL rewrite:\n\`\`\`sql\nSELECT a.col1\nFROM tbl_a a\nJOIN tbl_b b ON a.id = b.id\nJOIN tbl_c c ON b.id = c.id\nJOIN tbl_d d ON c.id = d.id\nWHERE a.x > 1\n  AND b.y < 2\n  AND c.z = 3\n  AND d.w IS NOT NULL\nGROUP BY a.col1;\n\`\`\``;
        } else if (sys.includes('SQL_LOCAL_EDIT_MARKER')) {
          reply = `Localized fix #${mockSeq} for SQL_LOCAL_EDIT_MARKER:\n\`\`\`sql\nSELECT TOP 5 ProductID, Name\nFROM SalesLT.Product -- SQL_LOCAL_EDIT_MARKER\nWHERE ListPrice >= 500;\n\`\`\``;
        } else if (isDatabase) {
          reply = `Mock SQL Reply #${mockSeq}: Kiểm tra lại cột và điều kiện WHERE trong truy vấn T-SQL hiện tại.\n\`\`\`sql\nSELECT TOP 5 ProductID, Name FROM SalesLT.Product;\n\`\`\``;
        } else if (sys.includes('PY_LIVE_TURN1')) {
          reply = `Mock Python Reply #${mockSeq}: Sửa giá trị trả về tối thiểu.\n\`\`\`python\ndef demo():\n    return 42  # PY_LIVE_TURN1_FIXED\n\`\`\``;
        } else if (sys.includes('PY_LIVE_TURN2')) {
          reply = `Mock Python Reply #${mockSeq}: Sửa bước 2 tối thiểu.\n\`\`\`python\ndef demo():\n    return 99  # PY_LIVE_TURN2_FIXED\n\`\`\``;
        } else {
          reply = `Mock Python Reply #${mockSeq}: Đây là gợi ý sửa tối thiểu cho đoạn code hiện tại của bạn.\n\`\`\`python\ndef fixed_fn():\n    return 42\n\`\`\``;
        }

        const responseBody = isGemini
          ? { candidates: [{ content: { parts: [{ text: reply }] } }] }
          : { choices: [{ message: { content: reply } }] };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(responseBody));
      });
    });
    await new Promise((resolve) => mockUpstreamServer.listen(ISO_MOCK_UPSTREAM_PORT, '127.0.0.1', resolve));

    let emuLogs = '';
    emuProc = spawn(
      firebaseCli.bin,
      [...firebaseCli.prefixArgs, 'emulators:start', '--config', emuConfigPath, '--project', PROJECT_ID, '--only', 'auth,firestore'],
      { cwd: tmpDir, stdio: 'pipe', env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' } }
    );
    let emuError;
    emuProc.once('error', error => { emuError = error; });
    emuProc.stdout.on('data', (d) => { emuLogs += d.toString(); });
    emuProc.stderr.on('data', (d) => { emuLogs += d.toString(); });

    await waitForCheck(
      'Isolated Auth & Firestore Emulators',
      async () => {
        if (emuError) throw emuError;
        if (emuProc.exitCode !== null || emuProc.signalCode) {
          throw new Error(`Firebase emulators exited before readiness (${emuProc.exitCode ?? emuProc.signalCode})\n${emuLogs}`);
        }
        return (await isReachable(`${AUTH_URL}/`)) && (await isReachable(`${FS_URL}/`));
      },
      120000,
      () => emuLogs
    );
    await seedEmulatorData();

    const wranglerCli = resolveLocalWranglerCli(process.cwd());
    let wranglerLogs = '';
    wranglerProc = spawn(
      process.execPath,
      [
        wranglerCli, 'dev',
        '--config', 'workers/images/wrangler.local.jsonc',
        '--local',
        '--ip', '127.0.0.1',
        '--port', String(ISO_WORKER_PORT),
        '--inspector-port', String(ISO_WRANGLER_INSPECTOR_PORT),
        '--persist-to', r2PersistDir,
        '--var', `FIREBASE_PROJECT_ID:${PROJECT_ID}`,
        '--var', `FIREBASE_AUTH_EMULATOR_HOST:127.0.0.1:${ISO_AUTH_PORT}`,
        '--var', `FIRESTORE_EMULATOR_HOST:127.0.0.1:${ISO_FS_PORT}`,
        '--var', `ALLOWED_ORIGINS:${BASE_URL}`,
        '--var', 'ENVIRONMENT:local',
        '--var', `AI_UPSTREAM_MOCK_ORIGIN:${MOCK_UPSTREAM_URL}`,
        '--var', 'AI_RATE_LIMIT_PER_MIN:60',
        '--var', 'GROQ_API_KEY:e2e-mock-groq-key',
        '--var', 'GEMINI_API_KEY:e2e-mock-gemini-key',
        '--var', 'OPENROUTER_API_KEY:e2e-mock-or-key',
      ],
      { stdio: 'pipe', env: { ...process.env, CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_ACCOUNT_ID: '' } }
    );
    wranglerProc.stdout.on('data', (d) => { wranglerLogs += d.toString(); });
    wranglerProc.stderr.on('data', (d) => { wranglerLogs += d.toString(); });
    await waitForCheck('Isolated Wrangler', () => isReachable(`${WORKER_URL}/v1/health`), 45000, () => wranglerLogs);

    let viteLogs = '';
    viteProc = spawn(
      process.execPath,
      [join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(ISO_VITE_PORT), '--strictPort', '--mode', 'local-emulator'],
      {
        cwd: process.cwd(),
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
    await waitForCheck('Isolated Vite', () => isReachable(`${BASE_URL}/auth`), 45000, () => viteLogs);

    // Verify unauthenticated direct call to Worker /v1/ai/chat returns 401
    const unauthAiRes = await fetch(`${WORKER_URL}/v1/ai/chat`, {
      method: 'POST',
      headers: { Origin: BASE_URL, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    });
    assert.equal(unauthAiRes.status, 401, 'Unauthenticated /v1/ai/chat must return 401');

    browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });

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

    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const pageErrors = [];
    page.on('pageerror', (e) => {
      pageErrors.push(e.message);
      console.error('[AI-E2E][pageerror]', e.message);
    });

    // Sign in
    await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await page.fill('input[type="email"]', USER_BLUE.email);
    await page.click('button[type="submit"]');
    await page.waitForSelector('input[type="password"]', { timeout: 15000 });
    await page.fill('input[type="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForSelector('[data-testid="home-course-card-database"]', { timeout: 15000 });

    // === 1. Fix 1: Active Mock Test 1 Full-Viewport Banner State Machine ===
    console.log('[AI-E2E] 1. Database Mock Test 1 banner state machine & dynamic header height...');
    await page.goto(`${BASE_URL}/?course=database&term=final&tool=tests`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid^="db-test-item-"]', { timeout: 15000 });
    assert.equal(await page.locator('.zc-ws-header').isVisible(), true, 'Banner MUST be visible on test list');

    await page.locator('[data-testid^="db-test-item-"]').first().click();
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 15000 });

    const activeGeometry = await page.evaluate(() => {
      const banner = document.querySelector('.zc-ws-header');
      const hdr = document.querySelector('.global-header')?.getBoundingClientRect();
      const ws = document.querySelector('[data-testid="db-mock-test-workspace"]')?.getBoundingClientRect();
      const cssVar = getComputedStyle(document.documentElement).getPropertyValue('--zc-header-height').trim();
      return {
        bannerPresent: Boolean(banner),
        headerBottom: hdr ? hdr.bottom : null,
        wsTop: ws ? ws.top : null,
        wsBottom: ws ? ws.bottom : null,
        innerHeight: window.innerHeight,
        cssVar,
      };
    });
    assert.equal(activeGeometry.bannerPresent, false, 'Top banner MUST be hidden in active Mock Test 1');
    assert.ok(
      Math.abs(activeGeometry.wsTop - activeGeometry.headerBottom) <= 2,
      `Workspace top (${activeGeometry.wsTop}) must sit flush with headerBottom (${activeGeometry.headerBottom})`
    );
    assert.ok(
      activeGeometry.wsBottom <= activeGeometry.innerHeight + 1,
      `Workspace bottom (${activeGeometry.wsBottom}) must fit within innerHeight (${activeGeometry.innerHeight})`
    );

    // Return via All Questions -> banner returns
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid^="db-test-item-"]', { timeout: 10000 });
    assert.equal(await page.locator('.zc-ws-header').isVisible(), true, 'Banner MUST return on All Questions');

    // Re-enter Q1 -> reload -> returns cleanly to test list with banner visible
    await page.locator('[data-testid^="db-test-item-"]').first().click();
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid^="db-test-item-"]', { timeout: 15000 });
    assert.equal(await page.locator('.zc-ws-header').isVisible(), true, 'Reload returns cleanly to test list with banner');

    // Re-enter Q1 for Stage 4b & 4c AI checks
    await page.locator('[data-testid^="db-test-item-"]').first().click();
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 15000 });

    // === 2. D1 + Stage 4b on Database Mock Test 1 (mode: 'test') ===
    console.log('[AI-E2E] 2. Database Mock Test AI streaming, zero re-typing, inline Accept/Reject, test-mode cap & zero-leak...');
    const sqlLocalA = 'SELECT TOP 5 ProductID, Name\nFROM SalesLT.Product -- SQL_LOCAL_EDIT_MARKER\nWHERE ListPrice > 500;';
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', sqlLocalA);
    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 10000 });

    await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
    await page.waitForSelector('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant, [data-testid="ai-chat-error"]', { timeout: 10000 });
    const errVisible = await page.locator('[data-testid="ai-chat-error"]').isVisible();
    if (errVisible) {
      throw new Error(`AI chat error visible instead of reply: ${await page.locator('[data-testid="ai-chat-error"]').innerText()}`);
    }
    const dbT1Len = await page.evaluate(() => {
      const bubbles = document.querySelectorAll('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant');
      return bubbles[bubbles.length - 1]?.innerText.length || 0;
    });
    await page.waitForTimeout(250);
    const dbT2Len = await page.evaluate(() => {
      const bubbles = document.querySelectorAll('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant');
      return bubbles[bubbles.length - 1]?.innerText.length || 0;
    });
    assert.ok(dbT2Len > dbT1Len, `Expected progressive typing on new reply (t1=${dbT1Len}, t2=${dbT2Len})`);

    // Localized edit in Mock Test 1 MUST stage ai-fix-review-bar -> Reject restores byte-for-byte original
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 8000 });
    await page.click('[data-testid="ai-fix-reject"]');
    assert.equal(await page.locator('[data-testid="ai-fix-review-bar"]').isVisible(), false, 'Reject hides review bar');
    const sqlRestored = await page.locator('.zc-sql-codemirror-wrap .cm-content').first().innerText();
    assert.equal(sqlRestored.replace(/\r/g, '').trim(), sqlLocalA.trim(), 'Reject must restore SQL byte-for-byte');

    // Wait for completion, close & reopen -> renders full text immediately at t0
    try {
      await page.waitForFunction(
        () => (document.querySelector('[data-testid="db-test-ai-panel"]')?.innerText || '').includes('Accept'),
        null,
        { timeout: 10000 }
      );
    } catch (err) {
      const panelTxt = await page.locator('[data-testid="db-test-ai-panel"]').innerText().catch(() => '');
      throw new Error(`${err.message} | panelText=${JSON.stringify(panelTxt)}`);
    }
    await page.waitForTimeout(150);
    const dbFullLen = await page.evaluate(() => {
      const bubbles = document.querySelectorAll('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant');
      return bubbles[bubbles.length - 1]?.innerText.length || 0;
    });
    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForTimeout(150);
    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 10000 });
    const dbReopenT0Len = await page.evaluate(() => {
      const bubbles = document.querySelectorAll('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant');
      return bubbles[bubbles.length - 1]?.innerText.length || 0;
    });
    assert.equal(dbReopenT0Len, dbFullLen, `Reopening AI must render full history immediately at t0 (expected ${dbFullLen}, got ${dbReopenT0Len})`);

    // PL6-P3: Empty and comment-only editor on Debug SQL -> shows English prompt and sends ZERO AI requests
    const aiReqCountBeforeEmpty = capturedAiRequests.length;
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', '');
    await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="db-test-ai-panel"]')?.innerText || '').includes('Enter your SQL query before using Debug.'),
      null,
      { timeout: 5000 }
    );
    assert.equal(capturedAiRequests.length, aiReqCountBeforeEmpty, 'PL6-P3: Empty editor Debug SQL must send 0 AI requests');

    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', '-- single line comment\n/* block comment */');
    await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
    await page.waitForFunction(
      () => {
        const txt = document.querySelector('[data-testid="db-test-ai-panel"]')?.innerText || '';
        return txt.split('Enter your SQL query before using Debug.').length - 1 >= 2;
      },
      null,
      { timeout: 5000 }
    );
    assert.equal(capturedAiRequests.length, aiReqCountBeforeEmpty, 'PL6-P3: Comment-only editor Debug SQL must send 0 AI requests');

    // PL6 K2: Oversized & 1->4 line Debug SQL at 0 failed Checks stages diff directly -> Reject keeps original bytes, Accept updates editor
    const oversizedOrig = 'SELECT ProductID FROM SalesLT.Product -- OVERSIZED_REWRITE_MARKER';
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', oversizedOrig);
    await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 8000 });
    const lastDebugSysPrompt = capturedAiRequests[capturedAiRequests.length - 1]?.systemPrompt || '';
    assert.equal(lastDebugSysPrompt.includes('Do NOT dump a complete final SQL solution'), false, 'PL6 K2: Debug SQL system prompt must allow complete minimal SQL fix');
    await page.click('[data-testid="ai-fix-reject"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { state: 'detached', timeout: 5000 });
    assert.equal(
      (await getCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content')).trim(),
      oversizedOrig,
      'PL6 K2: Reject preserves original SQL bytes after oversized Debug SQL'
    );

    const feedback8Orig = 'SELECT TOP 5 Name, Color, ListPrice FROM SalesLT.Product;';
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', feedback8Orig);
    const fb8DebugPrevCount = await page.locator('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant').count();
    await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
    await page.waitForFunction(
      (minCount) => {
        const bubbles = document.querySelectorAll('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant');
        const last = bubbles[bubbles.length - 1]?.innerText || '';
        return bubbles.length >= minCount && last.includes('ORDER BY ListPrice DESC;') && last.includes('Accept');
      },
      fb8DebugPrevCount + 1,
      { timeout: 10000 }
    );
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 5000 });
    await page.click('[data-testid="ai-fix-accept"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { state: 'detached', timeout: 5000 });
    const afterK2Accept = await getCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content');
    assert.ok(afterK2Accept.includes("WHERE Color = 'Red'"), 'PL6 K2: Accept applies staged 4-line SQL fix from Debug SQL');

    // H2 E2E (Feedback #8): Apply Fix button in chat opens Confirm -> Reject/Accept (byte-for-byte)
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', feedback8Orig);
    const fb8ApplyBtn = page.locator('[data-testid="db-test-ai-panel"] [data-testid="ai-apply-sql-fix-btn"]').last();
    assert.equal(await fb8ApplyBtn.isDisabled(), false, 'H2: Apply Fix must be enabled for 1->4 line SQL fix');
    await fb8ApplyBtn.click();
    await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
    await page.locator('[role="alertdialog"] button:has-text("Cancel")').click();
    assert.equal(await page.locator('[data-testid="ai-fix-review-bar"]').isVisible(), false, 'H2: Canceling confirm does not stage diff');
    await fb8ApplyBtn.click();
    await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
    await page.locator('[role="alertdialog"] button:has-text("Confirm")').click();
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 5000 });
    await page.click('[data-testid="ai-fix-reject"]');
    const afterFb8Reject = await getCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content');
    assert.equal(afterFb8Reject, feedback8Orig, 'H2: Reject keeps 1-line SQL byte-for-byte without trimming');
    await fb8ApplyBtn.click();
    await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 });
    await page.locator('[role="alertdialog"] button:has-text("Confirm")').click();
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 5000 });
    await page.click('[data-testid="ai-fix-accept"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { state: 'detached', timeout: 5000 });
    const afterFb8Accept = await getCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content');
    assert.ok(afterFb8Accept.includes("WHERE Color = 'Red'"), 'H2: Accept applies 4-line SQL fix');

    // H2 E2E: empty editor -> Apply Fix is disabled with aria-disabled="true", tooltip, and 0 toasts
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', '');
    await page.waitForTimeout(80);
    assert.equal(await fb8ApplyBtn.isDisabled(), true, 'H2: Apply Fix must be disabled when editor is empty');
    assert.equal(await fb8ApplyBtn.getAttribute('aria-disabled'), 'true', 'H2: Apply Fix must set aria-disabled="true" when disabled');
    const disabledTitle = (await fb8ApplyBtn.getAttribute('title')) || '';
    assert.ok(disabledTitle.length > 5, 'H2: Disabled Apply Fix must expose Vietnamese tooltip reason');
    await fb8ApplyBtn.click({ force: true }).catch(() => {});
    await page.waitForTimeout(80);
    const emptyToasts = await page.locator('[role="status"][aria-live="polite"]').allInnerTexts();
    assert.deepEqual(
      emptyToasts.filter((t) => /gợi ý|vượt|apply fix|trình soạn|editor|rỗng|staged/i.test(t)),
      [],
      `H2: Disabled Apply Fix must emit 0 toasts (toasts=${JSON.stringify(emptyToasts)})`
    );

    // Mobile 390x844 wide-diff review bar overflow check on Mock Test 1
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', 'SELECT ProductID FROM SalesLT.Product -- WIDE_MOBILE_DIFF');
    await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 8000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const mobileDiffOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(mobileDiffOverflow, false, 'Mobile 390x844 with wide diff review bar must have overflowX === false');
    await page.setViewportSize({ width: 1280, height: 800 });

    // Switching question discards unaccepted staged edit cleanly
    await page.locator('button:has-text("Next")').first().click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-testid="ai-fix-review-bar"]').isVisible(), false, 'Question switch discards staged edit');

    // H1 E2E (SQL Mock Test): Q1 had chat history -> Q2 (never chatted) must be empty, stay empty after reload, and preserve Q1 on return
    const q2PanelText = await page.locator('[data-testid="db-test-ai-panel"] .learning-ai-chat-messages').innerText();
    assert.equal(q2PanelText.includes('Localized fix'), false, 'H1 SQL: Q2 AI panel must not show Q1 history');
    assert.equal(q2PanelText.includes('How can I help you?'), true, 'H1 SQL: Q2 AI panel must show empty state');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="db-test-item-db-mock1-q02"]', { timeout: 15000 });
    await page.click('[data-testid="db-test-item-db-mock1-q02"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 15000 });
    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 10000 });
    const q2AfterReloadText = await page.locator('[data-testid="db-test-ai-panel"] .learning-ai-chat-messages').innerText();
    assert.equal(q2AfterReloadText.includes('How can I help you?'), true, 'H1 SQL: Q2 must remain empty after reload');
    assert.equal(q2AfterReloadText.includes('Localized fix'), false, 'H1 SQL: Q2 must not inherit Q1 history after reload');
    await page.locator('button:has-text("Prev")').first().click();
    await page.waitForTimeout(200);
    const q1RestoredText = await page.locator('[data-testid="db-test-ai-panel"] .learning-ai-chat-messages').innerText();
    assert.equal(q1RestoredText.includes('Localized fix'), true, 'H1 SQL: Returning to Q1 must preserve Q1 chat history');

    // H1 E2E (SQL Mock Test): switch Q1 -> Q2 while Q1 AI response is in flight
    const q1AiInput = page.locator('[data-testid="db-test-ai-panel"] input[type="text"]');
    await q1AiInput.fill('SLOW_SWITCH_MARKER');
    await q1AiInput.press('Enter');
    await slowSwitchReceivedPromise;
    await page.locator('button:has-text("Next")').first().click();
    await page.waitForTimeout(100);
    const q2AiInput = page.locator('[data-testid="db-test-ai-panel"] input[type="text"]');
    await q2AiInput.fill('draft on Q2');
    assert.equal(await q2AiInput.isDisabled(), false, 'H1 SQL: Q2 input must remain interactive while Q1 is loading');
    assert.equal(await page.locator('[data-testid="db-test-ai-panel"] button[type="submit"]').isDisabled(), false, 'H1 SQL: Q2 send button must not be stuck loading when Q2 has draft input');
    await q2AiInput.fill('');
    releaseSlowSwitch();
    await page.waitForTimeout(300);
    const q2LateText = await page.locator('[data-testid="db-test-ai-panel"] .learning-ai-chat-messages').innerText();
    assert.equal(q2LateText.includes('SLOW_SWITCH_REPLY_Q1'), false, 'H1 SQL: Late Q1 AI reply must not appear in Q2');
    assert.equal(await page.locator('[data-testid="ai-fix-review-bar"]').isVisible(), false, 'H1 SQL: Late Q1 reply must not stage fix onto Q2');
    await page.locator('button:has-text("Prev")').first().click();
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="db-test-ai-panel"] .learning-ai-chat-messages')?.innerText || '').includes('SLOW_SWITCH_REPLY_Q1'),
      null,
      { timeout: 5000 }
    );
    const q1SlowCount = await page.evaluate(() => {
      const txt = document.querySelector('[data-testid="db-test-ai-panel"] .learning-ai-chat-messages')?.innerText || '';
      return txt.split('SLOW_SWITCH_REPLY_Q1').length - 1;
    });
    assert.equal(q1SlowCount, 1, 'H1 SQL: Slow reply for Q1 must be persisted into Q1 exactly once');

    const dbReqs = capturedAiRequests.filter((r) => r.systemPrompt.includes('AI SQL & Database assistant'));
    assert.ok(dbReqs.length >= 2, `Expected >=2 Database AI requests, got ${dbReqs.length}`);
    assert.ok(dbReqs[0].systemPrompt.includes('SQL_LOCAL_EDIT_MARKER'), 'Turn 1 must send live SQL_LOCAL_EDIT_MARKER');
    assert.ok(dbReqs[1].systemPrompt.includes('OVERSIZED_REWRITE_MARKER'), 'Turn 2 must send updated live OVERSIZED_REWRITE_MARKER');
    assert.ok(!dbReqs[0].systemPrompt.includes('```python'), 'Database AI prompt must NOT include python fence');
    assert.ok(dbReqs[0].systemPrompt.includes('TEST MODE DEBUG SQL RULES'), 'PL6 K2: Debug SQL request must use test-mode Debug SQL rules');
    const freeChatDbReq = dbReqs.find((r) => r.userPrompt.includes('SLOW_SWITCH_MARKER'));
    assert.ok(freeChatDbReq?.systemPrompt.includes('ANTI-SPOILER TEST MODE RULES'), 'PL6 K2: Free chat in Mock Test must still include anti-spoiler rules');

    for (const req of dbReqs) {
      const leakCheck = detectPromptLeaks(req.raw, forbiddenRefSqlList);
      assert.ok(leakCheck.patternCount > 0, 'Leak check must inspect non-zero patterns');
      assert.equal(leakCheck.leaked, false, `Detected leaked reference SQL in request #${req.seq}: ${leakCheck.matches.join(', ')}`);
    }
    const positiveControl = detectPromptLeaks(`-- comment\n${forbiddenRefSqlList[0].toUpperCase()}`, forbiddenRefSqlList);
    assert.equal(positiveControl.leaked, true, 'Positive control must catch leaked referenceSql');

    // BL-06 E2E: AI chat history and context label must be scoped per set (bidirectional + same-set + reload persistence)
    console.log('[AI-E2E] 2b. BL-06 set-scoped AI chat history & context label (Mock Test 1 <-> Gen 4, Gen 2 <-> Gen 3, Q1 <-> Q2, reload)...');
    const getAiStorageKeys = async () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('zerocoder_sql_mock_ai_chat_')));
    const bl06MockReqs = [];
    await page.route('**/v1/ai/chat', async (route) => {
      const reqBody = route.request().postDataJSON();
      bl06MockReqs.push(reqBody);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: `Mock BL-06 scoped reply #${bl06MockReqs.length}`,
          provider: 'groq',
          model: 'qwen/qwen3.8-27b',
        }),
      });
    });
    const sendAiChatAndWait = async (marker) => {
      const prevAssistantCount = await page.locator('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant').count();
      const input = page.locator('[data-testid="db-test-ai-panel"] input[type="text"]');
      await input.fill(marker);
      await input.press('Enter');
      await page.waitForFunction(
        ({ minCount }) => document.querySelectorAll('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant').length >= minCount,
        { minCount: prevAssistantCount + 1 },
        { timeout: 10000 }
      );
      await page.waitForTimeout(200);
    };

    const quizPanel = page.getByTestId('db-test-ai-panel');
    const quizMessages = quizPanel.locator('.learning-ai-chat-messages');
    const openQuiz = async (n) => {
      await page.getByTestId(`db-test-item-db-quiz${n}-q01`).click();
      await page.getByTestId('db-test-ai-btn').click();
      await quizPanel.getByText(`Quiz ${n} · Q1`, { exact: false }).first().waitFor();
    };
    const allQuestions = () => page.getByTestId('db-test-back-btn').click();
    await allQuestions();
    await openQuiz(9);
    await sendAiChatAndWait('ProductsOver100');
    await allQuestions();
    await openQuiz(11);
    assert.equal(await quizMessages.locator('.ai-chat-bubble').count(), 0);
    await page.goto(`${BASE_URL}/?course=database&term=final&tool=tests`);
    await openQuiz(11);
    assert.equal(await quizMessages.locator('.ai-chat-bubble').count(), 0);
    await allQuestions();
    await openQuiz(9);
    assert.match(await quizMessages.innerText(), /ProductsOver100/);
    await page.getByTestId('db-test-next-btn').click();
    await quizPanel.getByText('Quiz 9 · Q2', { exact: false }).first().waitFor();
    assert.equal(await quizMessages.locator('.ai-chat-bubble').count(), 0);
    await page.getByTestId('db-test-prev-btn').click();
    await quizMessages.getByText('ProductsOver100').waitFor();
    await page.reload();
    await openQuiz(9);
    assert.match(await quizMessages.innerText(), /ProductsOver100/);
    console.log('[AI-E2E] Quiz navigation, direct list URL and reload passed');
    await allQuestions();

    // Legacy rows without IDs get identical fallback IDs for equal-length messages.
    await page.evaluate((uid) => {
      for (const [n, q, content] of [[11, 1, 'old-one'], [11, 2, 'old-two'], [12, 1, 'old-12']]) {
        localStorage.setItem(`zerocoder_sql_mock_ai_chat_${uid}_database-quiz-${n} · db-quiz${n}-q0${q}`,
          JSON.stringify([{ role: 'user', content }]));
      }
    }, USER_BLUE.uid);
    await openQuiz(12);
    assert.match(await quizMessages.innerText(), /old-12/);
    await allQuestions();
    await openQuiz(11);
    await quizMessages.getByText('old-one').waitFor();
    const staleRender = await quizPanel.evaluateHandle((panel) => {
      const result = { stale: false };
      const observer = new MutationObserver(() => {
        if (panel.textContent.includes('Quiz 11 · Q2')) {
          result.stale = panel.textContent.includes('old-one');
          observer.disconnect();
        }
      });
      observer.observe(panel, { childList: true, characterData: true, subtree: true });
      return result;
    });
    await page.getByTestId('db-test-next-btn').click();
    await quizMessages.getByText('old-two').waitFor();
    assert.equal(await staleRender.evaluate((result) => result.stale), false, 'Q2 must never render Q1 text');
    await allQuestions();
    await page.getByTestId('db-test-item-db-mock1-q01').click();
    await page.getByTestId('db-test-ai-btn').click();

    const mockKeysBefore = await getAiStorageKeys();
    assert.ok(mockKeysBefore.some((k) => k.endsWith('_MockTest1 · Q1')), `BL-06: Mock Test 1 Q1 must keep legacy key MockTest1 · Q1 (got ${JSON.stringify(mockKeysBefore)})`);
    assert.ok(
      (await page.locator('[data-testid="db-test-ai-panel"]').innerText()).includes('Mock test 1 · Q1'),
      'BL-06: Mock Test 1 Q1 AI label must be Mock test 1 · Q1'
    );

    // Test 1 has a separate history even though both exams start at Q1.
    await page.getByTestId('db-test-back-btn').click();
    await page.getByTestId('db-test-item-db-test1-q01').click();
    await page.getByTestId('db-test-ai-btn').click();
    const test1Panel = await page.getByTestId('db-test-ai-panel').innerText();
    assert.ok(test1Panel.includes('Test 1 · Q1') && !test1Panel.includes('Localized fix'));
    await sendAiChatAndWait('BL06_TEST1_Q1_MARKER');
    const test1Answers = JSON.parse(readFileSync(new URL('../sql/fixtures/test-1-reference-sql.json', import.meta.url))).referenceSqlByQuestionId;
    const request = JSON.stringify(bl06MockReqs.at(-1)).replace(/\\[rnt]/g, ' ');
    assert.ok(request.includes('BL06_TEST1_Q1_MARKER'));
    const leak = detectPromptLeaks(request, Object.values(test1Answers));
    assert.equal(leak.patternCount, 10);
    assert.equal(leak.leaked, false);

    await page.getByTestId('db-test-back-btn').click();
    await page.getByTestId('db-test-item-db-mock1-q01').click();
    await page.getByTestId('db-test-ai-btn').click();
    assert.ok(!(await page.getByTestId('db-test-ai-panel').innerText()).includes('BL06_TEST1_Q1_MARKER'));

    // Mock Test 1 Q1 -> Gen 4 Q1
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-gen912-4-q01-r2"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-gen912-4-q01-r2"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 10000 });
    const gen4InitialPanel = await page.locator('[data-testid="db-test-ai-panel"]').innerText();
    assert.ok(gen4InitialPanel.includes('Gen 4 · Q1'), `BL-06: Gen 4 Q1 must display label Gen 4 · Q1, got: ${gen4InitialPanel.slice(0, 200)}`);
    assert.equal(gen4InitialPanel.includes('Localized fix'), false, 'BL-06: Gen 4 Q1 must not inherit Mock Test 1 Q1 chat history');
    await sendAiChatAndWait('BL06_GEN4_Q1_MARKER');

    // Gen 4 Q1 -> Mock Test 1 Q1 (bidirectional check)
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-mock1-q01"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-mock1-q01"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 10000 });
    const mock1BackMsgs = await page.locator('[data-testid="db-test-ai-panel"] .learning-ai-chat-messages').innerText();
    assert.equal(mock1BackMsgs.includes('Localized fix'), true, 'BL-06: Mock Test 1 Q1 must retain its own history');
    assert.equal(mock1BackMsgs.includes('BL06_GEN4_Q1_MARKER'), false, 'BL-06: Mock Test 1 Q1 must not show Gen 4 Q1 history');

    // Gen 2 Q1 -> Gen 3 Q1 -> Gen 2 Q1 -> same set Gen 2 Q2 -> Gen 2 Q1
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-gen912-2-q01-r2"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-gen912-2-q01-r2"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 10000 });
    assert.ok((await page.locator('[data-testid="db-test-ai-panel"]').innerText()).includes('Gen 2 · Q1'), 'BL-06: Gen 2 Q1 label check');
    await sendAiChatAndWait('BL06_GEN2_Q1_MARKER');

    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-gen912-3-q01-r2"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-gen912-3-q01-r2"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 10000 });
    const gen3Panel = await page.locator('[data-testid="db-test-ai-panel"]').innerText();
    assert.ok(gen3Panel.includes('Gen 3 · Q1'), 'BL-06: Gen 3 Q1 label check');
    assert.equal(gen3Panel.includes('BL06_GEN2_Q1_MARKER'), false, 'BL-06: Gen 3 Q1 must not see Gen 2 Q1 history');
    await sendAiChatAndWait('BL06_GEN3_Q1_MARKER');

    // Return to Gen 2 Q1 -> switch Next to Gen 2 Q2 -> Prev back to Gen 2 Q1
    await page.click('[data-testid="db-test-back-btn"]');
    await page.waitForSelector('[data-testid="db-test-item-db-gen912-2-q01-r2"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-item-db-gen912-2-q01-r2"]');
    await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
    await page.click('[data-testid="db-test-ai-btn"]');
    await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 10000 });
    const gen2BackMsgs = await page.locator('[data-testid="db-test-ai-panel"] .learning-ai-chat-messages').innerText();
    assert.equal(gen2BackMsgs.includes('BL06_GEN2_Q1_MARKER'), true, 'BL-06: Gen 2 Q1 retains its own history');
    assert.equal(gen2BackMsgs.includes('BL06_GEN3_Q1_MARKER'), false, 'BL-06: Gen 2 Q1 must not see Gen 3 Q1 history');
    await page.click('[data-testid="db-test-next-btn"]');
    await page.waitForTimeout(200);
    const gen2Q2Panel = await page.locator('[data-testid="db-test-ai-panel"]').innerText();
    assert.ok(gen2Q2Panel.includes('Gen 2 · Q2'), 'BL-06: Same-set Next switches label to Gen 2 · Q2');
    assert.equal(gen2Q2Panel.includes('BL06_GEN2_Q1_MARKER'), false, 'BL-06: Gen 2 Q2 must not inherit Gen 2 Q1 history');

    // Reload persistence across scoped sets
    await page.reload({ waitUntil: 'domcontentloaded' });
    for (const checkItem of [
      { item: 'db-test1-q01', label: 'Test 1 · Q1', mustHave: 'BL06_TEST1_Q1_MARKER', mustNotHave: 'Localized fix' },
      { item: 'db-gen912-4-q01-r2', label: 'Gen 4 · Q1', mustHave: 'BL06_GEN4_Q1_MARKER', mustNotHave: 'BL06_GEN2_Q1_MARKER' },
      { item: 'db-gen912-3-q01-r2', label: 'Gen 3 · Q1', mustHave: 'BL06_GEN3_Q1_MARKER', mustNotHave: 'BL06_GEN4_Q1_MARKER' },
      { item: 'db-gen912-2-q01-r2', label: 'Gen 2 · Q1', mustHave: 'BL06_GEN2_Q1_MARKER', mustNotHave: 'BL06_GEN3_Q1_MARKER' },
      { item: 'db-mock1-q01', label: 'Mock test 1 · Q1', mustHave: 'Localized fix', mustNotHave: 'BL06_GEN4_Q1_MARKER' },
    ]) {
      await page.waitForSelector(`[data-testid="db-test-item-${checkItem.item}"]`, { timeout: 15000 });
      await page.click(`[data-testid="db-test-item-${checkItem.item}"]`);
      await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 10000 });
      await page.click('[data-testid="db-test-ai-btn"]');
      await page.waitForSelector('[data-testid="db-test-ai-panel"]', { timeout: 10000 });
      const panelText = await page.locator('[data-testid="db-test-ai-panel"]').innerText();
      assert.ok(panelText.includes(checkItem.label), `BL-06 reload: ${checkItem.item} label check`);
      assert.equal(panelText.includes(checkItem.mustHave), true, `BL-06 reload: ${checkItem.item} must preserve ${checkItem.mustHave}`);
      assert.equal(panelText.includes(checkItem.mustNotHave), false, `BL-06 reload: ${checkItem.item} must isolate ${checkItem.mustNotHave}`);
      if (checkItem.item !== 'db-mock1-q01') {
        await page.click('[data-testid="db-test-back-btn"]');
      }
    }
    const bl06KeysAfter = await getAiStorageKeys();
    assert.ok(bl06KeysAfter.some(k => k.endsWith('_database-test-1 · db-test1-q01')));
    assert.ok(bl06KeysAfter.some((k) => k.endsWith('_MockTest1 · Q1')), 'BL-06: MockTest1 legacy key preserved');
    assert.ok(bl06KeysAfter.some((k) => k.endsWith('_database-gen-quiz-9-12-4 · db-gen912-4-q01-r2')), 'BL-06: Gen 4 Q1 key scoped to set+qid');
    assert.ok(bl06KeysAfter.some((k) => k.endsWith('_database-gen-quiz-9-12-2 · db-gen912-2-q01-r2')), 'BL-06: Gen 2 Q1 key scoped to set+qid');
    assert.ok(bl06KeysAfter.some((k) => k.endsWith('_database-gen-quiz-9-12-3 · db-gen912-3-q01-r2')), 'BL-06: Gen 3 Q1 key scoped to set+qid');
    await page.unroute('**/v1/ai/chat');

    // BL-07 E2E: Debug SQL skips AI when query already passes Check, and never sends PASS reason in lastError
    console.log('[AI-E2E] 2c. BL-07 Debug SQL guard on already-passing query & lastError fail-only gating...');
    const bl07MockReqs = [];
    await page.route('**/v1/ai/chat', async (route) => {
      const reqBody = route.request().postDataJSON();
      const sys = (reqBody?.messages || []).find((m) => m.role === 'system')?.content || '';
      bl07MockReqs.push({ systemPrompt: sys, body: reqBody });
      const replyText = `Mock BL-07 diagnosis #${bl07MockReqs.length}: check filter/projection logic.`;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ content: replyText, provider: 'groq', model: 'qwen/qwen3.8-27b' }),
      });
    });

    const clickDebugAndWaitAi = async (expectedCount) => {
      const prevCount = await page.locator('[data-testid="db-test-ai-panel"] .ai-chat-bubble.assistant').count();
      await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
      await page.waitForFunction(
        ({ count }) => {
          const panel = document.querySelector('[data-testid="db-test-ai-panel"]');
          return panel && panel.querySelectorAll('.ai-chat-bubble.assistant').length >= count;
        },
        { count: prevCount + 1 },
        { timeout: 10000 }
      );
      await page.waitForTimeout(150);
      assert.equal(bl07MockReqs.length, expectedCount, `BL-07: expected ${expectedCount} AI requests, got ${bl07MockReqs.length}`);
    };

    const q1PassSql = refFixture['db-mock1-q01'];
    const q2PassSql = refFixture['db-mock1-q02'];
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 30000 });

    // 1) Check PASS -> Debug: exact guard message + 0 AI requests
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', q1PassSql);
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass', { timeout: 15000 });
    await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="db-test-ai-panel"]')?.innerText || '').includes('Your query already passes Check. No debugging needed.'),
      null,
      { timeout: 5000 }
    );
    assert.equal(bl07MockReqs.length, 0, 'BL-07 (1): Debug after Check PASS must send 0 AI requests');

    // 2) Edit SQL after PASS -> Debug: calls AI, and lastError does NOT include PASS reason
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', `${q1PassSql}\n-- BL07_EDITED_AFTER_PASS`);
    await clickDebugAndWaitAi(1);
    assert.equal(
      (bl07MockReqs[0].systemPrompt || '').includes('Result set matches expected output'),
      false,
      'BL-07 (2): Check PASS must never put "Result set matches expected output" into lastError/systemPrompt'
    );

    // 3) Revert back to exact passing SQL -> Debug: 0 AI requests
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', q1PassSql);
    const guardCountBeforeRevert = await page.evaluate(() => (document.querySelector('[data-testid="db-test-ai-panel"]')?.innerText || '').split('Your query already passes Check. No debugging needed.').length - 1);
    await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
    await page.waitForFunction(
      ({ expected }) => ((document.querySelector('[data-testid="db-test-ai-panel"]')?.innerText || '').split('Your query already passes Check. No debugging needed.').length - 1) >= expected,
      { expected: guardCountBeforeRevert + 1 },
      { timeout: 5000 }
    );
    assert.equal(bl07MockReqs.length, 1, 'BL-07 (3): Reverting to passing SQL and pressing Debug must send 0 AI requests');

    // 4) Empty editor -> Debug: empty prompt + 0 AI requests
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', '');
    const emptyGuardBefore = await page.evaluate(() => (document.querySelector('[data-testid="db-test-ai-panel"]')?.innerText || '').split('Enter your SQL query before using Debug.').length - 1);
    await page.locator('[data-testid="db-test-ai-panel"] button:has-text("Debug SQL")').click();
    await page.waitForFunction(
      ({ expected }) => ((document.querySelector('[data-testid="db-test-ai-panel"]')?.innerText || '').split('Enter your SQL query before using Debug.').length - 1) >= expected,
      { expected: emptyGuardBefore + 1 },
      { timeout: 5000 }
    );
    assert.equal(bl07MockReqs.length, 1, 'BL-07 (4): Empty editor Debug must still send 0 AI requests');

    // 5) PASS on Q1 -> switch to Q2 -> Debug calls AI; Check PASS on Q2 -> switch back to Q1 -> Debug calls AI (no cross-question PASS leak)
    await page.click('[data-testid="db-test-next-btn"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 15000 });
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', 'SELECT Name FROM SalesLT.Product -- BL07_Q2_UNCHECKED;');
    await clickDebugAndWaitAi(2);
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', q2PassSql);
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass', { timeout: 15000 });
    await page.click('[data-testid="db-test-prev-btn"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 15000 });
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', 'SELECT 1 AS Q1BackFromQ2; -- BL07_Q1_AFTER_SWITCH');
    await clickDebugAndWaitAi(3);

    // 6) PASS -> edit to wrong SQL -> Check FAIL -> Debug: calls AI with FAIL reason in lastError (and no PASS text)
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', q1PassSql);
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-pass', { timeout: 15000 });
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', 'SELECT 999 AS BadBl07Col;');
    await page.click('[data-testid="db-test-check-btn"]');
    await page.waitForSelector('[data-testid="db-test-check-verdict"].is-fail', { timeout: 15000 });
    await clickDebugAndWaitAi(4);
    const failSysPrompt = bl07MockReqs[3].systemPrompt || '';
    assert.equal(failSysPrompt.includes('Result set matches expected output'), false, 'BL-07 (6): FAIL Debug must not include PASS reason');
    assert.match(failSysPrompt, /Column|Row|Output differs|mismatch/i, 'BL-07 (6): FAIL Debug systemPrompt must include Check FAIL reason in lastError');

    await page.unroute('**/v1/ai/chat');
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', 'SELECT TOP 5 ProductID, Name FROM SalesLT.Product;');

    // === 3. D2 + Fix 3 on Database Mock Test 1: Resizable Split Panes (1280x800 & 1160x800) + 6-Theme Contrast ===
    console.log('[AI-E2E] 3. Resizable panes & 6x3 viewport-fit / handle contrast on Database Mock Test...');
    const dbPromptBeforeDrag = await page.locator('.zc-db-test-prompt-pane').first().evaluate((el) => el.getBoundingClientRect().width);
    const dbPromptSplitter = page.locator('[data-testid="db-test-split-prompt"]');
    const dbBox = await dbPromptSplitter.boundingBox();
    assert.ok(dbBox, 'DB Test horizontal prompt splitter must exist');
    await page.mouse.move(dbBox.x + dbBox.width / 2, dbBox.y + dbBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(dbBox.x + 70, dbBox.y + dbBox.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const dbPromptAfterDrag = await page.locator('.zc-db-test-prompt-pane').first().evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(dbPromptAfterDrag > dbPromptBeforeDrag + 20, `DB Test prompt pane width should increase (${dbPromptBeforeDrag} -> ${dbPromptAfterDrag})`);

    // Post-resize at 1160x800 with Ask AI open
    await page.setViewportSize({ width: 1160, height: 800 });
    await page.waitForTimeout(150);
    const dbTestCompactFit = await page.evaluate(() => {
      const input = document.querySelector('[data-testid="db-test-ai-panel"] input[type="text"]');
      const r = input?.getBoundingClientRect();
      return {
        inputBottom: r ? r.bottom : null,
        innerHeight: window.innerHeight,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    assert.ok(dbTestCompactFit.inputBottom <= dbTestCompactFit.innerHeight + 1, '1160x800 DB Test AI input must fit');
    assert.equal(dbTestCompactFit.overflowX, false, '1160x800 DB Test must have overflowX === false');

    // Check 6-theme handle contrast >= 3.0:1 on Desktop 1280x800 (rest state, mouse moved away)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.mouse.move(10, 10);
    await page.waitForTimeout(120);
    for (const theme of THEMES) {
      await page.evaluate((t) => {
        document.body.className = document.body.className
          .split(/\s+/)
          .filter((c) => !c.startsWith('theme-'))
          .concat(`theme-${t}`)
          .join(' ');
      }, theme);
      await page.waitForTimeout(260);
      const colors = await page.evaluate(() => {
        const handle = document.querySelector('[data-testid="db-test-split-prompt"]');
        const grip = handle?.querySelector('.zc-split-handle-grip');
        const resolveBg = (el) => {
          let cur = el;
          while (cur) {
            const c = getComputedStyle(cur).backgroundColor;
            if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
            cur = cur.parentElement;
          }
          return 'rgb(26, 29, 36)';
        };
        return {
          handleBg: handle ? resolveBg(handle) : 'rgb(26, 29, 36)',
          gripBg: grip ? getComputedStyle(grip).backgroundColor : 'rgb(0,0,0)',
        };
      });
      const ratio = contrastRatio(colors.gripBg, colors.handleBg);
      assert.ok(
        ratio >= 3.0,
        `Splitter grip contrast on theme ${theme} must be >= 3.0:1 (got ${ratio.toFixed(2)}, grip=${colors.gripBg}, bg=${colors.handleBg})`
      );
    }

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(120);
      for (const theme of THEMES) {
        await page.evaluate((t) => {
          document.body.className = document.body.className
            .split(/\s+/)
            .filter((c) => !c.startsWith('theme-'))
            .concat(`theme-${t}`)
            .join(' ');
        }, theme);
        const fit = await page.evaluate(() => {
          const panel = document.querySelector('[data-testid="db-test-ai-panel"]');
          const input = panel?.querySelector('input[type="text"]');
          const r = input?.getBoundingClientRect();
          return {
            inputBottom: r ? r.bottom : null,
            innerHeight: window.innerHeight,
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
        assert.ok(
          fit.inputBottom !== null && fit.inputBottom <= fit.innerHeight + 1,
          `DB Test AI input overflow on ${vp.name}/${theme}: bottom=${fit.inputBottom} > ${fit.innerHeight}`
        );
        assert.equal(fit.overflowX, false, `Horizontal overflow on DB Test ${vp.name}/${theme}`);
      }
    }

    // === 4. Database -> Learn: D1 Accept/Reject, D2 Resizers, D3 429 Waterfall ===
    console.log('[AI-E2E] 4. Database Learn inline Accept/Reject, D2 resizers, and D3 429 waterfall...');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'learn')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="sql-playground-view"]', { timeout: 25000 });
    await page.waitForSelector('[data-testid="sql-ai-helper-toggle"]', { timeout: 15000 });
    await page.click('[data-testid="sql-ai-helper-toggle"]');
    await page.waitForSelector('[data-testid="sql-ai-helper-panel"]', { timeout: 10000 });

    // D1 Learn: Reject restores exact code, Accept commits staged code
    const learnSqlA = 'SELECT TOP 5 ProductID, Name\nFROM SalesLT.Product -- SQL_LOCAL_EDIT_MARKER\nWHERE ListPrice > 500;';
    await setCodeMirrorText(page, '.zc-sql-codemirror-wrap .cm-content', learnSqlA);
    await page.locator('[data-testid="sql-ai-helper-panel"] button:has-text("Debug SQL")').click();
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 8000 });
    await page.click('[data-testid="ai-fix-reject"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { state: 'detached', timeout: 5000 });
    await page.waitForFunction(
      () => (document.querySelector('.zc-sql-codemirror-wrap .cm-content')?.innerText || '').includes('WHERE ListPrice > 500;'),
      null,
      { timeout: 5000 }
    );
    const learnAfterReject = await page.locator('.zc-sql-codemirror-wrap .cm-content').first().innerText();
    assert.equal(learnAfterReject.replace(/\r/g, '').trim(), learnSqlA.trim(), 'DB Learn Reject must restore SQL byte-for-byte');

    await page.locator('[data-testid="sql-ai-helper-panel"] button:has-text("Debug SQL")').click();
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 8000 });
    await page.click('[data-testid="ai-fix-accept"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { state: 'detached', timeout: 5000 });
    await page.waitForFunction(
      () => (document.querySelector('.zc-sql-codemirror-wrap .cm-content')?.innerText || '').includes('ListPrice >= 500'),
      null,
      { timeout: 5000 }
    );
    const learnAfterAccept = await page.locator('.zc-sql-codemirror-wrap .cm-content').first().innerText();
    assert.ok(learnAfterAccept.includes('ListPrice >= 500'), `DB Learn Accept must commit staged SQL fix (got: ${learnAfterAccept})`);

    // D3: 429 Waterfall failover (Model 1 -> Model 2)
    const seqBeforeWaterfall = capturedAiRequests.length;
    const learnInput = page.locator('[data-testid="sql-ai-helper-panel"] input[type="text"]');
    await learnInput.fill('TRIGGER_429_WATERFALL');
    await learnInput.press('Enter');
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="sql-ai-helper-panel"]')?.innerText || '').includes('openai/gpt-oss-120b'),
      null,
      { timeout: 10000 }
    );
    const waterfallReqs = capturedAiRequests.slice(seqBeforeWaterfall);
    assert.ok(waterfallReqs.length >= 2, '429 waterfall must issue at least 2 model attempts');
    assert.equal(waterfallReqs[0].modelId, 'qwen/qwen3.8-27b', 'Attempt 1 uses primary Groq model');
    assert.equal(waterfallReqs[1].modelId, 'openai/gpt-oss-120b', 'Attempt 2 falls back to secondary Groq model');
    assert.equal(await page.locator('[data-testid="ai-chat-error"]').isVisible(), false, 'Successful waterfall must not show error banner');

    // Stage 4d: Cross-provider 429 waterfall (Groq 429 -> Gemini 200)
    const seqBeforeCross = capturedAiRequests.length;
    await learnInput.fill('TRIGGER_CROSS_PROVIDER_429');
    await learnInput.press('Enter');
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="sql-ai-helper-panel"]')?.innerText || '').includes('gemini-3-flash-preview'),
      null,
      { timeout: 10000 }
    );
    const crossReqs = capturedAiRequests.slice(seqBeforeCross);
    assert.ok(crossReqs.some((r) => r.providerId === 'gemini' && r.modelId === 'gemini-3-flash-preview'), 'Cross-provider 429 must fail over to Gemini');
    assert.equal(await page.locator('[data-testid="ai-chat-error"]').isVisible(), false, 'Successful cross-provider waterfall must not show error banner');

    // D2: Drag horizontal & vertical splitters on SqlPlaygroundView
    const explorerBefore = await page.locator('.zc-sql-sidebar').first().evaluate((el) => el.getBoundingClientRect().width);
    const sqlHorizBox = await page.locator('[data-testid="sql-split-explorer"]').boundingBox();
    assert.ok(sqlHorizBox, 'SQL Playground explorer splitter must exist');
    await page.mouse.move(sqlHorizBox.x + sqlHorizBox.width / 2, sqlHorizBox.y + sqlHorizBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sqlHorizBox.x + 60, sqlHorizBox.y + sqlHorizBox.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const explorerAfter = await page.locator('.zc-sql-sidebar').first().evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(explorerAfter > explorerBefore + 20, `SQL Explorer pane should widen (${explorerBefore} -> ${explorerAfter})`);

    const edBefore = await page.locator('.zc-sql-editor-card').first().evaluate((el) => el.getBoundingClientRect().height);
    const sqlVertBox = await page.locator('[data-testid="sql-split-editor-results"]').boundingBox();
    assert.ok(sqlVertBox, 'SQL Playground vertical splitter must exist');
    await page.mouse.move(sqlVertBox.x + sqlVertBox.width / 2, sqlVertBox.y + sqlVertBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sqlVertBox.x + sqlVertBox.width / 2, sqlVertBox.y + 60, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const edAfter = await page.locator('.zc-sql-editor-card').first().evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(edAfter > edBefore + 20, `SQL editor height should grow (${edBefore} -> ${edAfter})`);

    // Post-resize invariants on DB Learn
    const learnAiFit = await page.evaluate(() => {
      const input = document.querySelector('[data-testid="sql-ai-helper-panel"] input[type="text"]');
      const r = input?.getBoundingClientRect();
      return {
        inputBottom: r ? r.bottom : null,
        innerHeight: window.innerHeight,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    assert.ok(learnAiFit.inputBottom <= learnAiFit.innerHeight + 1, `DB Learn AI overflow after resize: ${learnAiFit.inputBottom}`);
    assert.equal(learnAiFit.overflowX, false, 'DB Learn overflowX must remain false after resize');

    // === 5. Programming Regression + D1 Inline Accept/Reject & Zero Re-Type ===
    console.log('[AI-E2E] 5. Programming Workspace inline Accept/Reject, zero re-typing & live two-turn Debug...');
    await page.goto(`${BASE_URL}/?course=programming&term=mid&tool=cheatsheet`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.zc-ws-header', { timeout: 15000 });

    await page.goto(`${BASE_URL}/?course=programming&term=mid&tool=tests`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.problem-list-item', { timeout: 15000 });
    await page.locator('.problem-list-item').first().click();
    await page.waitForURL((u) => u.pathname.includes('/workspace/'), { timeout: 15000 });
    await page.waitForSelector('.editor-section .cm-content', { timeout: 20000 });

    const pyCodeTurn1 = 'def demo():\n    return 1  # PY_LIVE_TURN1';
    await setCodeMirrorText(page, '.editor-section .cm-content', pyCodeTurn1);

    const askAiBtn = page.locator('button:has-text("Ask AI")').first();
    if (await askAiBtn.isVisible()) await askAiBtn.click();
    await page.waitForSelector('.ai-chat-messages', { timeout: 10000 });

    const progAiFit = await page.evaluate(() => {
      const input = document.querySelector('input[placeholder*="Ask a question"], input[placeholder*="Follow up"]');
      const r = input?.getBoundingClientRect();
      return { inputBottom: r ? r.bottom : null, innerHeight: window.innerHeight };
    });
    assert.ok(progAiFit.inputBottom <= progAiFit.innerHeight + 1, `Programming AI overflow: ${progAiFit.inputBottom}`);

    // Turn 1 Fix my code -> stages inline ai-fix-review-bar -> Reject restores pyCodeTurn1 byte-for-byte
    await page.locator('button:has-text("Fix my code")').first().click();
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 10000 });
    await page.click('[data-testid="ai-fix-reject"]');
    assert.equal(await page.locator('[data-testid="ai-fix-review-bar"]').isVisible(), false, 'Programming Reject hides review bar');
    const progAfterReject = await page.locator('.editor-section .cm-content').first().innerText();
    assert.equal(progAfterReject.replace(/\r/g, '').trim(), pyCodeTurn1.trim(), 'Programming Reject must restore original code byte-for-byte');

    // Wait for completion, close & reopen Ask AI -> renders full text immediately at t0
    await page.waitForFunction(
      () => (document.querySelector('.ai-chat-messages')?.innerText || '').includes('Accept'),
      null,
      { timeout: 6000 }
    );
    await page.waitForTimeout(150);
    const progFullLen = await page.evaluate(() => {
      const bubbles = document.querySelectorAll('.ai-chat-messages .ai-chat-bubble.assistant');
      return bubbles[bubbles.length - 1]?.innerText.length || 0;
    });
    await page.locator('button[aria-label="Close AI Assistant"]').first().click();
    await page.waitForTimeout(150);
    await page.locator('button:has-text("Ask AI")').first().click();
    await page.waitForSelector('.ai-chat-messages', { timeout: 10000 });
    const progReopenT0Len = await page.evaluate(() => {
      const bubbles = document.querySelectorAll('.ai-chat-messages .ai-chat-bubble.assistant');
      return bubbles[bubbles.length - 1]?.innerText.length || 0;
    });
    assert.equal(progReopenT0Len, progFullLen, `Programming AI reopen must render full text at t0 (expected ${progFullLen}, got ${progReopenT0Len})`);

    // Turn 2 live Python edit -> Fix my code -> Accept commits staged fix
    await setCodeMirrorText(page, '.editor-section .cm-content', 'def demo():\n    return 2  # PY_LIVE_TURN2');
    await page.locator('button:has-text("Fix my code")').first().click();
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 10000 });
    await page.click('[data-testid="ai-fix-accept"]');
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { state: 'detached', timeout: 5000 });
    await page.waitForFunction(
      () => (document.querySelector('.editor-section .cm-content')?.innerText || '').includes('PY_LIVE_TURN2_FIXED'),
      null,
      { timeout: 5000 }
    );
    const progAfterAccept = await page.locator('.editor-section .cm-content').first().innerText();
    assert.ok(progAfterAccept.includes('PY_LIVE_TURN2_FIXED'), 'Programming Accept must commit staged fix');

    // Trigger Fix my code on unfixed code then close AI without accepting -> staged fix discarded cleanly
    await setCodeMirrorText(page, '.editor-section .cm-content', 'def demo():\n    return 1  # PY_LIVE_TURN1');
    await page.locator('button:has-text("Fix my code")').first().click();
    await page.waitForSelector('[data-testid="ai-fix-review-bar"]', { timeout: 10000 });
    await page.locator('button[aria-label="Close AI Assistant"]').first().click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('[data-testid="ai-fix-review-bar"]').isVisible(), false, 'Closing AI discards unaccepted staged fix');

    const progReqs = capturedAiRequests.filter((r) => r.systemPrompt.includes('AI programming assistant'));
    assert.ok(progReqs.length >= 2, `Expected >=2 Programming AI requests, got ${progReqs.length}`);
    assert.ok(progReqs[0].systemPrompt.includes('PY_LIVE_TURN1'), 'Programming Turn 1 must send live PY_LIVE_TURN1');
    assert.ok(progReqs[1].systemPrompt.includes('PY_LIVE_TURN2'), 'Programming Turn 2 must send updated live PY_LIVE_TURN2');

    // H1 E2E (Programming): Problem 1 has chat history -> Problem 2 (never chatted) must be empty, stay empty after reload, and preserve Problem 1
    await page.locator('a[title="Next Problem"]').first().click();
    await page.waitForTimeout(300);
    const progNextUrl = page.url();
    const progAskBtn2 = page.locator('button:has-text("Ask AI")').first();
    if (await progAskBtn2.isVisible()) await progAskBtn2.click();
    await page.waitForSelector('.ai-chat-messages', { timeout: 10000 });
    const progBText = await page.locator('.ai-chat-messages').innerText();
    assert.equal(progBText.includes('PY_LIVE_TURN2_FIXED'), false, 'H1 Programming: Problem 2 must not show Problem 1 chat');
    assert.equal(progBText.includes('How can I help you?'), true, 'H1 Programming: Problem 2 must show empty state');
    await page.goto(progNextUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.editor-section .cm-content', { timeout: 15000 });
    const progAskBtn2Reload = page.locator('button:has-text("Ask AI")').first();
    if (await progAskBtn2Reload.isVisible()) await progAskBtn2Reload.click();
    await page.waitForSelector('.ai-chat-messages', { timeout: 10000 });
    const progBReloadText = await page.locator('.ai-chat-messages').innerText();
    assert.equal(progBReloadText.includes('How can I help you?'), true, 'H1 Programming: Problem 2 must remain empty after reload');
    assert.equal(progBReloadText.includes('PY_LIVE_TURN2_FIXED'), false, 'H1 Programming: Problem 2 must not inherit Problem 1 history after reload');
    await page.locator('a[title="Previous Problem"]').first().click();
    await page.waitForTimeout(300);
    const progAskBtn1Return = page.locator('button:has-text("Ask AI")').first();
    if (await progAskBtn1Return.isVisible()) await progAskBtn1Return.click();
    await page.waitForSelector('.ai-chat-messages', { timeout: 10000 });
    const progARestoredText = await page.locator('.ai-chat-messages').innerText();
    assert.equal(progARestoredText.includes('PY_LIVE_TURN2_FIXED'), true, 'H1 Programming: Returning to Problem 1 must preserve Problem 1 chat history');

    // Final invariants
    assert.equal(networkPolicy.typeB.length, 0, `Type B external requests must be 0, got: ${networkPolicy.typeB.join(', ')}`);
    assert.equal(pageErrors.length, 0, `Unexpected pageerror: ${pageErrors.join(' | ')}`);

    console.log(
      `AI_PANEL_E2E: PASS — capturedAiRequests=${capturedAiRequests.length}, dbReqs=${dbReqs.length}, progReqs=${progReqs.length}, waterfallModels=${waterfallReqs.map((r) => r.modelId).join('->')}, typeB=0, themes=${THEMES.length}x${VIEWPORTS.length}`
    );
  } finally {
    if (browser) await browser.close().catch(() => { });
    if (mockUpstreamServer) await new Promise((r) => mockUpstreamServer.close(() => r())).catch(() => { });
    killProc(viteProc);
    killProc(wranglerProc);
    killProc(emuProc);
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[AI-E2E] FAIL:', err);
  process.exit(1);
});
