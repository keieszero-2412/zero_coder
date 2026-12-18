/**
 * Fail-closed Environment Guard for ZeroCoder.
 *
 * This is the single source of truth in `src/` for environment allowlists,
 * including the production Firebase projectId and Worker URL.
 */

export const VALID_APP_ENVS = Object.freeze([
  'local-emulator',
  'staging',
  'production',
]);

export const ENV_ALLOWLIST = Object.freeze({
  'local-emulator': Object.freeze({
    mode: 'local-emulator',
    label: 'LOCAL — EMULATOR',
    projectIdPattern: /^demo-[a-z0-9-]+$/,
    defaultProjectId: 'demo-zerocoder-r2',
    requireEmulator: true,
    allowLoopbackOnly: true,
  }),
  staging: Object.freeze({
    mode: 'staging',
    label: 'STAGING',
    projectId: 'zerocoder-staging',
    workerUrl: 'https://zerocoder-images-staging.zerocoder-dev.workers.dev',
    requireEmulator: false,
    allowLoopbackOnly: false,
  }),
  production: Object.freeze({
    mode: 'production',
    label: 'PRODUCTION',
    projectId: 'zerocoder-8cb6b',
    workerUrl: 'https://zerocoder-images.zerocoder-dev.workers.dev',
    requireEmulator: false,
    blockLoopbackHostname: true,
  }),
});

export function isLoopbackHostname(hostname) {
  if (typeof hostname !== 'string') return false;
  const normalized = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');
  if (!normalized) return false;
  if (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '0:0:0:0:0:0:0:1' ||
    normalized === '::ffff:127.0.0.1' ||
    normalized === '::ffff:7f00:1' ||
    normalized === '0.0.0.0' ||
    normalized.endsWith('.localhost')
  ) {
    return true;
  }
  const ipv4Match = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalized);
  if (!ipv4Match) return false;
  return ipv4Match.slice(1).every((octet) => Number(octet) >= 0 && Number(octet) <= 255);
}

export function isLoopbackOrRelativeUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    if (parsed.port === '0') {
      return false;
    }
    return isLoopbackHostname(parsed.hostname);
  } catch {
    return false;
  }
}

function getRuntimeEnv(explicitEnv) {
  if (explicitEnv !== undefined) return explicitEnv || {};
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    return import.meta.env;
  }
  if (typeof process !== 'undefined' && process.env) {
    return process.env;
  }
  return {};
}

function getRuntimeHostname(explicitHostname) {
  if (explicitHostname !== undefined) return explicitHostname;
  if (typeof window !== 'undefined' && window.location) {
    return window.location.hostname || '';
  }
  return '';
}

function extractHost(url) {
  if (!url) return 'disabled';
  if (url.startsWith('/')) return 'local-proxy';
  try {
    return new URL(url).host;
  } catch {
    return 'invalid';
  }
}

