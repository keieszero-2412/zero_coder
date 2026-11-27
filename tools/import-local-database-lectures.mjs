import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { assertLocalSeedSafe } from './dev-local-auth.mjs';

const DEFAULT_SOURCE_DIR = 'D:\\FTU\\3.1\\DATABASE\\Lectures';
const PROJECT_ID = 'demo-zerocoder-r2';
const AUTH_URL = 'http://127.0.0.1:9099';
const FS_URL = 'http://127.0.0.1:8080';
const DEFAULT_WORKER_URL = `http://127.0.0.1:${Number(process.env.LOCAL_WORKER_PORT || 8787)}`;
const DEFAULT_ORIGIN_URL = `http://127.0.0.1:${Number(process.env.LOCAL_VITE_PORT || 5173)}`;
const CRED_PATH = path.join(process.cwd(), '.local', 'seed-credentials.json');
const MANIFEST_PATH = path.join(process.cwd(), '.local', 'database-lectures-manifest.json');
const DEFAULT_BOOTSTRAP_TIMEOUT_MS = Number(process.env.LOCAL_BOOTSTRAP_TIMEOUT_MS || 60000);

async function signInEmulator(email, password) {
  const res = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const json = await res.json();
  if (!res.ok || !json.idToken) {
    throw new Error(`Emulator sign-in failed for ${email}: ${json.error?.message || res.status}`);
  }
  return json.idToken;
}

async function getExistingLecturesMap(adminApi) {
  const lectures = await adminApi.listPdfMetadata();
  const map = new Map();
  for (const doc of lectures || []) {
    if (doc?.lectureId && doc?.status !== 'deleting') {
      map.set(doc.lectureId, doc);
    }
  }
  return map;
}

function createRetryOperationId(item) {
  const rand = randomBytes(3).toString('hex');
  return `import-${item.lectureId}-${item.sha256.slice(0, 12)}-${Date.now().toString(36).slice(-6)}-${rand}`.slice(0, 128);
}

export async function reconcileSingleLecture({
  item,
  prev,
  meta,
  adminApi,
  blueApi,
  allowUpdate = false,
  logger = console,
}) {
  if (!prev) {
    try {
      const res = await adminApi.uploadPdf({
        file: item.bytes,
        metadata: meta,
        operationId: item.operationId,
      });
      return { action: 'uploaded', lectureId: item.lectureId, version: res.version, r2Key: res.r2Key };
    } catch (err) {
      if (err?.status !== 409) throw err;

      let current = null;
      try {
        current = await adminApi.getPdfMetadata(item.lectureId);
      } catch (metaErr) {
        if (metaErr?.status !== 404) throw metaErr;
      }

      if (!current) {
        logger.warn(`[dev:local-auth] Reconciling local split-brain R2 collision for ${item.lectureId} with fresh operationId.`);
        const retryRes = await adminApi.uploadPdf({
          file: item.bytes,
          metadata: meta,
          operationId: createRetryOperationId(item),
        });
        return {
          action: 'uploaded',
          lectureId: item.lectureId,
          version: retryRes.version,
          r2Key: retryRes.r2Key,
          reconciledConflict: true,
        };
      }

      if (current.sha256 === item.sha256 && Number(current.byteSize) === item.byteSize) {
        if (current.status !== 'published' && current.updateTime && current.status !== 'deleting') {
          await adminApi.updatePdfMetadata(item.lectureId, {
            metadata: { status: 'published' },
            expectedUpdateTime: current.updateTime,
            operationId: createRetryOperationId(item),
          });
        }
        return { action: 'skipped', lectureId: item.lectureId, version: current.version, r2Key: current.r2Key };
      }

      throw err;
    }
  }

  if (prev.sha256 === item.sha256 && Number(prev.byteSize) === item.byteSize) {
    if (prev.status !== 'published' && prev.updateTime && prev.status !== 'deleting') {
      await adminApi.updatePdfMetadata(item.lectureId, {
        metadata: { status: 'published' },
        expectedUpdateTime: prev.updateTime,
        operationId: createRetryOperationId(item),
      });
    }

    try {
      const dl = await blueApi.downloadPdf(item.lectureId);
      if (dl.bytes.byteLength === item.byteSize && dl.sha256 === item.sha256) {
        return {
          action: 'skipped',
          lectureId: item.lectureId,
          version: prev.version,
          r2Key: prev.r2Key,
          verifiedDownload: dl,
        };
      }
      logger.warn(`[dev:local-auth] Reconciling checksum/size drift for ${item.lectureId}.`);
    } catch (dlErr) {
      if (dlErr?.status !== 409 && dlErr?.status !== 404) throw dlErr;
      logger.warn(`[dev:local-auth] Reconciling missing/inconsistent R2 binary for ${item.lectureId} (HTTP ${dlErr.status}).`);
    }

    const res = await adminApi.replacePdf(item.lectureId, {
      file: item.bytes,
      metadata: meta,
      operationId: createRetryOperationId(item),
    });
    return {
      action: 'updated',
      lectureId: item.lectureId,
      version: res.version,
      r2Key: res.r2Key,
      reconciledMissingBinary: true,
    };
  }

  if (prev.status === 'published' && !allowUpdate) {
    throw new Error(`Refusing to overwrite published lecture ${item.lectureId} without --allow-update`);
  }

  const res = await adminApi.replacePdf(item.lectureId, {
    file: item.bytes,
    metadata: meta,
    operationId: createRetryOperationId(item),
  });
  return { action: 'updated', lectureId: item.lectureId, version: res.version, r2Key: res.r2Key };
}

