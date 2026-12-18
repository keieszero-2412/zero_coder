import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ENV_ALLOWLIST,
  assertValidBuildEnv,
  isLoopbackHostname,
  isLoopbackOrRelativeUrl,
  resolveEnvironmentConfig,
} from '../../src/config/envGuard.js';
import * as envGuard from '../../src/config/envGuard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

const PROD_PROJECT_ID = ENV_ALLOWLIST.production.projectId;
const STAGING_PROJECT_ID = ENV_ALLOWLIST.staging.projectId;
const PROD_WORKER_URL = ENV_ALLOWLIST.production.workerUrl;
const STAGING_WORKER_URL = ENV_ALLOWLIST.staging.workerUrl;
const STAGING_WEB_ENV = {
  VITE_FIREBASE_API_KEY: 'test-staging-web-key',
  VITE_FIREBASE_APP_ID: '1:295463810709:web:abcdef123456',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '295463810709',
};

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

// 1. Missing or invalid VITE_APP_ENV
test('throws when VITE_APP_ENV is missing', () => {
  assert.throws(
    () => resolveEnvironmentConfig({ env: {}, hostname: 'localhost' }),
    /VITE_APP_ENV/
  );
});

test('throws when VITE_APP_ENV is invalid', () => {
  assert.throws(
    () => resolveEnvironmentConfig({ env: { VITE_APP_ENV: 'dev' }, hostname: 'localhost' }),
    /VITE_APP_ENV/
  );
});

// 2. local-emulator mode matrix
test('local-emulator succeeds with demo-* projectId, emulator=true, and loopback workerUrl', () => {
  const cfg = resolveEnvironmentConfig({
    env: {
      VITE_APP_ENV: 'local-emulator',
      VITE_USE_FIREBASE_EMULATOR: 'true',
      VITE_FIREBASE_PROJECT_ID: 'demo-zerocoder-r2',
      VITE_IMAGES_WORKER_URL: 'http://127.0.0.1:8787',
    },
    hostname: 'localhost',
  });
  assert.equal(cfg.appEnv, 'local-emulator');
  assert.equal(cfg.projectId, 'demo-zerocoder-r2');
  assert.equal(cfg.useEmulator, true);
  assert.equal(cfg.workerUrl, 'http://127.0.0.1:8787');
  assert.equal(cfg.isProduction, false);
});

test('local-emulator succeeds with relative workerUrl or empty workerUrl', () => {
  const cfg = resolveEnvironmentConfig({
    env: {
      VITE_APP_ENV: 'local-emulator',
      VITE_USE_FIREBASE_EMULATOR: 'true',
      VITE_IMAGES_WORKER_URL: '/api/images',
    },
    hostname: '127.0.0.1',
  });
  assert.equal(cfg.projectId, 'demo-zerocoder-r2');
  assert.equal(cfg.workerUrl, '/api/images');
});

test('local-emulator throws when VITE_USE_FIREBASE_EMULATOR is not true', () => {
  assert.throws(
    () => resolveEnvironmentConfig({
      env: { VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'false' },
      hostname: 'localhost',
    }),
    /VITE_USE_FIREBASE_EMULATOR/
  );
});

test('local-emulator throws when projectId is not demo-*', () => {
  for (const badId of [PROD_PROJECT_ID, STAGING_PROJECT_ID, 'my-custom-project']) {
    assert.throws(
      () => resolveEnvironmentConfig({
        env: {
          VITE_APP_ENV: 'local-emulator',
          VITE_USE_FIREBASE_EMULATOR: 'true',
          VITE_FIREBASE_PROJECT_ID: badId,
        },
        hostname: 'localhost',
      }),
      /demo-\*/
    );
  }
});

test('local-emulator throws when workerUrl is non-loopback', () => {
  for (const badUrl of [PROD_WORKER_URL, STAGING_WORKER_URL, 'https://evil.example.com']) {
    assert.throws(
      () => resolveEnvironmentConfig({
        env: {
          VITE_APP_ENV: 'local-emulator',
          VITE_USE_FIREBASE_EMULATOR: 'true',
          VITE_IMAGES_WORKER_URL: badUrl,
        },
        hostname: 'localhost',
      }),
      /non-loopback/
    );
  }
});

