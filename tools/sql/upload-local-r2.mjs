import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const LOCAL_SQL_R2_BUCKET = 'zerocoder-images-private-local';
export const LOCAL_WRANGLER_CONFIG = 'workers/images/wrangler.local.jsonc';
export const DEFAULT_SOURCE_DIR = '.local/sql-dbs';
export const DEFAULT_PERSIST_DIR = '.local/wrangler-sql-r2-state';

const FORBIDDEN_FLAGS = new Set([
  '--remote',
  '-e',
  '--env',
  '--api-token',
  '--account-id',
]);

export function assertLocalOnlyEnv(env = process.env) {
  const token = String(env?.CLOUDFLARE_API_TOKEN || '').trim();
  const accountId = String(env?.CLOUDFLARE_ACCOUNT_ID || '').trim();
  if (token || accountId) {
    throw new Error(
      'Refusing local R2 seed while CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID is set in environment.'
    );
  }
}

export function buildLocalWranglerR2Args({
  bucket = LOCAL_SQL_R2_BUCKET,
  key,
  filePath,
  persistTo,
  configPath = LOCAL_WRANGLER_CONFIG,
  contentType = 'application/octet-stream',
  extraArgs = [],
} = {}) {
  if (bucket !== LOCAL_SQL_R2_BUCKET) {
    throw new Error(`Refusing non-local R2 bucket: ${String(bucket)}`);
  }
  const normalizedConfig = String(configPath || '').replace(/\\/g, '/');
  if (!normalizedConfig.endsWith('wrangler.local.jsonc')) {
    throw new Error(`Refusing non-local Wrangler config: ${String(configPath)}`);
  }
  if (!persistTo || !String(persistTo).trim()) {
    throw new Error('persistTo directory is required for local Wrangler R2 seeding.');
  }
  if (!key || !String(key).trim()) {
    throw new Error('R2 object key is required.');
  }
  if (!filePath || !String(filePath).trim()) {
    throw new Error('Source filePath is required.');
  }
  if (!contentType || !String(contentType).trim()) {
    throw new Error('contentType is required.');
  }
  for (const arg of extraArgs || []) {
    const token = String(arg).trim();
    const flag = token.split('=')[0].toLowerCase();
    if (FORBIDDEN_FLAGS.has(flag)) {
      throw new Error(`Forbidden remote/env Wrangler flag refused: ${token}`);
    }
    throw new Error(`Unexpected extra Wrangler argument refused by fail-closed whitelist: ${token}`);
  }

  return [
    'r2',
    'object',
    'put',
    `${bucket}/${key}`,
    '--local',
    '--persist-to',
    String(persistTo),
    '-c',
    String(configPath),
    '--file',
    String(filePath),
    '--content-type',
    String(contentType),
  ];
}

export function resolveLocalWranglerCli(rootDir = process.cwd()) {
  const direct = path.join(rootDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  if (fs.existsSync(direct)) return direct;

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const npxRoot = path.join(localAppData, 'npm-cache', '_npx');
  if (fs.existsSync(npxRoot)) {
    const candidates = [];
    for (const entry of fs.readdirSync(npxRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(npxRoot, entry.name, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
      if (fs.existsSync(candidate)) {
        candidates.push({ path: candidate, mtimeMs: fs.statSync(candidate).mtimeMs });
      }
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (candidates.length > 0) return candidates[0].path;
  }

  throw new Error('Unable to locate local wrangler.js CLI under node_modules or npx cache.');
}

function sha256FileUpper(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
}

function parseCliArgs(argv) {
  let persistTo = DEFAULT_PERSIST_DIR;
  let sourceDir = DEFAULT_SOURCE_DIR;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--remote' || arg.startsWith('--remote=') || arg === '--env' || arg === '-e') {
      throw new Error(`Forbidden remote flag refused: ${arg}`);
    }
    if (arg === '--persist-to' && argv[i + 1]) {
      persistTo = argv[++i];
      continue;
    }
    if (arg.startsWith('--persist-to=')) {
      persistTo = arg.slice('--persist-to='.length);
      continue;
    }
    if (arg === '--source-dir' && argv[i + 1]) {
      sourceDir = argv[++i];
      continue;
    }
    if (arg.startsWith('--source-dir=')) {
      sourceDir = arg.slice('--source-dir='.length);
      continue;
    }
    throw new Error(`Unsupported CLI argument: ${arg}`);
  }
  return { persistTo, sourceDir };
}

export function seedLocalSqlR2({
  rootDir = process.cwd(),
  sourceDir = DEFAULT_SOURCE_DIR,
  persistTo = DEFAULT_PERSIST_DIR,
  env = process.env,
} = {}) {
  assertLocalOnlyEnv(env);
  const absSource = path.resolve(rootDir, sourceDir);
  const absPersist = path.resolve(rootDir, persistTo);
  const absConfig = path.resolve(rootDir, LOCAL_WRANGLER_CONFIG);
  const manifestPath = path.join(absSource, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing SQLite manifest: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.databases) || manifest.databases.length === 0) {
    throw new Error('manifest.json contains no databases.');
  }

  fs.mkdirSync(absPersist, { recursive: true });
  const wranglerCli = resolveLocalWranglerCli(rootDir);

  const items = [
    {
      key: 'sql-dbs/manifest.json',
      filePath: manifestPath,
      contentType: 'application/json',
      expectedSha256: sha256FileUpper(manifestPath),
    },
    ...manifest.databases.flatMap((db) => {
      const filePath = path.join(absSource, db.filename);
      if (!fs.existsSync(filePath)) {
        throw new Error(`Missing SQLite database file: ${filePath}`);
      }
      const actualSha = sha256FileUpper(filePath);
      if (db.sha256 && actualSha !== String(db.sha256).toUpperCase()) {
        throw new Error(`SHA-256 mismatch for ${db.filename}: expected ${db.sha256}, got ${actualSha}`);
      }
      const out = [
        {
          key: `sql-dbs/${db.filename}`,
          filePath,
          contentType: 'application/octet-stream',
          expectedSha256: actualSha,
        },
      ];
      if (db.gzipFilename) {
        const gzPath = path.join(absSource, db.gzipFilename);
        if (fs.existsSync(gzPath)) {
          const actualGzSha = sha256FileUpper(gzPath);
          if (db.gzipSha256 && actualGzSha !== String(db.gzipSha256).toUpperCase()) {
            throw new Error(`Gzip SHA-256 mismatch for ${db.gzipFilename}: expected ${db.gzipSha256}, got ${actualGzSha}`);
          }
          out.push({
            key: `sql-dbs/${db.gzipFilename}`,
            filePath: gzPath,
            contentType: 'application/gzip',
            expectedSha256: actualGzSha,
          });
        }
      }
      return out;
    }),
  ];

  const uploaded = [];
  for (const item of items) {
    const args = buildLocalWranglerR2Args({
      bucket: LOCAL_SQL_R2_BUCKET,
      key: item.key,
      filePath: item.filePath,
      persistTo: absPersist,
      configPath: absConfig,
      contentType: item.contentType,
    });
    execFileSync(process.execPath, [wranglerCli, ...args], {
      cwd: rootDir,
      env,
      stdio: 'pipe',
      windowsHide: true,
    });
    uploaded.push({
      key: item.key,
      bytes: fs.statSync(item.filePath).size,
      sha256: item.expectedSha256,
    });
  }

  return { persistTo: absPersist, uploaded };
}

const isDirectRun =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const opts = parseCliArgs(process.argv.slice(2));
  const result = seedLocalSqlR2(opts);
  console.log(JSON.stringify(result, null, 2));
}