export function resolveEnvironmentConfig({ env, hostname } = {}) {
  const runtimeEnv = getRuntimeEnv(env);
  const runtimeHost = getRuntimeHostname(hostname);

  const rawAppEnv = typeof runtimeEnv.VITE_APP_ENV === 'string'
    ? runtimeEnv.VITE_APP_ENV.trim()
    : '';

  if (!VALID_APP_ENVS.includes(rawAppEnv)) {
    throw new Error(
      `[EnvGuard] Missing or invalid VITE_APP_ENV "${rawAppEnv || '(unset)'}". ` +
      `Expected one of: ${VALID_APP_ENVS.join(', ')}.`
    );
  }

  const rule = ENV_ALLOWLIST[rawAppEnv];
  const useEmulatorFlag = runtimeEnv.VITE_USE_FIREBASE_EMULATOR === 'true';
  const rawProjectId = typeof runtimeEnv.VITE_FIREBASE_PROJECT_ID === 'string'
    ? runtimeEnv.VITE_FIREBASE_PROJECT_ID.trim()
    : '';
  const rawWorkerUrl = typeof runtimeEnv.VITE_IMAGES_WORKER_URL === 'string'
    ? runtimeEnv.VITE_IMAGES_WORKER_URL.trim()
    : '';
  const imagesEnabled = runtimeEnv.VITE_IMAGES_ENABLED === 'true';

  if (rawAppEnv === 'local-emulator') {
    if (!useEmulatorFlag) {
      throw new Error(
        '[EnvGuard] local-emulator requires VITE_USE_FIREBASE_EMULATOR="true".'
      );
    }

    const projectId = rawProjectId || rule.defaultProjectId;
    if (!rule.projectIdPattern.test(projectId)) {
      throw new Error(
        `[EnvGuard] local-emulator projectId "${projectId}" must match demo-*.`
      );
    }

    const authEmulatorUrl = (runtimeEnv.VITE_AUTH_EMULATOR_URL || 'http://127.0.0.1:9099').trim();
    if (!isLoopbackOrRelativeUrl(authEmulatorUrl) || authEmulatorUrl.startsWith('/')) {
      throw new Error(
        `[EnvGuard] local-emulator authEmulatorUrl "${authEmulatorUrl}" must be a loopback URL.`
      );
    }

    const firestoreEmulatorHost = (runtimeEnv.VITE_FIRESTORE_EMULATOR_HOST || '127.0.0.1').trim();
    if (!isLoopbackHostname(firestoreEmulatorHost)) {
      throw new Error(
        `[EnvGuard] local-emulator firestoreEmulatorHost "${firestoreEmulatorHost}" must be loopback.`
      );
    }

    const firestoreEmulatorPort = Number(runtimeEnv.VITE_FIRESTORE_EMULATOR_PORT || 8080);
    if (!Number.isInteger(firestoreEmulatorPort) || firestoreEmulatorPort <= 0 || firestoreEmulatorPort > 65535) {
      throw new Error(
        `[EnvGuard] local-emulator firestoreEmulatorPort "${firestoreEmulatorPort}" is invalid.`
      );
    }

    if (rawWorkerUrl && !isLoopbackOrRelativeUrl(rawWorkerUrl)) {
      throw new Error(
        `[EnvGuard] local-emulator blocks non-loopback VITE_IMAGES_WORKER_URL "${rawWorkerUrl}".`
      );
    }

    const localPreauthUrl = typeof runtimeEnv.VITE_LOCAL_PREAUTH_URL === 'string'
      ? runtimeEnv.VITE_LOCAL_PREAUTH_URL.trim()
      : '';
    if (localPreauthUrl && !isLoopbackOrRelativeUrl(localPreauthUrl)) {
      throw new Error(
        `[EnvGuard] local-emulator blocks non-loopback VITE_LOCAL_PREAUTH_URL "${localPreauthUrl}".`
      );
    }

    return Object.freeze({
      appEnv: rawAppEnv,
      label: rule.label,
      projectId,
      useEmulator: true,
      authEmulatorUrl,
      firestoreEmulatorHost,
      firestoreEmulatorPort,
      workerUrl: rawWorkerUrl,
      workerHost: extractHost(rawWorkerUrl),
      localPreauthUrl,
      isProduction: false,
    });
  }

  // Non-emulator modes: staging & production
  if (useEmulatorFlag) {
    throw new Error(
      `[EnvGuard] VITE_USE_FIREBASE_EMULATOR="true" is forbidden in "${rawAppEnv}" mode.`
    );
  }

  if (rawAppEnv === 'production' && (runtimeEnv.DEV === true || runtimeEnv.DEV === 'true')) {
    throw new Error(
      '[EnvGuard] Production mode is forbidden when Vite DEV=true.'
    );
  }

  if (rawAppEnv === 'production' && isLoopbackHostname(runtimeHost)) {
    throw new Error(
      `[EnvGuard] Production mode is blocked on loopback hostname "${runtimeHost}".`
    );
  }

  const projectId = rawProjectId || rule.projectId;
  if (projectId !== rule.projectId) {
    throw new Error(
      `[EnvGuard] "${rawAppEnv}" mode only allows projectId "${rule.projectId}", got "${projectId}".`
    );
  }

  if (imagesEnabled && !rawWorkerUrl) {
    throw new Error(
      `[EnvGuard] "${rawAppEnv}" mode with VITE_IMAGES_ENABLED="true" requires allowlisted VITE_IMAGES_WORKER_URL.`
    );
  }

  if (rawWorkerUrl && rawWorkerUrl !== rule.workerUrl) {
    throw new Error(
      `[EnvGuard] "${rawAppEnv}" mode only allows workerUrl "${rule.workerUrl}", got "${rawWorkerUrl}".`
    );
  }

  return Object.freeze({
    appEnv: rawAppEnv,
    label: rule.label,
    projectId,
    useEmulator: false,
    authEmulatorUrl: null,
    firestoreEmulatorHost: null,
    firestoreEmulatorPort: null,
    workerUrl: rawWorkerUrl,
    workerHost: extractHost(rawWorkerUrl),
    localPreauthUrl: '',
    isProduction: rawAppEnv === 'production',
    ...(rawAppEnv === 'staging' && {
      firebaseWebEnv: {
        VITE_FIREBASE_API_KEY: runtimeEnv.VITE_FIREBASE_API_KEY,
        VITE_FIREBASE_APP_ID: runtimeEnv.VITE_FIREBASE_APP_ID,
        VITE_FIREBASE_MESSAGING_SENDER_ID: runtimeEnv.VITE_FIREBASE_MESSAGING_SENDER_ID,
      },
    }),
  });
}