test('local-emulator throws when authEmulatorUrl or firestoreEmulatorHost is non-loopback', () => {
  assert.throws(
    () => resolveEnvironmentConfig({
      env: {
        VITE_APP_ENV: 'local-emulator',
        VITE_USE_FIREBASE_EMULATOR: 'true',
        VITE_AUTH_EMULATOR_URL: 'https://auth.example.com',
      },
      hostname: 'localhost',
    }),
    /loopback/
  );
  assert.throws(
    () => resolveEnvironmentConfig({
      env: {
        VITE_APP_ENV: 'local-emulator',
        VITE_USE_FIREBASE_EMULATOR: 'true',
        VITE_FIRESTORE_EMULATOR_HOST: 'firestore.googleapis.com',
      },
      hostname: 'localhost',
    }),
    /loopback/
  );
});

// 3. staging mode matrix
test('staging succeeds with allowlisted projectId and staging workerUrl (even on localhost)', () => {
  const cfg = resolveEnvironmentConfig({
    env: {
      ...STAGING_WEB_ENV,
      VITE_APP_ENV: 'staging',
      VITE_IMAGES_ENABLED: 'true',
      VITE_IMAGES_WORKER_URL: STAGING_WORKER_URL,
    },
    hostname: 'localhost',
  });
  assert.equal(cfg.appEnv, 'staging');
  assert.equal(cfg.projectId, STAGING_PROJECT_ID);
  assert.equal(cfg.workerUrl, STAGING_WORKER_URL);
  assert.equal(cfg.isProduction, false);
  assert.deepEqual(envGuard.getFirebaseWebConfig(cfg), {
    apiKey: STAGING_WEB_ENV.VITE_FIREBASE_API_KEY,
    appId: STAGING_WEB_ENV.VITE_FIREBASE_APP_ID,
    messagingSenderId: STAGING_WEB_ENV.VITE_FIREBASE_MESSAGING_SENDER_ID,
    authDomain: `${STAGING_PROJECT_ID}.firebaseapp.com`,
    projectId: STAGING_PROJECT_ID,
    storageBucket: `${STAGING_PROJECT_ID}.firebasestorage.app`,
  });
});

function assertInvalidStagingWebConfig(field, value) {
  const env = { ...STAGING_WEB_ENV, VITE_APP_ENV: 'staging' };
  if (value === undefined) delete env[field];
  else env[field] = value;
  assert.throws(() => envGuard.getFirebaseWebConfig(resolveEnvironmentConfig({ env })), error => {
    assert.match(error.message, /^\[EnvGuard\]/);
    assert.ok(error.message.includes(field));
    if (value?.trim()) assert.equal(error.message.includes(value), false);
    return true;
  });
}

const WEB_FIELDS = {
  VITE_FIREBASE_API_KEY: 'apiKey',
  VITE_FIREBASE_APP_ID: 'appId',
  VITE_FIREBASE_MESSAGING_SENDER_ID: 'messagingSenderId',
};

for (const [field, configKey] of Object.entries(WEB_FIELDS)) {
  for (const [label, value] of [['missing', undefined], ['empty', ''], ['whitespace', ' \t ']]) {
    test(`staging rejects ${label} ${field}`, () => assertInvalidStagingWebConfig(field, value));
  }
  test(`staging rejects the production value for ${field}`, () => {
    const production = resolveEnvironmentConfig({ env: { VITE_APP_ENV: 'production' } });
    assertInvalidStagingWebConfig(field, envGuard.getFirebaseWebConfig(production)[configKey]);
  });
}

test('staging rejects an App ID for another project number', () => {
  assertInvalidStagingWebConfig('VITE_FIREBASE_APP_ID', '1:123456789012:web:abcdef123456');
});

test('staging rejects a Sender ID for another project number', () => {
  assertInvalidStagingWebConfig('VITE_FIREBASE_MESSAGING_SENDER_ID', '123456789012');
});