export async function waitForBootstrapDependencies({
  fsUrl = FS_URL,
  workerUrl = DEFAULT_WORKER_URL,
  originUrl = DEFAULT_ORIGIN_URL,
  timeoutMs = DEFAULT_BOOTSTRAP_TIMEOUT_MS,
  pollIntervalMs = 350,
  fetcher = fetch,
} = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastReason = 'not checked';
  while (Date.now() < deadline) {
    try {
      const [fsRes, wrRes] = await Promise.all([
        fetcher(`${fsUrl}/`, { signal: AbortSignal.timeout(1500) }),
        fetcher(`${workerUrl}/v1/images/bad`, {
          headers: { Origin: originUrl },
          signal: AbortSignal.timeout(1500),
        }),
      ]);
      if (fsRes.status > 0 && wrRes.status === 400) {
        return true;
      }
      lastReason = `firestore=${fsRes.status}, worker=${wrRes.status}`;
    } catch (err) {
      lastReason = err?.message || String(err);
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for Firestore & Worker readiness (${lastReason}).`);
}

export async function buildSourceManifest(sourceDir = DEFAULT_SOURCE_DIR) {
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Source directory not found: ${sourceDir}`);
  }
  const entries = fs.readdirSync(sourceDir, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.pdf$/i.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  const seenSha = new Map();
  const items = [];
  for (let idx = 0; idx < entries.length; idx += 1) {
    const filename = entries[idx].name;
    const fullPath = path.join(sourceDir, filename);
    const bytes = new Uint8Array(fs.readFileSync(fullPath));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const stem = filename.replace(/\.pdf$/i, '');
    const numMatch = stem.match(/^Lecture\s+(\d+)\s*-\s*(.+)$/i);
    const order = numMatch ? Number(numMatch[1]) : idx + 1;
    const numStr = String(order).padStart(2, '0');
    const lectureId = `db-lecture-${numStr}`;
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    const pageCount = doc.getPageCount();
    const isDuplicate = seenSha.has(sha256);
    if (!isDuplicate) seenSha.set(sha256, filename);

    items.push({
      lectureId,
      title: stem,
      description: `Database Systems — ${stem} (${pageCount} pages)`,
      term: 'mid-term',
      chapter: `Lecture ${numStr}`,
      order,
      status: 'published',
      sourceRelativePath: filename,
      byteSize: bytes.byteLength,
      sha256,
      pageCount,
      isDuplicate,
      operationId: `import-${lectureId}-${sha256.slice(0, 12)}`,
      bytes,
    });
  }
  return items;
}

export async function bootstrapLocalDatabaseLectures({
  sourceDir = process.env.LOCAL_DATABASE_LECTURES_DIR || DEFAULT_SOURCE_DIR,
  allowUpdate = false,
  projectId = PROJECT_ID,
  authUrl = AUTH_URL,
  fsUrl = FS_URL,
  workerUrl = DEFAULT_WORKER_URL,
  originUrl = DEFAULT_ORIGIN_URL,
  credPath = CRED_PATH,
  manifestPath = MANIFEST_PATH,
  timeoutMs = DEFAULT_BOOTSTRAP_TIMEOUT_MS,
  logger = console,
} = {}) {
  assertLocalSeedSafe({ projectId, authUrl, fsUrl, workerUrl, env: process.env });
  if (!process.env.VITE_APP_ENV) process.env.VITE_APP_ENV = 'local-emulator';
  if (!process.env.VITE_USE_FIREBASE_EMULATOR) process.env.VITE_USE_FIREBASE_EMULATOR = 'true';
  const { createPdfApi } = await import('../src/utils/pdfService.js');
  if (!fs.existsSync(credPath)) {
    throw new Error(`Missing ${credPath}. Run npm run dev:local-auth (or seedBaselineData) first.`);
  }

  let sourceReadable = false;
  try {
    sourceReadable = fs.existsSync(sourceDir) && fs.statSync(sourceDir).isDirectory();
    if (sourceReadable) fs.readdirSync(sourceDir);
  } catch {
    sourceReadable = false;
  }
  if (!sourceReadable) {
    logger.warn(`[dev:local-auth] WARNING: Source PDF directory not found or unreadable: ${sourceDir}. Skipping Database PDF auto-bootstrap without modifying existing persisted state.`);
    return {
      skippedBootstrap: true,
      reason: 'missing_source',
      uploaded: 0,
      skipped: 0,
      updated: 0,
      failed: 0,
      verified: 0,
    };
  }

  await waitForBootstrapDependencies({ fsUrl, workerUrl, originUrl, timeoutMs });

  const creds = JSON.parse(fs.readFileSync(credPath, 'utf8'));
  const adminToken = await signInEmulator(creds.accounts.admin.email, creds.accounts.admin.password);
  const blueToken = await signInEmulator(creds.accounts.blue.email, creds.accounts.blue.password);

  const workerFetch = (url, init = {}) => fetch(url, {
    ...init,
    headers: { Origin: originUrl, ...(init.headers || {}) },
  });

  const adminApi = createPdfApi({
    auth: { currentUser: { uid: creds.accounts.admin.uid, getIdToken: async () => adminToken } },
    baseUrl: workerUrl,
    enabled: true,
    allowLoopback: true,
    fetcher: workerFetch,
  });

  const blueApi = createPdfApi({
    auth: { currentUser: { uid: creds.accounts.blue.uid, getIdToken: async () => blueToken } },
    baseUrl: workerUrl,
    enabled: true,
    allowLoopback: true,
    fetcher: workerFetch,
  });

  const sourceItems = await buildSourceManifest(sourceDir);
  const existing = await getExistingLecturesMap(adminApi);

  const summary = { uploaded: [], skipped: [], updated: [], failed: [], verified: [] };
  const verifiedDownloads = new Map();

  for (const item of sourceItems) {
    const prev = existing.get(item.lectureId);
    const meta = {
      lectureId: item.lectureId,
      title: item.title,
      description: item.description,
      term: item.term,
      chapter: item.chapter,
      order: item.order,
      status: item.status,
    };

    try {
      const outcome = await reconcileSingleLecture({
        item,
        prev,
        meta,
        adminApi,
        blueApi,
        allowUpdate,
        logger,
      });
      if (outcome.verifiedDownload) {
        verifiedDownloads.set(item.lectureId, outcome.verifiedDownload);
      }
      summary[outcome.action].push({
        lectureId: item.lectureId,
        version: outcome.version,
        r2Key: outcome.r2Key,
      });
    } catch (err) {
      summary.failed.push({ lectureId: item.lectureId, error: err?.message || String(err) });
    }
  }

  if (summary.failed.length > 0) {
    throw new Error(`IMPORT_FAILURES: ${JSON.stringify(summary.failed)}`);
  }

  const afterMap = await getExistingLecturesMap(adminApi);
  for (const item of sourceItems) {
    const fsDoc = afterMap.get(item.lectureId);
    assert.ok(fsDoc, `Missing Firestore metadata for ${item.lectureId}`);
    assert.equal(fsDoc.sha256, item.sha256, `Firestore sha256 mismatch for ${item.lectureId}`);
    assert.equal(Number(fsDoc.byteSize), item.byteSize, `Firestore byteSize mismatch for ${item.lectureId}`);
    assert.equal(fsDoc.status, 'published', `Expected published status for ${item.lectureId}`);

    const dl = verifiedDownloads.get(item.lectureId) || await blueApi.downloadPdf(item.lectureId);
    assert.equal(dl.bytes.byteLength, item.byteSize, `Downloaded byteLength mismatch for ${item.lectureId}`);
    assert.equal(dl.sha256, item.sha256, `Downloaded sha256 mismatch for ${item.lectureId}`);
    summary.verified.push({
      lectureId: item.lectureId,
      sourceRelativePath: item.sourceRelativePath,
      byteSize: item.byteSize,
      sha256: item.sha256,
      r2Key: fsDoc.r2Key,
      version: fsDoc.version,
    });
  }

  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    sourceDir,
    projectId,
    workerUrl,
    totalSourcePdfs: sourceItems.length,
    summary: {
      uploaded: summary.uploaded.length,
      skipped: summary.skipped.length,
      updated: summary.updated.length,
      failed: summary.failed.length,
      verified: summary.verified.length,
    },
    entries: summary.verified,
  }, null, 2));

  const result = {
    manifestPath: '.local/database-lectures-manifest.json',
    uploaded: summary.uploaded.length,
    skipped: summary.skipped.length,
    updated: summary.updated.length,
    failed: summary.failed.length,
    verified: summary.verified.length,
  };
  logger.log('IMPORT_LOCAL_DB_LECTURES:', JSON.stringify(result));
  return result;
}

const isDirectRun = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) {
  bootstrapLocalDatabaseLectures({ allowUpdate: process.argv.includes('--allow-update') }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
