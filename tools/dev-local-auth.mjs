import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PROJECT_ID = 'demo-zerocoder-r2';
const AUTH_HOST = '127.0.0.1:9099';
const FIRESTORE_HOST = '127.0.0.1:8080';
const AUTH_URL = `http://${AUTH_HOST}`;
const FS_URL = `http://${FIRESTORE_HOST}`;
export const WORKER_READY_TIMEOUT_MAX_MS = 120_000;

export function resolveBoundedTimeoutMs(rawValue, { defaultMs = 90_000, maxMs = WORKER_READY_TIMEOUT_MAX_MS } = {}) {
  const safeMax = Number.isFinite(Number(maxMs)) && Number(maxMs) > 0 ? Math.floor(Number(maxMs)) : WORKER_READY_TIMEOUT_MAX_MS;
  const safeDefault = Math.min(
    Number.isFinite(Number(defaultMs)) && Number(defaultMs) > 0 ? Math.floor(Number(defaultMs)) : safeMax,
    safeMax
  );
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') return safeDefault;
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed <= 0) return safeDefault;
  return Math.min(Math.floor(parsed), safeMax);
}

const EMULATOR_READY_TIMEOUT_MS = Number(process.env.LOCAL_EMULATOR_TIMEOUT_MS || 120_000);
const rawViteTimeout = Number(process.env.LOCAL_VITE_TIMEOUT_MS || 90_000);
const VITE_READY_TIMEOUT_MS = Number.isFinite(rawViteTimeout) && rawViteTimeout > 0 ? rawViteTimeout : 90_000;
const WORKER_READY_TIMEOUT_MS = resolveBoundedTimeoutMs(process.env.LOCAL_WORKER_TIMEOUT_MS, {
  defaultMs: 90_000,
  maxMs: WORKER_READY_TIMEOUT_MAX_MS,
});
const WORKER_PORT = Number(process.env.LOCAL_WORKER_PORT || 8787);
let vitePort = Number(process.env.LOCAL_VITE_PORT || 5173);
const WORKER_URL = `http://127.0.0.1:${WORKER_PORT}`;
const getViteUrl = () => `http://127.0.0.1:${vitePort}`;
const SEED_CREDENTIALS_REL = join('.local', 'seed-credentials.json');
const DEV_STATE_REL = join('.local', 'dev-state');
const EMULATOR_PERSIST_REL = join(DEV_STATE_REL, 'emulator');
const WRANGLER_PERSIST_REL = join(DEV_STATE_REL, 'wrangler');
const JDK_BIN = 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.9-hotspot\\bin';
const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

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