for (const appEnv of ['local-emulator', 'production']) {
  test(`${appEnv} preserves each Firebase SDK option from the baseline`, () => {
    const cfg = resolveEnvironmentConfig({
      env: {
        ...STAGING_WEB_ENV,
        VITE_APP_ENV: appEnv,
        ...(appEnv === 'local-emulator' ? { VITE_USE_FIREBASE_EMULATOR: 'true' } : {}),
      },
      hostname: appEnv === 'production' ? 'build.zerocoder.invalid' : 'localhost',
    });
    const { apiKey, appId, ...rest } = envGuard.getFirebaseWebConfig(cfg);
    assert.equal(createHash('sha256').update(apiKey).digest('hex'),
      '8c5e8ca2258e808766fa0983ee335f81edc055cc29fb093882d2cf2b77745899');
    assert.equal(createHash('sha256').update(appId).digest('hex'),
      '4ed3da13e03a93f844724c04e6d10ec350b49b2121b500236a3639681489edc0');
    const projectId = appEnv === 'production' ? PROD_PROJECT_ID : ENV_ALLOWLIST['local-emulator'].defaultProjectId;
    assert.deepEqual(rest, {
      authDomain: `${projectId}.firebaseapp.com`,
      projectId,
      storageBucket: `${projectId}.firebasestorage.app`,
      messagingSenderId: '907038293031',
    });
  });
}

test('staging throws if emulator=true, prod projectId, or prod/other workerUrl', () => {
  assert.throws(() => resolveEnvironmentConfig({
    env: { VITE_APP_ENV: 'staging', VITE_USE_FIREBASE_EMULATOR: 'true' },
    hostname: 'localhost',
  }), /forbidden/);

  assert.throws(() => resolveEnvironmentConfig({
    env: { VITE_APP_ENV: 'staging', VITE_FIREBASE_PROJECT_ID: PROD_PROJECT_ID },
    hostname: 'localhost',
  }), /only allows projectId/);

  assert.throws(() => resolveEnvironmentConfig({
    env: { VITE_APP_ENV: 'staging', VITE_IMAGES_WORKER_URL: PROD_WORKER_URL },
    hostname: 'localhost',
  }), /only allows workerUrl/);

  assert.throws(() => resolveEnvironmentConfig({
    env: { VITE_APP_ENV: 'staging', VITE_IMAGES_ENABLED: 'true', VITE_IMAGES_WORKER_URL: '' },
    hostname: 'localhost',
  }), /requires allowlisted/);
});

// 4. production mode matrix
test('production succeeds on non-loopback host with allowlisted projectId and prod workerUrl', () => {
  const cfg = resolveEnvironmentConfig({
    env: {
      VITE_APP_ENV: 'production',
      VITE_IMAGES_ENABLED: 'true',
      VITE_IMAGES_WORKER_URL: PROD_WORKER_URL,
    },
    hostname: 'zerocoder.example.com',
  });
  assert.equal(cfg.appEnv, 'production');
  assert.equal(cfg.projectId, PROD_PROJECT_ID);
  assert.equal(cfg.workerUrl, PROD_WORKER_URL);
  assert.equal(cfg.isProduction, true);
});

test('production is blocked on localhost, 127.0.0.1, ::1, and [::1]', () => {
  for (const host of ['localhost', '127.0.0.1', '127.0.1.1', '::1', '[::1]', '0.0.0.0', 'app.localhost']) {
    assert.throws(
      () => resolveEnvironmentConfig({
        env: {
          VITE_APP_ENV: 'production',
          VITE_IMAGES_ENABLED: 'true',
          VITE_IMAGES_WORKER_URL: PROD_WORKER_URL,
        },
        hostname: host,
      }),
      /blocked on loopback/
    );
  }
});

