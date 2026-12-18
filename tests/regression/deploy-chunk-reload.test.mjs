import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { getDestinationUrl, COURSES, TOOLS_BY_TERM, DATABASE_TOOLS_BY_TERM } from '../../src/utils/termRouting.js';

test('BL-08: vercel.json excludes /assets/ while still matching every SPA route', () => {
  const vercel = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8'));
  const rule = vercel?.rewrites?.[0];
  assert.ok(rule, 'vercel.json must define a rewrite rule');
  assert.equal(rule.destination, '/index.html');

  const re = new RegExp(`^${rule.source}$`);

  // Missing versioned chunks under /assets/ must NOT be rewritten to index.html
  for (const assetPath of [
    '/assets/SqlPlaygroundView-BfY7bWi5.js',
    '/assets/DatabaseCheatsheetView-abc123.js',
    '/assets/index-deadbeef.css',
    '/assets/sqlite3-k2cTanUO.wasm',
  ]) {
    assert.equal(re.test(assetPath), false, `vercel.json must NOT mask missing asset ${assetPath}`);
  }

  // Every SPA route from App.jsx and termRouting.js must still rewrite to /index.html
  const spaRoutes = [
    '/',
    '/auth',
    '/login',
    '/register',
    '/unauthorized',
    '/mid-term',
    '/mid-term/overview',
    '/final-term',
    '/final-term/learn/lec-1/nb-1',
    '/last-term',
    '/last-term/learn/lec-1/nb-1',
    '/workspace/1',
    '/learn/lec-1/nb-1',
    '/learning',
    '/notes',
  ];
  for (const course of COURSES) {
    for (const term of ['mid', 'final']) {
      const tools = course.id === 'database' ? DATABASE_TOOLS_BY_TERM[term] : TOOLS_BY_TERM[term];
      for (const tool of tools) {
        const pathname = new URL(getDestinationUrl(course.id, term, tool.id), 'https://zerocoder.me').pathname;
        spaRoutes.push(pathname);
      }
    }
  }

  for (const route of spaRoutes) {
    assert.equal(re.test(route), true, `vercel.json must rewrite SPA route ${route} -> /index.html`);
  }
});

test('BL-08: src/main.jsx handles vite:preloadError by reloading at most once per 60 seconds', () => {
  const mainSrc = readFileSync(join(process.cwd(), 'src', 'main.jsx'), 'utf8');
  const bodyWithoutImports = mainSrc
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('import '))
    .join('\n')
    .replace('<StrictMode>\n    <App />\n  </StrictMode>,', 'null,');

  const listeners = new Map();
  const storage = new Map();
  let reloadCount = 0;
  let nowMs = 1_700_000_000_000;

  const FakeDate = class extends Date {
    static now() { return nowMs; }
  };
  const fakeWindow = {
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    location: {
      reload() { reloadCount += 1; },
    },
  };
  const fakeSessionStorage = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
  };
  const fakeDocument = { getElementById: () => ({ id: 'root' }) };
  const fakeCreateRoot = () => ({ render() {} });
  const fakeInitPdfCacheLifecycle = () => {};

  const fn = new Function('window', 'sessionStorage', 'document', 'createRoot', 'Date', 'initPdfCacheLifecycle', bodyWithoutImports);
  fn(fakeWindow, fakeSessionStorage, fakeDocument, fakeCreateRoot, FakeDate, fakeInitPdfCacheLifecycle);

  const handler = listeners.get('vite:preloadError');
  assert.equal(typeof handler, 'function', 'src/main.jsx must register vite:preloadError listener');

  let prevented = 0;
  const makeEvent = () => ({ preventDefault() { prevented += 1; } });

  // 1st preload error -> preventDefault + reload once
  handler(makeEvent());
  assert.equal(reloadCount, 1, 'First vite:preloadError must trigger reload');
  assert.equal(prevented, 1, 'First vite:preloadError must call preventDefault()');

  // 2nd preload error within 60s -> must NOT reload loop
  nowMs += 5_000;
  handler(makeEvent());
  assert.equal(reloadCount, 1, 'Repeated vite:preloadError within 60s must not reload again');

  // 3rd preload error after >60s -> allowed to reload again
  nowMs += 61_000;
  handler(makeEvent());
  assert.equal(reloadCount, 2, 'vite:preloadError after >60s cooldown may reload again');
});