function resolveWranglerCli() {
  const localCandidates = [
    join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    join(process.cwd(), 'workers', 'images', 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    join(process.env.APPDATA || '', 'npm', 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
  ];
  const foundLocal = localCandidates.find((p) => existsSync(p));
  if (foundLocal) return foundLocal;

  const npxCacheRoot = join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  if (existsSync(npxCacheRoot)) {
    for (const entry of readdirSync(npxCacheRoot)) {
      const candidate = join(npxCacheRoot, entry, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function resolveViteCli(rootDir = process.cwd()) {
  const candidate = join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
  return existsSync(candidate) ? candidate : null;
}

function probeSingleTcpBind(port, host) {
  return new Promise((resolvePromise) => {
    const server = createServer();
    server.unref();
    server.once('error', (err) => {
      resolvePromise({ ok: false, host, code: err?.code || 'ERR_BIND' });
    });
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolvePromise({ ok: true, host, code: null }));
    });
  });
}

export async function checkPortAvailable(port, { hosts = ['127.0.0.1', '::1'] } = {}) {
  for (const host of hosts) {
    const res = await probeSingleTcpBind(port, host);
    if (res.ok) continue;
    if (res.code === 'EADDRNOTAVAIL' || res.code === 'EAFNOSUPPORT') continue;
    return { available: false, port, host: res.host, code: res.code };
  }
  return { available: true, port };
}

export async function assertPortAvailable(port, label = 'service', opts = {}) {
  const { envVar = 'LOCAL_VITE_PORT', ...portOpts } = opts || {};
  const res = await checkPortAvailable(port, portOpts);
  if (!res.available) {
    throw new Error(
      `Port ${port} for ${label} is already in use on ${res.host} (${res.code}). ` +
      `Stop the external process occupying port ${port} or set ${envVar}=<free-port>.`
    );
  }
  return res;
}

export function buildEmulatorSpawnConfig({
  rootDir = process.cwd(),
  verifyMode = false,
  persistRoot = null,
  emuPersistDir = null,
  projectId = PROJECT_ID,
} = {}) {
  const absRoot = resolve(rootDir);
  const configPath = resolve(absRoot, 'firebase.json');
  const workDir = !verifyMode && persistRoot ? resolve(persistRoot) : tmpdir();
  const emuArgs = ['emulators:start', '--only', 'auth,firestore', '--project', projectId, '--config', configPath];
  const hasPriorExport = Boolean(emuPersistDir && existsSync(join(emuPersistDir, 'firebase-export-metadata.json')));
  if (!verifyMode && emuPersistDir) {
    if (hasPriorExport) {
      emuArgs.push('--import', emuPersistDir);
    }
    emuArgs.push('--export-on-exit', emuPersistDir);
  }
  return { emuArgs, workDir, configPath, hasPriorExport };
}

export function cleanupStrayEmulatorExports(workDir) {
  if (!workDir || !existsSync(workDir)) return [];
  const resolvedDir = resolve(workDir);
  const removed = [];
  for (const entry of readdirSync(resolvedDir, { withFileTypes: true })) {
    if (entry.isDirectory() && /^firebase-export-\d+[A-Za-z0-9]+$/.test(entry.name)) {
      const target = join(resolvedDir, entry.name);
      try {
        rmSync(target, { recursive: true, force: true });
        removed.push(target);
      } catch {
        // ignore cleanup errors on locked temp export directories
      }
    }
  }
  return removed;
}

function exportEmulatorState(emuPersistDir, { rootDir = process.cwd(), workDir = null } = {}) {
  if (!emuPersistDir) return false;
  const exportWorkDir = workDir ? resolve(workDir) : tmpdir();
  try {
    mkdirSync(emuPersistDir, { recursive: true });
    const fbCli = resolveFirebaseCli();
    if (!fbCli) return false;
    const configPath = resolve(rootDir, 'firebase.json');
    execSync(
      `"${process.execPath}" "${fbCli}" emulators:export "${emuPersistDir}" --project ${PROJECT_ID} --config "${configPath}" --force`,
      { cwd: exportWorkDir, stdio: 'ignore' }
    );
    return true;
  } catch (err) {
    console.warn(`[dev:local-auth] WARNING: Failed to export Firebase Emulator state (${err?.message || err}).`);
    return false;
  } finally {
    cleanupStrayEmulatorExports(exportWorkDir);
  }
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

export function verifyFirebaseConfig({ rootDir = process.cwd(), projectId = PROJECT_ID } = {}) {
  if (typeof projectId !== 'string' || !/^demo-[a-z0-9-]+$/i.test(projectId)) {
    throw new Error(`Invalid local Firebase projectId "${String(projectId)}": expected demo-* project ID.`);
  }
  const configPath = join(rootDir, 'firebase.json');
  if (!existsSync(configPath)) {
    throw new Error(`Missing firebase.json at ${configPath}.`);
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (err) {
    throw new Error(`Invalid firebase.json at ${configPath}: ${err?.message || 'parse error'}`);
  }
  const authCfg = parsed?.emulators?.auth;
  const fsCfg = parsed?.emulators?.firestore;
  if (!authCfg?.host || !Number.isInteger(authCfg?.port) || !fsCfg?.host || !Number.isInteger(fsCfg?.port)) {
    throw new Error(`firebase.json is missing emulators.auth or emulators.firestore host/port configuration.`);
  }
  return parsed;
}

export async function probeEndpoint(url, { fetcher = fetch, headers = {}, timeoutMs = 1500, validateStatus = (s) => s === 200 } = {}) {
  try {
    const res = await fetcher(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    const ok = validateStatus(res.status);
    return {
      ok,
      status: res.status,
      url,
      detail: ok ? `HTTP ${res.status}` : `unexpected HTTP ${res.status}`,
    };
  } catch (err) {
    const code = err?.cause?.code || err?.code || '';
    const msg = err?.message || 'request failed';
    return {
      ok: false,
      status: null,
      url,
      detail: code ? `${code}: ${msg}` : msg,
    };
  }
}

export function attachProcessCapture(proc, { forwardToConsole = false, maxBytes = 16384 } = {}) {
  let logs = '';
  let exitInfo = { exited: false, exitCode: null, signal: null, spawnError: null };
  const append = (chunk, stream) => {
    const text = chunk.toString();
    if (forwardToConsole && stream) stream.write(chunk);
    logs = (logs + text).slice(-maxBytes);
  };
  proc.stdout?.on('data', (d) => append(d, process.stdout));
  proc.stderr?.on('data', (d) => append(d, process.stderr));
  proc.on?.('error', (err) => {
    const msg = err?.message || String(err);
    append(Buffer.from(`[spawn error] ${msg}\n`), process.stderr);
    exitInfo = { exited: true, exitCode: null, signal: null, spawnError: msg };
  });
  proc.on?.('exit', (code, signal) => {
    exitInfo = { exited: true, exitCode: code, signal: signal ?? null, spawnError: exitInfo.spawnError };
  });
  return {
    getLogs: () => logs.trim(),
    getExitInfo: () => exitInfo,
  };
}

async function isReachable(url, headers = {}) {
  const res = await probeEndpoint(url, { headers });
  return res.ok;
}

export async function waitForCheck(label, fn, timeoutMs = 45000, logsOrOptions = () => '') {
  const opts = typeof logsOrOptions === 'function' ? { getLogs: logsOrOptions } : (logsOrOptions || {});
  const {
    getLogs = () => '',
    getExitInfo = () => ({ exited: false, exitCode: null, signal: null }),
    getDiagnostics = () => '',
    pollIntervalMs = 400,
  } = opts;
  const start = Date.now();
  const buildEarlyExitError = (exitInfo) => {
    const detail = getDiagnostics();
    const extra = getLogs();
    return new Error(
      `${label} exited before becoming ready (exitCode=${exitInfo.exitCode}, signal=${exitInfo.signal ?? 'none'})` +
      `${detail ? `\nDiagnostics: ${detail}` : ''}` +
      `${extra ? `\nLogs:\n${extra}` : ''}`
    );
  };
  while (Date.now() - start < timeoutMs) {
    const preExitInfo = getExitInfo();
    if (preExitInfo?.exited) {
      throw buildEarlyExitError(preExitInfo);
    }
    if (await fn()) return;
    const exitInfo = getExitInfo();
    if (exitInfo?.exited) {
      throw buildEarlyExitError(exitInfo);
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }
  const exitInfo = getExitInfo();
  const detail = getDiagnostics();
  const extra = getLogs();
  throw new Error(
    `Timed out waiting for ${label} after ${timeoutMs}ms` +
    `${exitInfo?.exited ? ` (exitCode=${exitInfo.exitCode}, signal=${exitInfo.signal ?? 'none'})` : ''}` +
    `${detail ? `\nDiagnostics: ${detail}` : ''}` +
    `${extra ? `\nLogs:\n${extra}` : ''}`
  );
}

export async function ensureEmulatorsReady({
  authUrl = AUTH_URL,
  fsUrl = FS_URL,
  timeoutMs = EMULATOR_READY_TIMEOUT_MS,
  pollIntervalMs = 400,
  fetcher = fetch,
  forwardToConsole = false,
  spawnEmulators,
  killProcess = killProc,
} = {}) {
  const authEndpoint = `${authUrl}/`;
  const fsEndpoint = `${fsUrl}/`;
  const initialAuth = await probeEndpoint(authEndpoint, { fetcher });
  const initialFs = await probeEndpoint(fsEndpoint, { fetcher });
  if (initialAuth.ok && initialFs.ok) {
    return { emuProc: null, reusedExisting: true };
  }

  const emuProc = spawnEmulators();
  const capture = attachProcessCapture(emuProc, { forwardToConsole });
  let lastAuth = initialAuth;
  let lastFs = initialFs;

  try {
    await waitForCheck(
      'Firebase Auth & Firestore Emulators',
      async () => {
        [lastAuth, lastFs] = await Promise.all([
          probeEndpoint(authEndpoint, { fetcher }),
          probeEndpoint(fsEndpoint, { fetcher }),
        ]);
        return lastAuth.ok && lastFs.ok;
      },
      timeoutMs,
      {
        getLogs: capture.getLogs,
        getExitInfo: capture.getExitInfo,
        pollIntervalMs,
        getDiagnostics: () => {
          const parts = [];
          if (!lastAuth.ok) parts.push(`Auth Emulator (${authUrl.replace(/^https?:\/\//, '')}) endpoint ${lastAuth.url} -> ${lastAuth.detail}`);
          else parts.push(`Auth Emulator (${authUrl.replace(/^https?:\/\//, '')}) -> ready (${lastAuth.detail})`);
          if (!lastFs.ok) parts.push(`Firestore Emulator (${fsUrl.replace(/^https?:\/\//, '')}) endpoint ${lastFs.url} -> ${lastFs.detail}`);
          else parts.push(`Firestore Emulator (${fsUrl.replace(/^https?:\/\//, '')}) -> ready (${lastFs.detail})`);
          return parts.join('; ');
        },
      }
    );
    return { emuProc, reusedExisting: false };
  } catch (err) {
    killProcess(emuProc);
    throw err;
  }
}

const LOOPBACK_SEED_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const FORBIDDEN_PROD_CRED_ENVS = [
  'GOOGLE_APPLICATION_CREDENTIALS',
  'FIREBASE_SERVICE_ACCOUNT',
  'FIREBASE_SERVICE_ACCOUNT_KEY',
  'FIREBASE_PRIVATE_KEY',
  'CLOUDFLARE_API_TOKEN',
];

function isLoopbackEndpoint(raw, { allowHostPort = false } = {}) {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const url = allowHostPort && !raw.includes('://') ? new URL(`http://${raw}`) : new URL(raw);
    return LOOPBACK_SEED_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function assertVerifiedPersistPath(targetRel = DEV_STATE_REL, rootDir = process.cwd()) {
  const absRoot = resolve(rootDir);
  const absTarget = resolve(absRoot, targetRel);
  const absCred = resolve(absRoot, SEED_CREDENTIALS_REL);
  if (absTarget === absRoot || !absTarget.startsWith(absRoot + (process.platform === 'win32' ? '\\' : '/'))) {
    throw new Error(`Refusing persist path outside repo root: ${absTarget}`);
  }
  if (absTarget === absCred) {
    throw new Error(`Refusing persist path colliding with seed credentials: ${absTarget}`);
  }
  try {
    execSync(`git check-ignore -q "${targetRel.replace(/\\/g, '/')}"`, { cwd: absRoot, stdio: 'ignore' });
  } catch {
    throw new Error(`Refusing unignored persist path: ${targetRel} is not matched by .gitignore`);
  }
  return absTarget;
}

export function assertLocalSeedSafe({
  projectId = PROJECT_ID,
  authUrl = AUTH_URL,
  fsUrl = FS_URL,
  workerUrl = WORKER_URL,
  env = process.env,
} = {}) {
  if (typeof projectId !== 'string' || !/^demo-[a-z0-9-]+$/i.test(projectId)) {
    throw new Error(`Refusing local seed: projectId "${String(projectId)}" must start with "demo-".`);
  }
  if (env.VITE_APP_ENV && env.VITE_APP_ENV !== 'local-emulator') {
    throw new Error(`Refusing local seed: VITE_APP_ENV="${env.VITE_APP_ENV}" is not local-emulator.`);
  }
  if (env.VITE_USE_FIREBASE_EMULATOR === 'false') {
    throw new Error('Refusing local seed: VITE_USE_FIREBASE_EMULATOR=false is disallowed.');
  }
  if (env.VITE_FIREBASE_PROJECT_ID && !/^demo-[a-z0-9-]+$/i.test(env.VITE_FIREBASE_PROJECT_ID)) {
    throw new Error(`Refusing local seed: VITE_FIREBASE_PROJECT_ID="${env.VITE_FIREBASE_PROJECT_ID}" must start with "demo-".`);
  }
  if (!isLoopbackEndpoint(authUrl) || !isLoopbackEndpoint(fsUrl) || !isLoopbackEndpoint(workerUrl)) {
    throw new Error(`Refusing local seed: emulator/worker URLs must point to localhost (${authUrl}, ${fsUrl}, ${workerUrl}).`);
  }
  for (const urlEnv of ['VITE_IMAGES_WORKER_URL', 'VITE_LOCAL_PREAUTH_URL']) {
    if (env[urlEnv] && !isLoopbackEndpoint(env[urlEnv])) {
      throw new Error(`Refusing local seed: ${urlEnv}="${env[urlEnv]}" must be loopback.`);
    }
  }
  if (env.FIREBASE_AUTH_EMULATOR_HOST && !isLoopbackEndpoint(env.FIREBASE_AUTH_EMULATOR_HOST, { allowHostPort: true })) {
    throw new Error(`Refusing local seed: FIREBASE_AUTH_EMULATOR_HOST must be localhost.`);
  }
  if (env.FIRESTORE_EMULATOR_HOST && !isLoopbackEndpoint(env.FIRESTORE_EMULATOR_HOST, { allowHostPort: true })) {
    throw new Error(`Refusing local seed: FIRESTORE_EMULATOR_HOST must be localhost.`);
  }
  for (const key of [...FORBIDDEN_PROD_CRED_ENVS, 'CLOUDFLARE_API_TOKEN']) {
    if (env[key] && String(env[key]).trim()) {
      throw new Error(`Refusing local seed: production/service-account credential env "${key}" is set.`);
    }
  }
}

function readAmbientEnvValue(rootDir, filename, targetKey) {
  const filePath = join(rootDir, filename);
  if (!existsSync(filePath)) return null;
  let content = '';
  try {
    content = readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
  const prefix = `${targetKey}=`;
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.startsWith(prefix)) continue;
    let value = trimmed.slice(prefix.length).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1).trim();
    }
    return value;
  }
  return null;
}

/**
 * Isolates the local-auth child env by replacing an ambient non-loopback
 * VITE_IMAGES_WORKER_URL injected from workspace .env/.env.local (for regular Vite dev)
 * with the local Wrangler loopback URL, while keeping explicit non-loopback shell
 * overrides untouched so assertLocalSeedSafe still fails closed.
 */
export function buildLocalAuthRuntimeEnv({
  env = process.env,
  rootDir = process.cwd(),
  workerUrl = WORKER_URL,
} = {}) {
  const resolvedEnv = { ...env };
  const currentUrl = typeof resolvedEnv.VITE_IMAGES_WORKER_URL === 'string'
    ? resolvedEnv.VITE_IMAGES_WORKER_URL.trim()
    : '';
  if (!currentUrl || isLoopbackEndpoint(currentUrl)) {
    return { env: resolvedEnv, ambientWorkerUrlOverridden: false };
  }

  const ambientValues = ['.env', '.env.local']
    .map((file) => readAmbientEnvValue(rootDir, file, 'VITE_IMAGES_WORKER_URL'))
    .filter((v) => typeof v === 'string' && v.length > 0);
  if (ambientValues.includes(currentUrl)) {
    resolvedEnv.VITE_IMAGES_WORKER_URL = workerUrl;
    return { env: resolvedEnv, ambientWorkerUrlOverridden: true };
  }

  return { env: resolvedEnv, ambientWorkerUrlOverridden: false };
}

function generateLocalPassword() {
  return randomBytes(18).toString('base64url');
}

async function seedAuthUser({
  localId,
  email,
  password,
  emailVerified = true,
  customAttributes = undefined,
  authUrl = AUTH_URL,
  projectId = PROJECT_ID,
}) {
  const lookup = await fetch(`${authUrl}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:lookup`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: [email] }),
  });
  let exists = false;
  if (lookup.ok) {
    const data = await lookup.json();
    exists = Boolean(data?.users?.some((u) => u.localId === localId));
  }
  if (!exists) {
    const createRes = await fetch(`${authUrl}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId, email, password, emailVerified }),
    });
    if (!createRes.ok) {
      const msg = await createRes.text();
      if (!msg.includes('EMAIL_EXISTS') && !msg.includes('DUPLICATE_LOCAL_ID')) {
        throw new Error(`Auth seed failed for ${email}: ${msg}`);
      }
    }
  }
  // Always apply password, emailVerified, and customAttributes via accounts:update (Emulator ignores customAttributes on POST /accounts).
  const updateRes = await fetch(`${authUrl}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      localId,
      email,
      password,
      emailVerified,
      ...(customAttributes !== undefined ? { customAttributes } : {}),
    }),
  });
  if (!updateRes.ok) {
    throw new Error(`Auth accounts:update failed for ${email}: ${await updateRes.text()}`);
  }
}