test('production throws on emulator=true, wrong projectId, or wrong workerUrl', () => {
  assert.throws(() => resolveEnvironmentConfig({
    env: { VITE_APP_ENV: 'production', VITE_USE_FIREBASE_EMULATOR: 'true' },
    hostname: 'zerocoder.web.app',
  }), /forbidden/);

  assert.throws(() => resolveEnvironmentConfig({
    env: { VITE_APP_ENV: 'production', VITE_FIREBASE_PROJECT_ID: STAGING_PROJECT_ID },
    hostname: 'zerocoder.web.app',
  }), /only allows projectId/);

  assert.throws(() => resolveEnvironmentConfig({
    env: { VITE_APP_ENV: 'production', VITE_IMAGES_WORKER_URL: STAGING_WORKER_URL },
    hostname: 'zerocoder.web.app',
  }), /only allows workerUrl/);

  assert.throws(() => resolveEnvironmentConfig({
    env: {
      VITE_APP_ENV: 'production',
      DEV: true,
      VITE_IMAGES_ENABLED: 'true',
      VITE_IMAGES_WORKER_URL: PROD_WORKER_URL,
    },
    hostname: 'zerocoder.web.app',
  }), /DEV=true/);

  assert.throws(() => resolveEnvironmentConfig({
    env: {
      VITE_APP_ENV: 'production',
      DEV: 'true',
      VITE_IMAGES_ENABLED: 'true',
      VITE_IMAGES_WORKER_URL: PROD_WORKER_URL,
    },
    hostname: 'zerocoder.web.app',
  }), /DEV=true/);
});

test('spoofed hostnames and Worker URLs are rejected across helpers and modes', () => {
  const spoofedHosts = ['localhost.evil.com', '127.0.0.1.evil.com', 'localhost@evil.com'];
  for (const host of spoofedHosts) {
    assert.equal(isLoopbackHostname(host), false);
    const spoofedUrl = `https://${host}/v1/images`;
    assert.equal(isLoopbackOrRelativeUrl(spoofedUrl), false);

    assert.throws(() => resolveEnvironmentConfig({
      env: {
        VITE_APP_ENV: 'local-emulator',
        VITE_USE_FIREBASE_EMULATOR: 'true',
        VITE_IMAGES_WORKER_URL: spoofedUrl,
      },
      hostname: 'localhost',
    }), /non-loopback/);

    assert.throws(() => resolveEnvironmentConfig({
      env: {
        VITE_APP_ENV: 'staging',
        VITE_IMAGES_WORKER_URL: spoofedUrl,
      },
      hostname: 'localhost',
    }), /only allows workerUrl/);

    assert.throws(() => resolveEnvironmentConfig({
      env: {
        VITE_APP_ENV: 'production',
        VITE_IMAGES_WORKER_URL: spoofedUrl,
      },
      hostname: 'zerocoder.web.app',
    }), /only allows workerUrl/);
  }
});

// 5. assertValidBuildEnv
test('assertValidBuildEnv fails if emulator=true, non-production VITE_APP_ENV, or wrong URL', () => {
  assert.throws(() => assertValidBuildEnv({ VITE_APP_ENV: 'local-emulator' }), /VITE_APP_ENV/);
  assert.throws(() => assertValidBuildEnv({ VITE_APP_ENV: 'staging' }), /VITE_APP_ENV/);
  assert.throws(() => assertValidBuildEnv({}), /VITE_APP_ENV/);
  assert.throws(() => assertValidBuildEnv({
    VITE_APP_ENV: 'production',
    VITE_USE_FIREBASE_EMULATOR: 'true',
  }), /VITE_USE_FIREBASE_EMULATOR/);
  assert.throws(() => assertValidBuildEnv({
    VITE_APP_ENV: 'production',
    VITE_USE_FIREBASE_EMULATOR: 'false',
  }), /VITE_USE_FIREBASE_EMULATOR/);
  assert.throws(() => assertValidBuildEnv({
    VITE_APP_ENV: 'production',
    VITE_USE_FIREBASE_EMULATOR: '',
  }), /VITE_USE_FIREBASE_EMULATOR/);
  assert.throws(() => assertValidBuildEnv({
    VITE_APP_ENV: 'production',
    VITE_IMAGES_WORKER_URL: STAGING_WORKER_URL,
  }), /only allows workerUrl/);

  const ok = assertValidBuildEnv({
    VITE_APP_ENV: 'production',
    VITE_IMAGES_ENABLED: 'true',
    VITE_IMAGES_WORKER_URL: PROD_WORKER_URL,
  });
  assert.equal(ok.projectId, PROD_PROJECT_ID);
});

// 5b. Staging builds are allowed only for a Vercel Preview deploy, with full staging config
const STAGING_BUILD_ENV = {
  VITE_APP_ENV: 'staging',
  VITE_IMAGES_ENABLED: 'true',
  VITE_IMAGES_WORKER_URL: STAGING_WORKER_URL,
  ...STAGING_WEB_ENV,
};

