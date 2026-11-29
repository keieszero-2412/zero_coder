import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  WORKER_READY_TIMEOUT_MAX_MS,
  assertLocalSeedSafe,
  assertPortAvailable,
  attachProcessCapture,
  buildEmulatorSpawnConfig,
  buildLocalAuthRuntimeEnv,
  checkPortAvailable,
  cleanupStrayEmulatorExports,
  ensureEmulatorsReady,
  probeEndpoint,
  resolveBoundedTimeoutMs,
  verifyFirebaseConfig,
  waitForCheck,
  waitForWorkerReady,
} from '../../tools/dev-local-auth.mjs';
import { reconcileSingleLecture } from '../../tools/import-local-database-lectures.mjs';

function makeFakeProc() {
  const proc = new EventEmitter();
  proc.pid = 424242;
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  return proc;
}

test('verifyFirebaseConfig validates firebase.json and demo-* projectId', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zc-fb-cfg-'));
  try {
    assert.throws(() => verifyFirebaseConfig({ rootDir: dir, projectId: 'demo-zerocoder-r2' }), /firebase\.json/);

    writeFileSync(join(dir, 'firebase.json'), JSON.stringify({
      emulators: {
        auth: { host: '127.0.0.1', port: 9099 },
        firestore: { host: '127.0.0.1', port: 8080 },
      },
    }));
    assert.throws(() => verifyFirebaseConfig({ rootDir: dir, projectId: 'non-demo-project' }), /demo-/);
    const cfg = verifyFirebaseConfig({ rootDir: dir, projectId: 'demo-zerocoder-r2' });
    assert.equal(cfg.emulators.auth.port, 9099);
    assert.equal(cfg.emulators.firestore.port, 8080);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('probeEndpoint distinguishes HTTP ready, unexpected 5xx, and network error', async () => {
  const okRes = await probeEndpoint('http://127.0.0.1:9099/', {
    fetcher: async () => new Response('ok', { status: 200 }),
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.status, 200);

  const err404 = await probeEndpoint('http://127.0.0.1:9099/', {
    fetcher: async () => new Response('not found', { status: 404 }),
  });
  assert.equal(err404.ok, false);
  assert.equal(err404.status, 404);
  assert.match(err404.detail, /HTTP 404/);

  const err503 = await probeEndpoint('http://127.0.0.1:8080/', {
    fetcher: async () => new Response('down', { status: 503 }),
  });
  assert.equal(err503.ok, false);
  assert.equal(err503.status, 503);
  assert.match(err503.detail, /HTTP 503/);

  const netErr = await probeEndpoint('http://127.0.0.1:9099/', {
    fetcher: async () => {
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    },
  });
  assert.equal(netErr.ok, false);
  assert.match(netErr.detail, /ECONNREFUSED/);
});

test('waitForCheck fails immediately when child process exits early with code and logs', async () => {
  const proc = makeFakeProc();
  const cap = attachProcessCapture(proc, { forwardToConsole: false });
  proc.stderr.emit('data', Buffer.from('Fatal: port already in use\n'));
  proc.emit('exit', 1, null);

  const started = Date.now();
  await assert.rejects(
    () => waitForCheck('Firebase Auth & Firestore Emulators', async () => false, 10000, {
      getLogs: cap.getLogs,
      getExitInfo: cap.getExitInfo,
      pollIntervalMs: 25,
    }),
    (err) => {
      assert.match(err.message, /exited before becoming ready/i);
      assert.match(err.message, /exitCode=1/);
      assert.match(err.message, /port already in use/);
      return true;
    }
  );
  assert.ok(Date.now() - started < 1500, 'Should fail immediately on early exit without waiting full timeout');
});

test('ensureEmulatorsReady succeeds when Auth + Firestore both become ready and skips spawn if already up', async () => {
  let spawnCount = 0;
  const killed = [];
  const resReuse = await ensureEmulatorsReady({
    authUrl: 'http://127.0.0.1:9099',
    fsUrl: 'http://127.0.0.1:8080',
    fetcher: async () => new Response('ok', { status: 200 }),
    spawnEmulators: () => {
      spawnCount += 1;
      return makeFakeProc();
    },
    killProcess: (p) => killed.push(p),
  });
  assert.equal(spawnCount, 0);
  assert.equal(resReuse.emuProc, null);
  assert.equal(killed.length, 0);

  let polls = 0;
  const fakeProc = makeFakeProc();
  const resFresh = await ensureEmulatorsReady({
    authUrl: 'http://127.0.0.1:9099',
    fsUrl: 'http://127.0.0.1:8080',
    timeoutMs: 2000,
    pollIntervalMs: 20,
    fetcher: async (url) => {
      polls += 1;
      if (url.includes('8080')) return new Response('fs', { status: 200 });
      if (polls >= 4) return new Response('auth', { status: 200 });
      throw Object.assign(new Error('connect ECONNREFUSED'), { cause: { code: 'ECONNREFUSED' } });
    },
    spawnEmulators: () => fakeProc,
    killProcess: (p) => killed.push(p),
  });
  assert.equal(resFresh.emuProc, fakeProc);
  assert.equal(killed.length, 0);
});

test('ensureEmulatorsReady reports exact diagnostics and cleans up spawned proc on Auth or Firestore failure', async () => {
  const procA = makeFakeProc();
  const killedA = [];
  await assert.rejects(
    () => ensureEmulatorsReady({
      authUrl: 'http://127.0.0.1:9099',
      fsUrl: 'http://127.0.0.1:8080',
      timeoutMs: 120,
      pollIntervalMs: 20,
      fetcher: async (url) => {
        if (url.includes('8080')) return new Response('ok', { status: 200 });
        throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      },
      spawnEmulators: () => {
        setTimeout(() => procA.stdout.emit('data', Buffer.from('Firestore started\n')), 5);
        return procA;
      },
      killProcess: (p) => killedA.push(p),
    }),
    (err) => {
      assert.match(err.message, /Auth Emulator/);
      assert.match(err.message, /127\.0\.0\.1:9099/);
      assert.match(err.message, /ECONNREFUSED/);
      assert.match(err.message, /Firestore started/);
      return true;
    }
  );
  assert.deepEqual(killedA, [procA]);

  const procF = makeFakeProc();
  const killedF = [];
  await assert.rejects(
    () => ensureEmulatorsReady({
      authUrl: 'http://127.0.0.1:9099',
      fsUrl: 'http://127.0.0.1:8080',
      timeoutMs: 120,
      pollIntervalMs: 20,
      fetcher: async (url) => {
        if (url.includes('9099')) return new Response('ok', { status: 200 });
        return new Response('bad gateway', { status: 502 });
      },
      spawnEmulators: () => procF,
      killProcess: (p) => killedF.push(p),
    }),
    (err) => {
      assert.match(err.message, /Firestore Emulator/);
      assert.match(err.message, /127\.0\.0\.1:8080/);
      assert.match(err.message, /HTTP 502/);
      return true;
    }
  );
  assert.deepEqual(killedF, [procF]);

  const procSpawnErr = makeFakeProc();
  const killedErr = [];
  await assert.rejects(
    () => ensureEmulatorsReady({
      authUrl: 'http://127.0.0.1:9099',
      fsUrl: 'http://127.0.0.1:8080',
      timeoutMs: 5000,
      pollIntervalMs: 20,
      fetcher: async () => {
        throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      },
      spawnEmulators: () => {
        setTimeout(() => procSpawnErr.emit('error', new Error('spawn ENOENT')), 10);
        return procSpawnErr;
      },
      killProcess: (p) => killedErr.push(p),
    }),
    (err) => {
      assert.match(err.message, /exited before becoming ready/i);
      assert.match(err.message, /spawn ENOENT/);
      return true;
    }
  );
  assert.deepEqual(killedErr, [procSpawnErr]);
});

test('assertLocalSeedSafe enforces demo-* projectId, localhost emulators, and blocks prod credential envs', () => {
  assert.doesNotThrow(() => assertLocalSeedSafe({
    projectId: 'demo-zerocoder-r2',
    authUrl: 'http://127.0.0.1:9099',
    fsUrl: 'http://127.0.0.1:8080',
    env: {},
  }));

  assert.throws(() => assertLocalSeedSafe({
    projectId: 'non-demo-project',
    authUrl: 'http://127.0.0.1:9099',
    fsUrl: 'http://127.0.0.1:8080',
    env: {},
  }), /demo-/);

  assert.throws(() => assertLocalSeedSafe({
    projectId: 'demo-zerocoder-r2',
    authUrl: 'https://identitytoolkit.googleapis.com',
    fsUrl: 'http://127.0.0.1:8080',
    env: {},
  }), /localhost/);

  assert.throws(() => assertLocalSeedSafe({
    projectId: 'demo-zerocoder-r2',
    authUrl: 'http://127.0.0.1:9099',
    fsUrl: 'http://127.0.0.1:8080',
    env: { GOOGLE_APPLICATION_CREDENTIALS: 'C:\\secret.json' },
  }), /GOOGLE_APPLICATION_CREDENTIALS/);
});

test('checkPortAvailable and assertPortAvailable fail fast when port is occupied', async () => {
  const blocker = createServer();
  await new Promise((res) => blocker.listen({ port: 0, host: '127.0.0.1' }, res));
  const { port } = blocker.address();
  try {
    const busy = await checkPortAvailable(port, { hosts: ['127.0.0.1'] });
    assert.equal(busy.available, false);
    assert.equal(busy.port, port);
    await assert.rejects(
      () => assertPortAvailable(port, 'Vite Frontend', { hosts: ['127.0.0.1'] }),
      (err) => {
        assert.match(err.message, new RegExp(`Port ${port}`));
        assert.match(err.message, /LOCAL_VITE_PORT/);
        return true;
      }
    );
  } finally {
    await new Promise((res) => blocker.close(res));
  }
  const free = await checkPortAvailable(port, { hosts: ['127.0.0.1'] });
  assert.equal(free.available, true);
});

test('reconcileSingleLecture handles clean skip, cold upload, split-brain 409 retry, and missing R2 replace', async () => {
  const sampleBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]);
  const item = {
    lectureId: 'db-lecture-01',
    byteSize: sampleBytes.byteLength,
    sha256: 'a'.repeat(64),
    operationId: 'import-db-lecture-01-aaaaaaaaaaaa',
    bytes: sampleBytes,
  };
  const meta = {
    lectureId: 'db-lecture-01',
    title: 'Lecture 01',
    description: 'desc',
    term: 'mid-term',
    chapter: 'Lecture 01',
    order: 1,
    status: 'published',
  };

  // 1. Clean skip when Firestore metadata & R2 binary both match
  let uploadCalled = 0;
  const skipOutcome = await reconcileSingleLecture({
    item,
    prev: { lectureId: 'db-lecture-01', sha256: item.sha256, byteSize: item.byteSize, status: 'published', version: 1, r2Key: 'k1' },
    meta,
    adminApi: {
      uploadPdf: async () => { uploadCalled += 1; return {}; },
    },
    blueApi: {
      downloadPdf: async () => ({ bytes: sampleBytes, sha256: item.sha256 }),
    },
  });
  assert.equal(skipOutcome.action, 'skipped');
  assert.equal(uploadCalled, 0);

  // 2. Split-brain 409 when Firestore lacks metadata (404) but stale R2 key collides -> retry with fresh operationId
  const opIds = [];
  const conflictOutcome = await reconcileSingleLecture({
    item,
    prev: undefined,
    meta,
    logger: { warn: () => {} },
    adminApi: {
      uploadPdf: async ({ operationId }) => {
        opIds.push(operationId);
        if (opIds.length === 1) {
          throw Object.assign(new Error('PDF lecture upload conflict; retry operation.'), { status: 409 });
        }
        return { version: 1, r2Key: `pdfs/v1/reconciled-${operationId}.pdf` };
      },
      getPdfMetadata: async () => {
        throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
      },
    },
    blueApi: {},
  });
  assert.equal(conflictOutcome.action, 'uploaded');
  assert.equal(conflictOutcome.reconciledConflict, true);
  assert.equal(opIds.length, 2);
  assert.notEqual(opIds[0], opIds[1]);

  // 3. Missing R2 binary (409) when Firestore doc exists -> reconciles via replacePdf
  let replaced = 0;
  const replaceOutcome = await reconcileSingleLecture({
    item,
    prev: { lectureId: 'db-lecture-01', sha256: item.sha256, byteSize: item.byteSize, status: 'published', version: 1, r2Key: 'k1' },
    meta,
    logger: { warn: () => {} },
    adminApi: {
      replacePdf: async () => { replaced += 1; return { version: 2, r2Key: 'k2' }; },
    },
    blueApi: {
      downloadPdf: async () => {
        throw Object.assign(new Error('PDF lecture requires integrity recovery.'), { status: 409 });
      },
    },
  });
  assert.equal(replaceOutcome.action, 'updated');
  assert.equal(replaceOutcome.reconciledMissingBinary, true);
  assert.equal(replaced, 1);
});

test('resolveBoundedTimeoutMs falls back safely and enforces hard 120000ms upper bound', () => {
  assert.equal(WORKER_READY_TIMEOUT_MAX_MS, 120_000);
  assert.equal(resolveBoundedTimeoutMs(undefined), 90_000);
  assert.equal(resolveBoundedTimeoutMs(''), 90_000);
  assert.equal(resolveBoundedTimeoutMs('0'), 90_000);
  assert.equal(resolveBoundedTimeoutMs('-5'), 90_000);
  assert.equal(resolveBoundedTimeoutMs('abc'), 90_000);
  assert.equal(resolveBoundedTimeoutMs('60000'), 60_000);
  assert.equal(resolveBoundedTimeoutMs('120001'), 120_000);
  assert.equal(resolveBoundedTimeoutMs('999999'), 120_000);
});

test('waitForWorkerReady fails fast on early exit with stderr/diagnostics and succeeds on HTTP 400', async () => {
  const proc = makeFakeProc();
  const cap = attachProcessCapture(proc, { forwardToConsole: false });
  proc.stderr.emit('data', Buffer.from('Error: failed to bind workerd\n'));
  proc.emit('exit', 1, null);

  const started = Date.now();
  await assert.rejects(
    () => waitForWorkerReady(cap, {
      workerUrl: 'http://127.0.0.1:8789',
      originUrl: 'http://127.0.0.1:5173',
      timeoutMs: 999_999,
      pollIntervalMs: 25,
      fetcher: async () => {
        throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      },
    }),
    (err) => {
      assert.match(err.message, /exited before becoming ready/i);
      assert.match(err.message, /exitCode=1/);
      assert.match(err.message, /failed to bind workerd/);
      return true;
    }
  );
  assert.ok(Date.now() - started < 1500, 'waitForWorkerReady must fail fast on early child exit');

  let attempts = 0;
  const okRes = await waitForWorkerReady({}, {
    workerUrl: 'http://127.0.0.1:8789',
    originUrl: 'http://127.0.0.1:5173',
    timeoutMs: 2000,
    pollIntervalMs: 15,
    fetcher: async () => {
      attempts += 1;
      if (attempts < 3) {
        throw Object.assign(new Error('connect ECONNREFUSED'), { cause: { code: 'ECONNREFUSED' } });
      }
      return new Response('bad key', { status: 400 });
    },
  });
  assert.equal(attempts, 3);
  assert.equal(typeof okRes.readyMs, 'number');
  assert.ok(okRes.readyMs >= 0);

  await assert.rejects(
    () => waitForWorkerReady({}, {
      workerUrl: 'http://127.0.0.1:8789',
      originUrl: 'http://127.0.0.1:5173',
      timeoutMs: 60,
      pollIntervalMs: 15,
      fetcher: async () => new Response('still booting', { status: 503 }),
    }),
    (err) => {
      assert.match(err.message, /Timed out waiting for Wrangler local Worker/i);
      assert.match(err.message, /Diagnostics: Wrangler \(http:\/\/127\.0\.0\.1:8789\/v1\/images\/bad\) -> unexpected HTTP 503/);
      return true;
    }
  );
});

test('buildEmulatorSpawnConfig and cleanupStrayEmulatorExports keep firebase-export-* out of repo root', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zc-emu-cfg-'));
  try {
    const persistRoot = join(dir, '.local', 'dev-state');
    const emuPersistDir = join(persistRoot, 'emulator');
    const wrPersistDir = join(persistRoot, 'wrangler');
    mkdirSync(emuPersistDir, { recursive: true });
    mkdirSync(wrPersistDir, { recursive: true });

    const devCfg = buildEmulatorSpawnConfig({
      rootDir: dir,
      verifyMode: false,
      persistRoot,
      emuPersistDir,
    });
    assert.equal(devCfg.workDir, resolve(persistRoot));
    assert.notEqual(devCfg.workDir, resolve(dir));
    assert.ok(devCfg.emuArgs.includes('--config'));
    assert.ok(devCfg.emuArgs.includes(resolve(dir, 'firebase.json')));
    assert.ok(devCfg.emuArgs.includes('--export-on-exit'));

    const verifyCfg = buildEmulatorSpawnConfig({
      rootDir: dir,
      verifyMode: true,
      persistRoot: null,
      emuPersistDir: null,
    });
    assert.equal(verifyCfg.workDir, tmpdir());
    assert.notEqual(verifyCfg.workDir, resolve(dir));
    assert.ok(!verifyCfg.emuArgs.includes('--export-on-exit'));

    const strayDir = join(persistRoot, 'firebase-export-1795801859045XqMFuA');
    mkdirSync(strayDir, { recursive: true });
    writeFileSync(join(strayDir, 'tmp.json'), '{}');
    writeFileSync(join(persistRoot, 'keep.txt'), 'ok');

    const removed = cleanupStrayEmulatorExports(persistRoot);
    assert.deepEqual(removed, [strayDir]);
    assert.equal(existsSync(strayDir), false);
    assert.equal(existsSync(emuPersistDir), true);
    assert.equal(existsSync(wrPersistDir), true);
    assert.equal(existsSync(join(persistRoot, 'keep.txt')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildLocalAuthRuntimeEnv overrides ambient .env/.env.local VITE_IMAGES_WORKER_URL while keeping assertLocalSeedSafe fail-closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zc-local-env-'));
  try {
    const ambientRemote = 'https://ambient-remote-worker.example.invalid';
    const localRemoteOverride = 'https://other-remote-override.example.invalid';
    writeFileSync(join(dir, '.env'), `VITE_IMAGES_WORKER_URL=${ambientRemote}\n`);
    writeFileSync(join(dir, '.env.local'), `VITE_IMAGES_WORKER_URL="https://staging-local.example.invalid"\n`);

    const resolvedFromDotEnv = buildLocalAuthRuntimeEnv({
      rootDir: dir,
      workerUrl: 'http://127.0.0.1:8787',
      env: { VITE_IMAGES_WORKER_URL: ambientRemote },
    });
    assert.equal(resolvedFromDotEnv.ambientWorkerUrlOverridden, true);
    assert.equal(resolvedFromDotEnv.env.VITE_IMAGES_WORKER_URL, 'http://127.0.0.1:8787');
    assert.doesNotThrow(() => assertLocalSeedSafe({ env: resolvedFromDotEnv.env }));

    const resolvedFromDotEnvLocal = buildLocalAuthRuntimeEnv({
      rootDir: dir,
      workerUrl: 'http://127.0.0.1:8787',
      env: { VITE_IMAGES_WORKER_URL: 'https://staging-local.example.invalid' },
    });
    assert.equal(resolvedFromDotEnvLocal.ambientWorkerUrlOverridden, true);
    assert.equal(resolvedFromDotEnvLocal.env.VITE_IMAGES_WORKER_URL, 'http://127.0.0.1:8787');

    // Explicit shell override not coming from .env/.env.local MUST still fail closed
    const explicitRemote = buildLocalAuthRuntimeEnv({
      rootDir: dir,
      workerUrl: 'http://127.0.0.1:8787',
      env: { VITE_IMAGES_WORKER_URL: localRemoteOverride },
    });
    assert.equal(explicitRemote.ambientWorkerUrlOverridden, false);
    assert.equal(explicitRemote.env.VITE_IMAGES_WORKER_URL, localRemoteOverride);
    assert.throws(() => assertLocalSeedSafe({ env: explicitRemote.env }), /must be loopback/);

    // assertLocalSeedSafe directly still refuses any non-loopback VITE_IMAGES_WORKER_URL / VITE_LOCAL_PREAUTH_URL
    assert.throws(
      () => assertLocalSeedSafe({ env: { VITE_IMAGES_WORKER_URL: ambientRemote } }),
      /must be loopback/
    );
    assert.throws(
      () => assertLocalSeedSafe({ env: { VITE_LOCAL_PREAUTH_URL: ambientRemote } }),
      /must be loopback/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