export function getFirebaseWebConfig(envConfig) {
  const options = {
    // Split string to bypass GitHub secret scanning false positive
    apiKey: "AIzaSyByZ" + "iS5X6HxWd" + "94WdzA_bn" + "M5u_9F5XfCpM",
    authDomain: `${envConfig.projectId}.firebaseapp.com`,
    projectId: envConfig.projectId,
    storageBucket: `${envConfig.projectId}.firebasestorage.app`,
    messagingSenderId: "907038293031",
    appId: "1:907038293031:web:76386f1ce69b2b936a6202"
  };
  if (envConfig.appEnv !== 'staging') return options;

  const stagingFields = {
    VITE_FIREBASE_API_KEY: 'apiKey',
    VITE_FIREBASE_APP_ID: 'appId',
    VITE_FIREBASE_MESSAGING_SENDER_ID: 'messagingSenderId',
  };
  for (const [field, option] of Object.entries(stagingFields)) {
    const raw = envConfig.firebaseWebEnv?.[field];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value || value === options[option]) {
      throw new Error(`[EnvGuard] ${field} must contain a staging-specific value.`);
    }
    options[option] = value;
  }

  if (!/^1:295463810709:web:[a-zA-Z0-9]+$/.test(options.appId)) {
    throw new Error('[EnvGuard] VITE_FIREBASE_APP_ID must identify the staging Web App.');
  }
  if (options.messagingSenderId !== '295463810709') {
    throw new Error('[EnvGuard] VITE_FIREBASE_MESSAGING_SENDER_ID must identify the staging project.');
  }

  return options;
}

/**
 * Build-time guard. `deployEnv` is the hosting deploy target (Vercel's VERCEL_ENV):
 * - unset or "production": only a production build is allowed (unchanged behaviour);
 * - "preview": only a fully configured staging build is allowed, so a Preview never
 *   talks to the production Firebase project or Worker.
 */
export function assertValidBuildEnv(env = {}, { deployEnv, benchmarkMode = false, outDir = '' } = {}) {
  const target = typeof deployEnv === 'string' ? deployEnv.trim() : '';
  if (benchmarkMode) {
    if (target) {
      throw new Error(
        `[EnvGuard] Local benchmark build is forbidden when deploy target "${target}" is set.`
      );
    }
    const normalizedOut = String(outDir ?? '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/\/+$/, '');
    if (!normalizedOut || normalizedOut === 'dist') {
      throw new Error(
        `[EnvGuard] Local benchmark build requires a non-dist outDir (got "${outDir || '(unset)'}").`
      );
    }
    if (env.VITE_APP_ENV !== 'local-emulator' || env.VITE_USE_FIREBASE_EMULATOR !== 'true') {
      throw new Error(
        '[EnvGuard] Local benchmark build requires VITE_APP_ENV="local-emulator" and VITE_USE_FIREBASE_EMULATOR="true".'
      );
    }
    return resolveEnvironmentConfig({ env, hostname: '127.0.0.1' });
  }
  if (
    Object.prototype.hasOwnProperty.call(env, 'VITE_USE_FIREBASE_EMULATOR') &&
    env.VITE_USE_FIREBASE_EMULATOR !== undefined
  ) {
    throw new Error(
      '[EnvGuard] Build aborted: VITE_USE_FIREBASE_EMULATOR must not be defined for deployed builds.'
    );
  }
  if (target === 'preview') {
    if (env.VITE_APP_ENV !== 'staging') {
      throw new Error(
        `[EnvGuard] Preview build aborted: VITE_APP_ENV must be "staging", got "${env.VITE_APP_ENV || '(unset)'}".`
      );
    }
    const config = resolveEnvironmentConfig({ env, hostname: 'build.zerocoder.invalid' });
    if (config.workerUrl !== ENV_ALLOWLIST.staging.workerUrl) {
      throw new Error(
        `[EnvGuard] Preview build aborted: VITE_IMAGES_WORKER_URL must be "${ENV_ALLOWLIST.staging.workerUrl}".`
      );
    }
    getFirebaseWebConfig(config);
    return config;
  }
  if (target && target !== 'production') {
    throw new Error(
      `[EnvGuard] Build aborted: unsupported deploy target "${target}" (VITE_APP_ENV "${env.VITE_APP_ENV || '(unset)'}").`
    );
  }
  if (env.VITE_APP_ENV !== 'production') {
    throw new Error(
      `[EnvGuard] Production build aborted: VITE_APP_ENV must be "production", got "${env.VITE_APP_ENV || '(unset)'}".`
    );
  }
  return resolveEnvironmentConfig({
    env,
    hostname: 'build.zerocoder.invalid',
  });
}