test('assertValidBuildEnv allows a fully configured staging build only on a Vercel Preview deploy', () => {
  const ok = assertValidBuildEnv(STAGING_BUILD_ENV, { deployEnv: 'preview' });
  assert.equal(ok.appEnv, 'staging');
  assert.equal(ok.projectId, STAGING_PROJECT_ID);
  assert.equal(ok.workerUrl, STAGING_WORKER_URL);

  // No deploy target (local `vite build`) or a production deploy never builds staging.
  assert.throws(() => assertValidBuildEnv(STAGING_BUILD_ENV), /VITE_APP_ENV/);
  assert.throws(() => assertValidBuildEnv(STAGING_BUILD_ENV, { deployEnv: '' }), /VITE_APP_ENV/);
  assert.throws(() => assertValidBuildEnv(STAGING_BUILD_ENV, { deployEnv: 'production' }), /VITE_APP_ENV/);
  assert.throws(() => assertValidBuildEnv(STAGING_BUILD_ENV, { deployEnv: 'development' }), /VITE_APP_ENV/);
});

test('assertValidBuildEnv rejects an incomplete or mismatched staging Preview build', () => {
  const preview = { deployEnv: 'preview' };
  for (const field of Object.keys(STAGING_WEB_ENV)) {
    assert.throws(
      () => assertValidBuildEnv({ ...STAGING_BUILD_ENV, [field]: '' }, preview),
      new RegExp(field)
    );
  }
  assert.throws(
    () => assertValidBuildEnv({ ...STAGING_BUILD_ENV, VITE_FIREBASE_APP_ID: '1:907038293031:web:76386f1ce69b2b936a6202' }, preview),
    /VITE_FIREBASE_APP_ID/
  );
  assert.throws(
    () => assertValidBuildEnv({ ...STAGING_BUILD_ENV, VITE_IMAGES_WORKER_URL: PROD_WORKER_URL }, preview),
    /only allows workerUrl/
  );
  const { VITE_IMAGES_WORKER_URL: _omit, ...noWorker } = STAGING_BUILD_ENV;
  assert.throws(() => assertValidBuildEnv({ ...noWorker, VITE_IMAGES_ENABLED: 'false' }, preview), /VITE_IMAGES_WORKER_URL/);
  assert.throws(
    () => assertValidBuildEnv({ ...STAGING_BUILD_ENV, VITE_FIREBASE_PROJECT_ID: PROD_PROJECT_ID }, preview),
    /only allows projectId/
  );
  assert.throws(
    () => assertValidBuildEnv({ ...STAGING_BUILD_ENV, VITE_USE_FIREBASE_EMULATOR: 'false' }, preview),
    /VITE_USE_FIREBASE_EMULATOR/
  );
});

test('assertValidBuildEnv never builds production for a Preview deploy', () => {
  assert.throws(
    () => assertValidBuildEnv({ VITE_APP_ENV: 'production', VITE_IMAGES_ENABLED: 'true', VITE_IMAGES_WORKER_URL: PROD_WORKER_URL }, { deployEnv: 'preview' }),
    /Preview/
  );
  const prod = assertValidBuildEnv(
    { VITE_APP_ENV: 'production', VITE_IMAGES_ENABLED: 'true', VITE_IMAGES_WORKER_URL: PROD_WORKER_URL },
    { deployEnv: 'production' }
  );
  assert.equal(prod.projectId, PROD_PROJECT_ID);
});

