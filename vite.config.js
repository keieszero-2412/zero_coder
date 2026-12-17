import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { assertValidBuildEnv } from './src/config/envGuard.js';

function emulatorAuthWorkerPlugin() {
  let workerPromise = null;
  return {
    name: 'zerocoder-emulator-auth-worker',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (process.env.VITE_USE_FIREBASE_EMULATOR !== 'true' || !req.url?.startsWith('/v1/auth/email-status')) {
          return next();
        }
        try {
          if (!workerPromise) {
            workerPromise = import('./workers/images/src/index.js').then((m) => m.createImageWorker());
          }
          const worker = await workerPromise;
          const chunks = [];
          for await (const chunk of req) {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          }
          const bodyBuffer = Buffer.concat(chunks);
          const origin = req.headers.origin || `http://${req.headers.host || '127.0.0.1:4174'}`;
          const webReq = new Request(`http://${req.headers.host || '127.0.0.1:4174'}${req.url}`, {
            method: req.method,
            headers: {
              ...req.headers,
              origin,
              'cf-connecting-ip': req.headers['cf-connecting-ip'] || req.socket?.remoteAddress || '127.0.0.1',
            },
            body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method || '') ? undefined : bodyBuffer,
          });
          const webRes = await worker.fetch(webReq, {
            IMAGES_ENABLED: 'true',
            FIREBASE_PROJECT_ID: 'demo-zerocoder-r2',
            FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080',
            FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099',
            ALLOWED_ORIGINS: origin,
            PRIVATE_R2: {},
            ...(process.env.AUTH_STATUS_RATE_LIMIT ? { AUTH_STATUS_RATE_LIMIT: process.env.AUTH_STATUS_RATE_LIMIT } : {}),
            ...(process.env.TURNSTILE_SECRET_KEY ? { TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY } : {}),
            TURNSTILE_SITEVERIFY_URL: process.env.TURNSTILE_SITEVERIFY_URL || 'local-stub',
          });
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => res.setHeader(key, value));
          const text = await webRes.text();
          res.end(text);
        } catch (err) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err?.message || 'Service unavailable' }));
        }
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const fileViteEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const processViteEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k, v]) => k.startsWith('VITE_') && v !== undefined)
  );
  const mergedEnv = { ...fileViteEnv, ...processViteEnv };

  if (command === 'build') {
    assertValidBuildEnv(mergedEnv, { deployEnv: process.env.VERCEL_ENV });
  }

  const isLocalEmulator =
    mode === 'local-emulator' || mergedEnv.VITE_APP_ENV === 'local-emulator';

  const define = {};
  if (command === 'serve' && isLocalEmulator) {
    // Never let .env's remote VITE_IMAGES_WORKER_URL or preauth URL leak into local-emulator mode.
    const explicitLocalWorker = process.env.VITE_IMAGES_WORKER_URL || '';
    const explicitPreauthUrl = process.env.VITE_LOCAL_PREAUTH_URL || '';
    define['import.meta.env.VITE_APP_ENV'] = JSON.stringify('local-emulator');
    define['import.meta.env.VITE_USE_FIREBASE_EMULATOR'] = JSON.stringify('true');
    define['import.meta.env.VITE_IMAGES_WORKER_URL'] = JSON.stringify(explicitLocalWorker);
    define['import.meta.env.VITE_LOCAL_PREAUTH_URL'] = JSON.stringify(explicitPreauthUrl);
  }

  return {
    plugins: [react(), emulatorAuthWorkerPlugin()],
    ...(Object.keys(define).length > 0 ? { define } : {}),
  };
});