async function seedFirestoreDoc(path, obj, { fsUrl = FS_URL, projectId = PROJECT_ID } = {}) {
  const toFs = (v) => (
    typeof v === 'boolean'
      ? { booleanValue: v }
      : typeof v === 'number'
        ? { integerValue: String(v) }
        : { stringValue: String(v) }
  );
  const fields = Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toFs(v)]));
  const res = await fetch(`${fsUrl}/v1/projects/${projectId}/databases/(default)/documents/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    throw new Error(`Firestore seed failed for ${path}: ${await res.text()}`);
  }
}

export async function seedBaselineData({
  rootDir = process.cwd(),
  authUrl = AUTH_URL,
  fsUrl = FS_URL,
  projectId = PROJECT_ID,
  env = process.env,
} = {}) {
  assertLocalSeedSafe({ projectId, authUrl, fsUrl, env });

  const identities = [
    {
      key: 'admin',
      localId: 'y2umaD5NGygETtZEnuuUzus6j4i2',
      email: 'keieszero2412@gmail.com',
      role: 'Admin',
      code: 'Green',
      customAttributes: JSON.stringify({ admin: true }),
    },
    {
      key: 'blue',
      localId: 'uid-blue-verified',
      email: 'blue1@ftu.edu.vn',
      role: 'User',
      code: 'Blue',
    },
    {
      key: 'gray',
      localId: 'uid-gray-user',
      email: 'gray@gmail.com',
      role: 'User',
      code: 'Gray',
    },
    {
      key: 'red',
      localId: 'uid-red-user',
      email: 'red@gmail.com',
      role: 'Unauthorized',
      code: 'Red',
    },
  ];

  const credPath = join(rootDir, SEED_CREDENTIALS_REL);
  let existingAccounts = null;
  if (existsSync(credPath)) {
    try {
      const parsed = JSON.parse(readFileSync(credPath, 'utf8'));
      if (parsed?.projectId === projectId && parsed?.accounts) {
        existingAccounts = parsed.accounts;
      }
    } catch {
      existingAccounts = null;
    }
  }

  const credentials = {};
  for (const id of identities) {
    const existingPw = existingAccounts?.[id.key]?.password;
    const password = (typeof existingPw === 'string' && existingPw.length >= 12) ? existingPw : generateLocalPassword();
    await seedAuthUser({
      localId: id.localId,
      email: id.email,
      password,
      emailVerified: true,
      customAttributes: id.customAttributes,
      authUrl,
      projectId,
    });
    credentials[id.key] = { uid: id.localId, email: id.email, password, role: id.role, code: id.code };
  }

  await seedFirestoreDoc('settings/auth', { schemaVersion: 2, bypassGrayCode: false }, { fsUrl, projectId });
  await seedFirestoreDoc('authorized_emails/bypass@zerocoder.admin', { bypassGrayCode: false }, { fsUrl, projectId });
  for (const key of ['blue', 'gray', 'red']) {
    const acc = credentials[key];
    await seedFirestoreDoc(`user_access/${acc.uid}`, { code: acc.code, email: acc.email }, { fsUrl, projectId });
    await seedFirestoreDoc(`authorized_emails/${acc.email}`, {
      code: acc.code,
      email: acc.email,
      addedBy: credentials.admin.uid,
    }, { fsUrl, projectId });
  }

  mkdirSync(join(rootDir, '.local'), { recursive: true });
  writeFileSync(credPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    projectId,
    authEmulator: authUrl,
    firestoreEmulator: fsUrl,
    accounts: credentials,
  }, null, 2));
  console.log(`LOCAL_SEED_CREDENTIALS: ${SEED_CREDENTIALS_REL}`);
  return { credPath, accounts: credentials };
}

function startWranglerWorker(forwardToConsole, { persistDir = '.wrangler/local-auth-state' } = {}) {
  const wranglerCli = resolveWranglerCli();
  const wranglerArgs = [
    'dev',
    '-c',
    'wrangler.local.jsonc',
    '--local',
    '--ip',
    '127.0.0.1',
    '--port',
    String(WORKER_PORT),
    '--inspector-port',
    String(WORKER_PORT + 1000),
    '--show-interactive-dev-session=false',
    '--persist-to',
    persistDir,
  ];
  const wranglerEnv = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
  const proc = wranglerCli
    ? spawn(process.execPath, [wranglerCli, ...wranglerArgs], {
      cwd: join(process.cwd(), 'workers', 'images'),
      stdio: 'pipe',
      env: wranglerEnv,
    })
    : spawn('npx', ['--yes', 'wrangler', ...wranglerArgs], {
      cwd: join(process.cwd(), 'workers', 'images'),
      shell: true,
      stdio: 'pipe',
      env: wranglerEnv,
    });
  const capture = attachProcessCapture(proc, { forwardToConsole });
  return { proc, getLogs: capture.getLogs, getExitInfo: capture.getExitInfo };
}

export async function waitForWorkerReady(logsOrOptions = {}, opts = {}) {
  const {
    workerUrl = WORKER_URL,
    originUrl = getViteUrl(),
    timeoutMs = WORKER_READY_TIMEOUT_MS,
    probeTimeoutMs = 5000,
    pollIntervalMs = 400,
    fetcher = fetch,
  } = opts || {};
  const effectiveTimeoutMs = resolveBoundedTimeoutMs(timeoutMs, {
    defaultMs: WORKER_READY_TIMEOUT_MS,
    maxMs: WORKER_READY_TIMEOUT_MAX_MS,
  });
  const baseCapture = typeof logsOrOptions === 'function' ? { getLogs: logsOrOptions } : (logsOrOptions || {});
  let lastProbe = { ok: false, status: null, url: `${workerUrl}/v1/images/bad`, detail: 'not checked' };
  const startedAt = Date.now();
  await waitForCheck(
    `Wrangler local Worker (${workerUrl})`,
    async () => {
      lastProbe = await probeEndpoint(`${workerUrl}/v1/images/bad`, {
        fetcher,
        headers: { Origin: originUrl },
        timeoutMs: probeTimeoutMs,
        validateStatus: (s) => s === 400,
      });
      return lastProbe.ok;
    },
    effectiveTimeoutMs,
    {
      ...baseCapture,
      pollIntervalMs,
      getDiagnostics: () => `Wrangler (${lastProbe.url}) -> ${lastProbe.detail}`,
    }
  );
  return { readyMs: Date.now() - startedAt };
}

async function runVerification({ workerHolder, restartWorker, seedAccounts, getWorkerReadyMs = () => null }) {
  const require = createRequire(new URL('../tools/firebase/package.json', import.meta.url));
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });

  const preAuthRequests = [];
  const preAuthResponses = [];
  const networkPolicy = { typeA: 0, typeB: [], typeC: [] };
  const STATIC_C_HOSTS = new Set(['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com']);
  const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

  try {
    const context = await browser.newContext();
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

    page.on('request', (req) => {
      if (req.url().includes('/v1/auth/email-status')) {
        if (req.url().includes('zerocoder-images.zerocoder-dev.workers.dev')) {
          throw new Error(`Forbidden fallback to Production Worker observed: ${req.url()}`);
        }
        preAuthRequests.push({
          url: req.url(),
          method: req.method(),
          postData: JSON.parse(req.postData() || '{}'),
        });
      }
    });
    page.on('response', async (res) => {
      if (res.url().includes('/v1/auth/email-status')) {
        let body = null;
        try { body = await res.json(); } catch { }
        preAuthResponses.push({ url: res.url(), status: res.status(), body });
      }
    });

    const checkStep2 = async (email, expectedBanner, expectedSubtitle) => {
      await page.waitForFunction(
        () => Boolean(document.querySelector('input[name="cf-turnstile-response"]')?.value),
        { timeout: 15000 }
      );
      await page.fill('input[type="email"]', email);
      await page.click('button[type="submit"]');
      await page.waitForSelector('button:has-text("Use a different email")', { timeout: 15000 });
      const text = await page.locator('body').innerText();
      assert.match(text, expectedBanner, `Expected ${expectedBanner} for ${email}, got:\n${text}`);
      if (expectedSubtitle) {
        assert.match(text, expectedSubtitle, `Expected ${expectedSubtitle} for ${email}, got:\n${text}`);
      }
      return text;
    };

    // 1. Navigate to /auth -> verify Green (full Sole Admin sign-in), Gray, Red (no grant), and Blue + full Sign In + Account Switch
    await page.goto(`${getViteUrl()}/auth`, { waitUntil: 'domcontentloaded' });
    await checkStep2('keieszero2412@gmail.com', /Access Code:\s*Green/i, /Admin verified — Enter your password to sign in/i);
    await page.fill('input[type="password"]', seedAccounts.admin.password);
    await page.click('button[type="submit"]');
    await page.waitForSelector('button[aria-label="Admin Dashboard"]', { timeout: 15000 });
    assert.match(await page.locator('.global-header').innerText(), /Code:\s*Green/i);
    await page.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first().click();
    await page.waitForURL('**/auth', { timeout: 15000 });

    await checkStep2('nobody@virtual.local', /Access Code:\s*Red/i, /Access Denied — This email is not authorized/i);

    await page.click('button:has-text("Use a different email")');
    await checkStep2('gray@gmail.com', /Access Code:\s*Gray/i, /GrayCode verified — Enter your password to continue/i);
    await page.fill('input[type="password"]', seedAccounts.gray.password);
    await page.click('button[type="submit"]');
    await page.waitForSelector('.global-header', { timeout: 15000 });
    assert.match(await page.locator('.global-header').innerText(), /Code:\s*Gray/i);

    // Sign out and switch to Blue -> full Sign In
    await page.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first().click();
    await page.waitForURL('**/auth', { timeout: 15000 });
    await checkStep2('blue1@ftu.edu.vn', /Access Code:\s*Blue/i, /BlueCode verified — Enter your password to sign in/i);
    await page.fill('input[type="password"]', seedAccounts.blue.password);
    await page.click('button[type="submit"]');
    await page.waitForSelector('.global-header', { timeout: 15000 });
    assert.match(await page.locator('.global-header').innerText(), /Code:\s*Blue/i);

    // Sign out for Worker unavailability & recovery test
    await page.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first().click();
    await page.waitForURL('**/auth', { timeout: 15000 });

    // 2. Browser HTTP 400 reproduction & Turnstile deterministic stub matrix (reject 403, replay 403, timeout 503)
    await checkStep2(
      'bad..email@example.com',
      /Access Code:\s*Unverified/i,
      /Invalid request \(HTTP 400\)\. Please retry\. This does not mean the email lacks access\./i
    );

    await page.evaluate(() => { window.__ZC_TURNSTILE_STUB_TOKEN__ = 'TURNSTILE_STUB_REJECT'; });
    await page.click('button:has-text("Use a different email")');
    await checkStep2(
      'blue1@ftu.edu.vn',
      /Access Code:\s*Unverified/i,
      /Security or origin verification was rejected \(HTTP 403\)\. Please retry\. This does not mean the email lacks access\./i
    );

    await page.evaluate(() => { window.__ZC_TURNSTILE_STUB_TOKEN__ = 'fixed-replay-tok-1'; });
    await page.click('button:has-text("Use a different email")');
    await checkStep2('blue1@ftu.edu.vn', /Access Code:\s*Blue/i, /BlueCode verified — Enter your password to sign in/i);
    await page.click('button:has-text("Use a different email")');
    await checkStep2(
      'blue1@ftu.edu.vn',
      /Access Code:\s*Unverified/i,
      /Security or origin verification was rejected \(HTTP 403\)\. Please retry\. This does not mean the email lacks access\./i
    );

    await page.evaluate(() => { window.__ZC_TURNSTILE_STUB_TOKEN__ = 'TURNSTILE_STUB_TIMEOUT'; });
    await page.click('button:has-text("Use a different email")');
    await checkStep2(
      'blue1@ftu.edu.vn',
      /Access Code:\s*Unverified/i,
      /The access verification service is unavailable \(HTTP 503\)\. This does not mean the email lacks access\./i
    );
    await page.evaluate(() => { window.__ZC_TURNSTILE_STUB_TOKEN__ = ''; });
    await page.click('button:has-text("Use a different email")');

    // 3. Kill Local Worker -> must show Unverified (no silent fallback to Production Worker!)
    killProc(workerHolder.current.proc);
    await waitForCheck('Wrangler local Worker stopped', async () => !(await isReachable(`${WORKER_URL}/v1/images/bad`)), 10000);
    await checkStep2(
      'blue1@ftu.edu.vn',
      /Access Code:\s*Unverified/i,
      /Worker unreachable \(network or CORS error reaching the access verification service\)\. This does not mean the email lacks access\./i
    );

    // 3. Restart Local Worker -> retry in UI -> Access Code: Blue recovers
    await restartWorker();
    await page.click('button:has-text("Use a different email")');
    await checkStep2('blue1@ftu.edu.vn', /Access Code:\s*Blue/i, /BlueCode verified — Enter your password to sign in/i);

    // Assert every browser pre-auth request hit local Worker only, with Turnstile token & demo projectId
    assert.ok(preAuthRequests.length >= 6, `Expected at least 6 pre-auth requests, got ${preAuthRequests.length}`);
    for (const r of preAuthRequests) {
      assert.ok(r.url.startsWith(`${WORKER_URL}/v1/auth/email-status`), `Unexpected pre-auth URL: ${r.url}`);
      assert.equal(r.method, 'POST');
      assert.equal(r.postData.projectId, PROJECT_ID);
      assert.ok(typeof r.postData.turnstileToken === 'string' && r.postData.turnstileToken.length > 0, 'Missing Turnstile token');
    }

    // 4. Verify real Worker HTTP 400 (malformed JSON / invalid email) and Turnstile 403 (missing/invalid token)
    const badJsonRes = await fetch(`${WORKER_URL}/v1/auth/email-status`, {
      method: 'POST',
      headers: { Origin: getViteUrl(), 'Content-Type': 'application/json' },
      body: '{malformed',
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = await badJsonRes.json();
    assert.ok(!('accessCode' in badJsonBody), '400 response must not contain accessCode');

    const badEmailRes = await fetch(`${WORKER_URL}/v1/auth/email-status`, {
      method: 'POST',
      headers: { Origin: getViteUrl(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bad..email@example.com', projectId: PROJECT_ID }),
    });
    assert.equal(badEmailRes.status, 400);

    const missingTurnstileRes = await fetch(`${WORKER_URL}/v1/auth/email-status`, {
      method: 'POST',
      headers: { Origin: getViteUrl(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'blue1@ftu.edu.vn', projectId: PROJECT_ID }),
    });
    assert.equal(missingTurnstileRes.status, 403);
    const missingTurnstileBody = await missingTurnstileRes.json();
    assert.ok(!('accessCode' in missingTurnstileBody), '403 response must not contain accessCode');

    // 5. Verify Image & PDF routes remain intact on Local Worker
    const imgNoAuth = await fetch(`${WORKER_URL}/v1/images/${'a'.repeat(64)}`, { headers: { Origin: getViteUrl() } });
    assert.equal(imgNoAuth.status, 401);
    const imgBad = await fetch(`${WORKER_URL}/v1/images/bad`, { headers: { Origin: getViteUrl() } });
    assert.equal(imgBad.status, 400);
    const imgPost = await fetch(`${WORKER_URL}/v1/images/${'a'.repeat(64)}`, { method: 'POST', headers: { Origin: getViteUrl() } });
    assert.equal(imgPost.status, 405);
    const pdfNoAuth = await fetch(`${WORKER_URL}/v1/pdfs`, { headers: { Origin: getViteUrl() } });
    assert.equal(pdfNoAuth.status, 401);

    assert.equal(networkPolicy.typeB.length, 0, `Forbidden Type B network requests detected: ${networkPolicy.typeB.join(', ')}`);
    await context.close();
    console.log('DEV_LOCAL_AUTH_VERIFY: PASS', JSON.stringify({
      preAuthRequestCount: preAuthRequests.length,
      preAuthResponses,
      networkPolicy: {
        typeA: networkPolicy.typeA,
        typeB: networkPolicy.typeB.length,
        typeC: Array.from(new Set(networkPolicy.typeC)),
      },
      workerUrl: WORKER_URL,
      workerReadyMs: getWorkerReadyMs(),
      viteUrl: getViteUrl(),
      imageStatuses: [imgNoAuth.status, imgBad.status, imgPost.status],
      pdfStatus: pdfNoAuth.status,
    }));
  } finally {
    await browser.close();
  }
}

async function main() {
  const verifyMode = (
    process.argv.includes('--verify') ||
    process.env.DEV_LOCAL_VERIFY === 'true' ||
    process.env.npm_config_verify === 'true'
  );
  if (verifyMode && !process.env.LOCAL_VITE_PORT) {
    vitePort = 5174;
  }
  let emuProc = null;
  const workerHolder = { current: null };
  let viteProc = null;
  let cleanedUp = false;
  let shouldExportEmulators = false;

  const persistRoot = verifyMode ? null : assertVerifiedPersistPath(DEV_STATE_REL);
  const emuPersistDir = persistRoot ? assertVerifiedPersistPath(EMULATOR_PERSIST_REL) : null;
  const wrPersistDir = persistRoot ? assertVerifiedPersistPath(WRANGLER_PERSIST_REL) : '.wrangler/local-auth-state';
  const emuConfig = buildEmulatorSpawnConfig({
    rootDir: process.cwd(),
    verifyMode,
    persistRoot,
    emuPersistDir,
    projectId: PROJECT_ID,
  });

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    killProc(viteProc);
    if (workerHolder.current?.proc) killProc(workerHolder.current.proc);
    if (!verifyMode && emuProc && emuPersistDir && shouldExportEmulators) {
      exportEmulatorState(emuPersistDir, { workDir: emuConfig.workDir });
    }
    killProc(emuProc);
    if (!verifyMode && persistRoot) {
      cleanupStrayEmulatorExports(persistRoot);
    }
    if (verifyMode) {
      try {
        rmSync(join(process.cwd(), 'workers', 'images', '.wrangler', 'local-auth-state'), { recursive: true, force: true });
      } catch {
        // ignore cleanup errors
      }
    }
  };

  process.on('SIGINT', () => { cleanup(); process.exit(0); });
  process.on('SIGTERM', () => { cleanup(); process.exit(0); });
  process.on('SIGBREAK', () => { cleanup(); process.exit(0); });
  if (process.stdin && typeof process.stdin.on === 'function' && !verifyMode) {
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      if (/\b(stop|exit|quit)\b/i.test(String(chunk))) {
        cleanup();
        process.exit(0);
      }
    });
    process.stdin.resume();
  }

  try {
    const { env: localAuthEnv, ambientWorkerUrlOverridden } = buildLocalAuthRuntimeEnv({
      env: process.env,
      rootDir: process.cwd(),
      workerUrl: WORKER_URL,
    });
    if (ambientWorkerUrlOverridden) {
      console.log(`[dev:local-auth] Overriding ambient .env VITE_IMAGES_WORKER_URL with local loopback Worker (${WORKER_URL}).`);
    }
    assertLocalSeedSafe({ projectId: PROJECT_ID, authUrl: AUTH_URL, fsUrl: FS_URL, workerUrl: WORKER_URL, env: localAuthEnv });
    verifyFirebaseConfig({ rootDir: process.cwd(), projectId: PROJECT_ID });
    await assertPortAvailable(WORKER_PORT, 'Wrangler Local Worker', { envVar: 'LOCAL_WORKER_PORT' });
    await assertPortAvailable(vitePort, 'Vite Frontend');
    if (!verifyMode) {
      mkdirSync(emuPersistDir, { recursive: true });
      mkdirSync(wrPersistDir, { recursive: true });
    }

    // Stage 1: Firebase Auth & Firestore Emulators
    const firebaseCli = resolveFirebaseCli();
    const { emuArgs, workDir: emuWorkDir, hasPriorExport } = emuConfig;
    const emuResult = await ensureEmulatorsReady({
      authUrl: AUTH_URL,
      fsUrl: FS_URL,
      timeoutMs: EMULATOR_READY_TIMEOUT_MS,
      forwardToConsole: !verifyMode,
      spawnEmulators: () => (
        firebaseCli
          ? spawn(process.execPath, [firebaseCli, ...emuArgs], {
            cwd: emuWorkDir,
            stdio: 'pipe',
            env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' },
          })
          : spawn('npx', ['--yes', 'firebase', ...emuArgs], {
            cwd: emuWorkDir,
            shell: true,
            stdio: 'pipe',
            env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' },
          })
      ),
    });
    emuProc = emuResult.emuProc;

    let seedResult = null;
    if (process.env.DEV_LOCAL_SKIP_SEED !== 'true') {
      seedResult = await seedBaselineData({ env: localAuthEnv });
    }
    if (!hasPriorExport) {
      shouldExportEmulators = true;
    }

    // Stage 2: Wrangler Local Worker
    let lastWorkerReadyMs = null;
    const startAndAwaitWorker = async () => {
      workerHolder.current = startWranglerWorker(!verifyMode, { persistDir: wrPersistDir });
      const res = await waitForWorkerReady({
        getLogs: workerHolder.current.getLogs,
        getExitInfo: workerHolder.current.getExitInfo,
      });
      lastWorkerReadyMs = res.readyMs;
    };
    await startAndAwaitWorker();

    // Stage 2B: Idempotent Database PDF Auto-Bootstrap (bounded timeout, non-fatal on missing source or timeout)
    if (!verifyMode && process.env.DEV_LOCAL_SKIP_PDF_BOOTSTRAP !== 'true') {
      if (!process.env.VITE_APP_ENV) process.env.VITE_APP_ENV = 'local-emulator';
      if (!process.env.VITE_USE_FIREBASE_EMULATOR) process.env.VITE_USE_FIREBASE_EMULATOR = 'true';
      try {
        const { bootstrapLocalDatabaseLectures } = await import('./import-local-database-lectures.mjs');
        const bootResult = await bootstrapLocalDatabaseLectures({
          workerUrl: WORKER_URL,
          originUrl: getViteUrl(),
        });
        shouldExportEmulators = true;
        if (emuProc && emuPersistDir && bootResult && (bootResult.uploaded > 0 || bootResult.updated > 0)) {
          exportEmulatorState(emuPersistDir, { workDir: emuConfig.workDir });
        }
      } catch (bootErr) {
        console.warn(`[dev:local-auth] WARNING: Database PDF auto-bootstrap did not complete (${bootErr?.message || bootErr}). Continuing local stack.`);
      }
    } else if (!verifyMode) {
      shouldExportEmulators = true;
    }

    // Stage 3: Vite Frontend
    const viteCli = resolveViteCli();
    const viteArgs = [
      '--host',
      ...(process.env.LOCAL_VITE_HOST ? [process.env.LOCAL_VITE_HOST] : []),
      '--port',
      String(vitePort),
      '--strictPort',
      '--mode',
      'local-emulator',
    ];
    const viteEnv = {
      ...localAuthEnv,
      VITE_APP_ENV: 'local-emulator',
      VITE_USE_FIREBASE_EMULATOR: 'true',
      VITE_LOCAL_PREAUTH_URL: WORKER_URL,
      VITE_IMAGES_WORKER_URL: WORKER_URL,
      VITE_IMAGES_ENABLED: 'true',
      VITE_TURNSTILE_SITE_KEY: process.env.VITE_TURNSTILE_SITE_KEY ?? '1x00000000000000000000AA',
    };
    viteProc = viteCli
      ? spawn(process.execPath, [viteCli, ...viteArgs], {
        stdio: 'pipe',
        env: viteEnv,
      })
      : spawn('npx', ['vite', ...viteArgs], {
        shell: true,
        stdio: 'pipe',
        env: viteEnv,
      });
    const viteCapture = attachProcessCapture(viteProc, { forwardToConsole: !verifyMode });
    let lastViteProbe = { ok: false, status: null, url: `${getViteUrl()}/auth`, detail: 'not checked' };
    await waitForCheck(
      `Vite Frontend (${getViteUrl()})`,
      async () => {
        lastViteProbe = await probeEndpoint(`${getViteUrl()}/auth`, { timeoutMs: 5000 });
        return lastViteProbe.ok;
      },
      VITE_READY_TIMEOUT_MS,
      {
        getLogs: viteCapture.getLogs,
        getExitInfo: viteCapture.getExitInfo,
        getDiagnostics: () => `Vite (${lastViteProbe.url}) -> ${lastViteProbe.detail}`,
      }
    );

    console.log('DEV_LOCAL_AUTH_READY', JSON.stringify({
      projectId: PROJECT_ID,
      authEmulator: AUTH_URL,
      firestoreEmulator: FS_URL,
      localWorker: WORKER_URL,
      workerReadyMs: lastWorkerReadyMs,
      frontend: getViteUrl(),
      frontendLocalhost: `http://localhost:${vitePort}`,
      persistDir: persistRoot ? DEV_STATE_REL : null,
      managedPids: {
        emulator: emuProc?.pid || null,
        worker: workerHolder.current?.proc?.pid || null,
        vite: viteProc?.pid || null,
      },
      managedPorts: [9099, 8080, WORKER_PORT, vitePort],
    }));

    if (verifyMode) {
      await runVerification({
        workerHolder,
        restartWorker: startAndAwaitWorker,
        seedAccounts: seedResult?.accounts,
        getWorkerReadyMs: () => lastWorkerReadyMs,
      });
      cleanup();
      return;
    }

    await new Promise(() => { });
  } catch (err) {
    cleanup();
    throw err;
  }
}

const isDirectRun = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