// 6. Anti-bypass edge cases (trailing dots, case, malformed IDs, schemes, ports, userinfo, IPv6)
test('anti-bypass: trailing dots, case sensitivity, IPv6 loopback, and invalid IPv4 octets', () => {
  for (const host of ['localhost.', 'LOCALHOST.', 'app.localhost.', '127.0.0.1.', '::1', '[::1]', '0:0:0:0:0:0:0:1', '::ffff:127.0.0.1']) {
    assert.equal(isLoopbackHostname(host), true, `Expected loopback for ${host}`);
    assert.throws(
      () => resolveEnvironmentConfig({
        env: { VITE_APP_ENV: 'production', VITE_IMAGES_WORKER_URL: PROD_WORKER_URL },
        hostname: host,
      }),
      /blocked on loopback/
    );
  }
  assert.equal(isLoopbackHostname('127.999.0.1'), false);

  assert.throws(() => resolveEnvironmentConfig({
    env: { VITE_APP_ENV: 'PRODUCTION' },
    hostname: 'zerocoder.web.app',
  }), /VITE_APP_ENV/);

  for (const badDemoId of ['DEMO-app', 'demo', 'demo-', 'xdemo-r2', 'demo_r2']) {
    assert.throws(() => resolveEnvironmentConfig({
      env: {
        VITE_APP_ENV: 'local-emulator',
        VITE_USE_FIREBASE_EMULATOR: 'true',
        VITE_FIREBASE_PROJECT_ID: badDemoId,
      },
      hostname: 'localhost',
    }), /demo-/);
  }
});

test('anti-bypass: userinfo, weird schemes/ports, malformed URLs, and invalid emulator ports rejected', () => {
  const badUrls = [
    'http://localhost@evil.com',
    'http://user@127.0.0.1:8787',
    'http://user:pass@localhost:8787',
    'ftp://127.0.0.1:8787',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'ws://127.0.0.1:8787',
    'http://127.0.0.1:0',
    'http://127.0.0.1:99999',
    'not-a-valid-url',
  ];
  for (const badUrl of badUrls) {
    assert.equal(isLoopbackOrRelativeUrl(badUrl), false, `Expected false for ${badUrl}`);
    assert.throws(() => resolveEnvironmentConfig({
      env: {
        VITE_APP_ENV: 'local-emulator',
        VITE_USE_FIREBASE_EMULATOR: 'true',
        VITE_IMAGES_WORKER_URL: badUrl,
      },
      hostname: 'localhost',
    }), /non-loopback/);
  }

  for (const badPort of ['0', '70000', 'abc']) {
    assert.throws(() => resolveEnvironmentConfig({
      env: {
        VITE_APP_ENV: 'local-emulator',
        VITE_USE_FIREBASE_EMULATOR: 'true',
        VITE_FIRESTORE_EMULATOR_PORT: badPort,
      },
      hostname: 'localhost',
    }), /firestoreEmulatorPort/);
  }
});

// 7. Helper sanity
test('loopback helpers handle edge cases', () => {
  assert.equal(isLoopbackHostname('localhost'), true);
  assert.equal(isLoopbackHostname('127.0.0.1'), true);
  assert.equal(isLoopbackHostname('zerocoder.web.app'), false);
  assert.equal(isLoopbackOrRelativeUrl('http://127.0.0.1:8787'), true);
  assert.equal(isLoopbackOrRelativeUrl('/v1/images'), true);
  assert.equal(isLoopbackOrRelativeUrl('//evil.com'), false);
  assert.equal(isLoopbackOrRelativeUrl(PROD_WORKER_URL), false);
});

// 8. Initialization order: guard throws BEFORE firebase initializeApp
test('initialization order: guard throws before firebase initializeApp runs', () => {
  const childEnv = { ...process.env };
  delete childEnv.VITE_APP_ENV;
  delete childEnv.VITE_USE_FIREBASE_EMULATOR;
  const script = `
    import { getApps } from 'firebase/app';
    let caught = null;
    try {
      await import('./src/config/firebase.js');
    } catch (err) {
      caught = err;
    }
    if (!caught || !/\\[EnvGuard\\]/.test(caught.message)) {
      console.error('Expected EnvGuard throw, got:', caught);
      process.exit(2);
    }
    if (getApps().length !== 0) {
      console.error('Expected 0 initialized Firebase apps, got:', getApps().length);
      process.exit(3);
    }
    console.log('INIT_ORDER_OK');
  `;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: ROOT_DIR,
    env: childEnv,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, `Init-order child failed (${res.status}): ${res.stderr || res.stdout}`);
  assert.match(res.stdout, /INIT_ORDER_OK/);
});

