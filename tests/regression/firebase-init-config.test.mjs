import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveEnvironmentConfig } from '../../src/config/envGuard.js';
import * as envGuard from '../../src/config/envGuard.js';

const stagingWebEnv = {
  VITE_FIREBASE_API_KEY: 'test-staging-web-key',
  VITE_FIREBASE_APP_ID: '1:295463810709:web:abcdef123456',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '295463810709',
};

if (typeof mock.module !== 'function') {
  test('Firebase SDK initialization with Node module mocks', () => {
    const run = spawnSync(process.execPath, [
      '--test', '--experimental-test-module-mocks', fileURLToPath(import.meta.url),
    ], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr || run.stdout || run.error?.message);
  });
} else {
  for (const [scenario, appEnv, webEnv] of [
    ['staging', 'staging', stagingWebEnv],
    ['staging missing API key', 'staging', {}],
    ['local-emulator', 'local-emulator', stagingWebEnv],
    ['production', 'production', stagingWebEnv],
  ]) {
    test(`Firebase SDK initialization: ${scenario}`, async t => {
      const initializeApp = t.mock.fn(() => ({}));
      const connectAuthEmulator = t.mock.fn();
      const connectFirestoreEmulator = t.mock.fn();
      t.mock.module('firebase/app', { exports: { initializeApp } });
      t.mock.module('firebase/auth', { exports: { getAuth: () => ({}), connectAuthEmulator } });
      t.mock.module('firebase/firestore', { exports: { getFirestore: () => ({}), connectFirestoreEmulator } });

      // Node has no Vite import.meta.env. Use the same process.env fallback as EnvGuard.
      const env = {
        ...webEnv,
        VITE_APP_ENV: appEnv,
        VITE_USE_FIREBASE_EMULATOR: String(appEnv === 'local-emulator'),
      };
      for (const key of new Set([
        ...Object.keys(process.env).filter(key => key.startsWith('VITE_')),
        ...Object.keys(env),
      ])) {
        const original = process.env[key];
        t.after(() => {
          if (original === undefined) delete process.env[key];
          else process.env[key] = original;
        });
        if (env[key] === undefined) delete process.env[key];
        else process.env[key] = env[key];
      }

      const moduleUrl = new URL('../../src/config/firebase.js', import.meta.url);
      moduleUrl.searchParams.set('scenario', scenario);
      if (scenario === 'staging missing API key') {
        await assert.rejects(import(moduleUrl.href), /^Error: \[EnvGuard\].*VITE_FIREBASE_API_KEY/);
        assert.equal(initializeApp.mock.callCount(), 0);
        return;
      }

      await import(moduleUrl.href);
      assert.equal(initializeApp.mock.callCount(), 1);
      const [actual] = initializeApp.mock.calls[0].arguments;
      if (appEnv === 'staging') {
        assert.ok(actual.apiKey === stagingWebEnv.VITE_FIREBASE_API_KEY, 'SDK must receive the staging API key');
      }
      const expected = envGuard.getFirebaseWebConfig(resolveEnvironmentConfig({ env }));
      assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());
      for (const key of Object.keys(expected)) {
        assert.ok(actual[key] === expected[key], `SDK must receive the correct ${key}`);
      }
      assert.equal(connectAuthEmulator.mock.callCount(), Number(appEnv === 'local-emulator'));
      assert.equal(connectFirestoreEmulator.mock.callCount(), Number(appEnv === 'local-emulator'));
    });
  }
}