// 8b. Local-only benchmark build mode (Q-3 / Đ2-5)
test('assertValidBuildEnv benchmarkMode allows strictly local-emulator loopback config into non-dist outDir', () => {
  assert.throws(
    () =>
      assertValidBuildEnv(
        { VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true' },
        { deployEnv: 'production', benchmarkMode: true, outDir: 'dist-benchmark' }
      ),
    /benchmark.*deploy|deploy.*benchmark/i
  );
  assert.throws(
    () =>
      assertValidBuildEnv(
        { VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true' },
        { deployEnv: 'preview', benchmarkMode: true, outDir: 'dist-benchmark' }
      ),
    /benchmark.*deploy|deploy.*benchmark/i
  );
  for (const badOut of ['', 'dist', './dist', 'dist/']) {
    assert.throws(
      () =>
        assertValidBuildEnv(
          { VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true' },
          { benchmarkMode: true, outDir: badOut }
        ),
      /outDir|dist/i
    );
  }
  for (const badEnv of [
    { VITE_APP_ENV: 'production', VITE_USE_FIREBASE_EMULATOR: 'true' },
    { VITE_APP_ENV: 'staging', VITE_USE_FIREBASE_EMULATOR: 'true' },
    { VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'false' },
    { VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true', VITE_FIREBASE_PROJECT_ID: PROD_PROJECT_ID },
    { VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true', VITE_FIREBASE_PROJECT_ID: STAGING_PROJECT_ID },
    { VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true', VITE_IMAGES_WORKER_URL: PROD_WORKER_URL },
    { VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true', VITE_IMAGES_WORKER_URL: STAGING_WORKER_URL },
  ]) {
    assert.throws(
      () => assertValidBuildEnv(badEnv, { benchmarkMode: true, outDir: 'dist-benchmark' }),
      /\[EnvGuard\]/
    );
  }

  const ok = assertValidBuildEnv(
    {
      VITE_APP_ENV: 'local-emulator',
      VITE_USE_FIREBASE_EMULATOR: 'true',
      VITE_FIREBASE_PROJECT_ID: 'demo-zerocoder-r2',
      VITE_IMAGES_WORKER_URL: 'http://127.0.0.1:18787',
    },
    { deployEnv: '', benchmarkMode: true, outDir: 'dist-benchmark' }
  );
  assert.equal(ok.appEnv, 'local-emulator');
  assert.equal(ok.useEmulator, true);
  assert.equal(ok.workerUrl, 'http://127.0.0.1:18787');
});

test('vite build rejects local-benchmark without opt-in/non-dist or with VERCEL_ENV, and marks benchmark artifacts', () => {
  const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const tmpBenchOut = fs.mkdtempSync(path.join(os.tmpdir(), 'zc-bench-guard-'));
  try {
    const cleanEnv = { ...process.env };
    delete cleanEnv.VERCEL_ENV;
    delete cleanEnv.ZC_LOCAL_BENCHMARK_BUILD;

    // Without ZC_LOCAL_BENCHMARK_BUILD=true, --mode local-benchmark must abort
    const missingFlag = spawnSync(
      process.execPath,
      [viteBin, 'build', '--mode', 'local-benchmark', '--outDir', tmpBenchOut],
      {
        cwd: ROOT_DIR,
        env: { ...cleanEnv, VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true' },
        encoding: 'utf8',
      }
    );
    assert.notEqual(missingFlag.status, 0, 'Benchmark build without ZC_LOCAL_BENCHMARK_BUILD=true must fail');

    // Staging or production VERCEL_ENV must abort benchmark build even with opt-in flag
    const withVercel = spawnSync(
      process.execPath,
      [viteBin, 'build', '--mode', 'local-benchmark', '--outDir', tmpBenchOut],
      {
        cwd: ROOT_DIR,
        env: {
          ...cleanEnv,
          ZC_LOCAL_BENCHMARK_BUILD: 'true',
          VERCEL_ENV: 'production',
          VITE_APP_ENV: 'local-emulator',
          VITE_USE_FIREBASE_EMULATOR: 'true',
        },
        encoding: 'utf8',
      }
    );
    assert.notEqual(withVercel.status, 0, 'Benchmark build with VERCEL_ENV=production must fail');

    // Valid local-only benchmark build emits non-deployable marker + meta tag
    const validRes = spawnSync(
      process.execPath,
      [viteBin, 'build', '--mode', 'local-benchmark', '--outDir', tmpBenchOut],
      {
        cwd: ROOT_DIR,
        env: {
          ...cleanEnv,
          ZC_LOCAL_BENCHMARK_BUILD: 'true',
          VITE_APP_ENV: 'local-emulator',
          VITE_USE_FIREBASE_EMULATOR: 'true',
          VITE_FIREBASE_PROJECT_ID: 'demo-zerocoder-r2',
          VITE_IMAGES_WORKER_URL: 'http://127.0.0.1:18787',
        },
        encoding: 'utf8',
      }
    );
    assert.equal(validRes.status, 0, `Valid benchmark build failed: ${validRes.stderr || validRes.stdout}`);
    const markerPath = path.join(tmpBenchOut, '.benchmark-only.json');
    assert.equal(fs.existsSync(markerPath), true, 'Benchmark build must emit .benchmark-only.json marker');
    const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
    assert.equal(marker.benchmarkOnly, true);
    assert.equal(marker.doNotDeploy, true);
    const indexHtml = fs.readFileSync(path.join(tmpBenchOut, 'index.html'), 'utf8');
    assert.ok(
      indexHtml.includes('<meta name="zerocoder-build-mode" content="local-benchmark-do-not-deploy"'),
      'Benchmark build index.html must embed do-not-deploy meta marker'
    );
  } finally {
    fs.rmSync(tmpBenchOut, { recursive: true, force: true });
  }
});

// 9. Repo-wide static check: Production projectId & Worker URL single source of truth
const IGNORED_DIRS = new Set(['node_modules', 'dist', '.git', '.wrangler', '.agents', 'docs', '.firebase', 'admin_backups']);
const ALLOWED_NON_SRC_PROD_REFS = new Set([
  // Worker config & server-side allowlist
  'workers/images/wrangler.jsonc',
  'workers/images/wrangler.jsonc.example',
  'workers/images/.env.example',
  'workers/images/src/metadata.js',
  // Test fixtures explicitly exercising Worker/Staging isolation & 409 projectId mismatch
  'tests/images/metadata.test.mjs',
  'tests/images/worker.test.mjs',
  'tests/integration/phase5-staging-smoke.test.mjs',
  'tests/firebase/localhost-auth-e2e.mjs',
  // Pre-existing legacy/scratch scripts deferred to G5 Cleanup
  'scratch/upload_quizzes_to_firestore.mjs',
  'test-auth.js',
  'test-auth.mjs',
  'test-fs.mjs',
  'test-fs-write.mjs',
]);

function walkRepoFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      results.push(...walkRepoFiles(path.join(dir, entry.name)));
      continue;
    }
    if (entry.name === 'package-lock.json' || entry.name.endsWith('.md') || entry.name.startsWith('.env')) {
      continue;
    }
    if (/\.(js|jsx|ts|tsx|mjs|cjs|json|jsonc)$/i.test(entry.name)) {
      results.push(path.join(dir, entry.name));
    }
  }
  return results;
}

test('static check: production projectId and worker URL appear in ONLY src/config/envGuard.js (and documented exceptions outside src/)', () => {
  const files = walkRepoFiles(ROOT_DIR);
  const srcProjectHits = [];
  const srcWorkerHits = [];
  const unexpectedExternalProjectHits = [];
  const unexpectedExternalWorkerHits = [];

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT_DIR, file).replace(/\\/g, '/');
    const inSrc = rel.startsWith('src/');
    if (content.includes(PROD_PROJECT_ID)) {
      if (inSrc) srcProjectHits.push(rel);
      else if (!ALLOWED_NON_SRC_PROD_REFS.has(rel)) unexpectedExternalProjectHits.push(rel);
    }
    if (content.includes(PROD_WORKER_URL)) {
      if (inSrc) srcWorkerHits.push(rel);
      else if (!ALLOWED_NON_SRC_PROD_REFS.has(rel)) unexpectedExternalWorkerHits.push(rel);
    }
  }

  assert.deepEqual(srcProjectHits, ['src/config/envGuard.js']);
  assert.deepEqual(srcWorkerHits, ['src/config/envGuard.js']);
  assert.deepEqual(unexpectedExternalProjectHits, []);
  assert.deepEqual(unexpectedExternalWorkerHits, []);
});

console.log(`\nAll ${passed} env-guard tests passed.`);
