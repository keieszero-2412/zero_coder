import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const ROOT = process.cwd();
let viteServer;

async function ssrImport(relPath) {
  if (!viteServer) {
    viteServer = await createServer({
      root: ROOT,
      server: { middlewareMode: true },
      appType: 'custom',
      logLevel: 'silent',
    });
  }
  return viteServer.ssrLoadModule(relPath);
}

test.after(async () => {
  if (viteServer) await viteServer.close();
});

function sha256Hex(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex').toLowerCase();
}

function makeMemoryCaches() {
  const buckets = new Map();
  return {
    buckets,
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const store = buckets.get(name);
      return {
        async match(key) {
          const url = typeof key === 'string' ? key : key?.url;
          const res = store.get(url);
          return res ? res.clone() : undefined;
        },
        async put(key, response) {
          const url = typeof key === 'string' ? key : key?.url;
          const buf = Buffer.from(await response.arrayBuffer());
          store.set(url, new Response(buf, { headers: response.headers }));
        },
        async delete(key) {
          const url = typeof key === 'string' ? key : key?.url;
          return store.delete(url);
        },
        async keys() {
          return Array.from(store.keys()).map((u) => new Request(u));
        },
      };
    },
    async delete(name) {
      return buckets.delete(name);
    },
  };
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    map,
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

function makeFakeAuth(initialUser = null) {
  let currentUser = initialUser;
  const listeners = new Set();
  return {
    get currentUser() {
      return currentUser;
    },
    onAuthStateChanged(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async emitAuth(user) {
      currentUser = user;
      for (const cb of listeners) {
        await cb(user);
      }
    },
  };
}

test('G1-A: index.html has no external <script src="http..."> tag', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(/<script[^>]+src=["']https?:\/\//i.test(html), false, 'index.html must not contain external blocking <script>');
});

test('G1-B: App.jsx lazy-loads secondary route pages with DatabaseChunkErrorBoundary', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
  for (const name of ['Dashboard', 'Workspace', 'LearningWorkspace', 'Auth', 'Unauthorized', 'Learning']) {
    assert.match(appSrc, new RegExp(`const\\s+${name}\\s*=\\s*lazy\\(`), `Expected React.lazy for ${name}`);
  }
  assert.match(appSrc, /DatabaseChunkErrorBoundary/, 'Expected DatabaseChunkErrorBoundary in App.jsx');
});

test('G1-C: ProblemsContext defers automatic problems load on database routes', async () => {
  const mod = await ssrImport('/src/context/ProblemsContext.jsx');
  assert.equal(typeof mod.shouldAutoLoadProblems, 'function');
  assert.equal(mod.shouldAutoLoadProblems('/', '?course=database&tool=cheatsheet'), false);
  assert.equal(mod.shouldAutoLoadProblems('/', '?course=database&term=final&tool=tests'), false);
  assert.equal(mod.shouldAutoLoadProblems('/', '?course=programming&term=mid&tool=tests'), true);
  assert.equal(mod.shouldAutoLoadProblems('/workspace/101', ''), true);
});

test('G1-D: pdfExport and PdfWorkspace defer pdf-lib, fontkit, and Noto font URLs until export', () => {
  const exportSrc = fs.readFileSync(path.join(ROOT, 'src/utils/pdf/pdfExport.js'), 'utf8');
  const workspaceSrc = fs.readFileSync(path.join(ROOT, 'src/components/pdf/PdfWorkspace.jsx'), 'utf8');
  assert.equal(/^import\s+.*from\s+['"]pdf-lib['"]/m.test(exportSrc), false, 'pdfExport.js must not statically import pdf-lib');
  assert.equal(/^import\s+.*from\s+['"]@pdf-lib\/fontkit['"]/m.test(exportSrc), false, 'pdfExport.js must not statically import @pdf-lib/fontkit');
  assert.equal(/^import\s+.*pdfExport/m.test(workspaceSrc), false, 'PdfWorkspace.jsx must not statically import pdfExport');
  assert.equal(/^import\s+.*@fontsource\/noto-sans/m.test(workspaceSrc), false, 'PdfWorkspace.jsx must not statically import Noto fonts');
});

test('G1-G: startParallelDatasetLoad invokes adapter.init() before fetchDataset settles and honors seq', async () => {
  const mod = await ssrImport('/src/hooks/useSqlWorkspace.js');
  assert.equal(typeof mod.startParallelDatasetLoad, 'function');

  const events = [];
  let resolveFetch;
  const fetchPromise = new Promise((r) => {
    resolveFetch = r;
  });

  const runPromise = mod.startParallelDatasetLoad({
    fetchDataset: () => {
      events.push('fetch-start');
      return fetchPromise;
    },
    adapterInit: async () => {
      events.push('init-start');
      return { ok: true };
    },
    isCurrentSeq: () => true,
  });

  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(events.slice(0, 2), ['fetch-start', 'init-start']);
  resolveFetch({ bytes: new Uint8Array([1, 2, 3]), fromCache: false });
  const result = await runPromise;
  assert.equal(result.aborted, false);
  assert.equal(result.downloaded.bytes.byteLength, 3);
});

test('G1-F: slow steady stream stays alive across 6+ ticks (>total threshold), 30s idle stalls and aborts cleanly', async () => {
  const { createPdfApi, DEFAULT_PDF_IDLE_TIMEOUT_MS } = await import('../../src/utils/pdfService.js');
  const { createSqlDatasetClient, DEFAULT_SQL_IDLE_TIMEOUT_MS } = await import('../../src/utils/sql/sqlDatasetClient.js');

  assert.equal(DEFAULT_PDF_IDLE_TIMEOUT_MS, 30000);
  assert.equal(DEFAULT_SQL_IDLE_TIMEOUT_MS, 30000);

  // 1) Trickle stream sending chunks every 15ms across 120ms while idleTimeoutMs=40ms (would fail a hard 40ms cap)
  const payload = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 65, 66, 67]);
  const trickleFetcher = async () => {
    const stream = new ReadableStream({
      async start(controller) {
        for (let i = 0; i < payload.length; i += 2) {
          await new Promise((r) => setTimeout(r, 15));
          controller.enqueue(payload.slice(i, i + 2));
        }
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'Content-Length': String(payload.length) } });
  };
  const pdfApi = createPdfApi({
    auth: { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } },
    baseUrl: 'https://worker.example.com',
    enabled: true,
    fetcher: trickleFetcher,
    idleTimeoutMs: 40,
  });
  const okRes = await pdfApi.downloadPdf('db-lecture-02');
  assert.equal(okRes.bytes.byteLength, payload.length);

  // 2) Stalled stream (no bytes for > idleTimeoutMs) rejects cleanly for both PDF & SQL
  const makeStalledFetcher = () => async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        // never enqueue again or close
      },
    });
    return new Response(stream, { status: 200 });
  };
  const stalledPdf = createPdfApi({
    auth: { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } },
    baseUrl: 'https://worker.example.com',
    enabled: true,
    fetcher: makeStalledFetcher(),
    idleTimeoutMs: 35,
  });
  await assert.rejects(() => stalledPdf.downloadPdf('db-lecture-02'), /stalled|no data|30/i);

  const stalledSql = createSqlDatasetClient({
    auth: { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } },
    baseUrl: 'https://worker.example.com',
    enabled: true,
    fetcher: makeStalledFetcher(),
    idleTimeoutMs: 35,
    cacheStorage: makeMemoryCaches(),
  });
  await assert.rejects(() => stalledSql.fetchDataset('adventureworks'), /stalled|no data|30/i);
});

test('G1-E (E1..E11): PDF Cache Storage lifecycle, auth isolation, corruption & access revocation', async () => {
  const { createPdfCacheLifecycle, PDF_CACHE_NAME, PDF_CACHE_OWNER_KEY } = await import('../../src/utils/pdfCacheLifecycle.js');
  const { createPdfApi } = await import('../../src/utils/pdfService.js');

  const pdfBytesA = new Uint8Array(Buffer.from('%PDF-1.7 Lecture 02 bytes A'));
  const shaA = sha256Hex(pdfBytesA);

  // --- E5: startup signed out with stale cache from old session -> wiped before any read ---
  {
    const caches = makeMemoryCaches();
    const storage = makeMemoryStorage();
    storage.setItem(PDF_CACHE_OWNER_KEY, 'uid-old');
    const c = await caches.open(PDF_CACHE_NAME);
    await c.put('https://zerocoder-pdf-cache.local/v1/pdfs/db-lecture-02?uid=uid-old&sha256=' + shaA, new Response(pdfBytesA));
    const auth = makeFakeAuth(null);
    const lc = createPdfCacheLifecycle({ auth, cacheStorage: caches, storage });
    // Before auth settles, read must be denied
    assert.equal(await lc.getCachedLecturePdf({ lectureId: 'db-lecture-02', expectedSha256: shaA }), null);
    await auth.emitAuth(null);
    assert.equal(storage.getItem(PDF_CACHE_OWNER_KEY), null);
    const remaining = caches.buckets.has(PDF_CACHE_NAME) ? await (await caches.open(PDF_CACHE_NAME)).keys() : [];
    assert.equal(remaining.length, 0);
  }

  // --- E1 & E2: second open skips fetch; corrupt cached bytes deleted & re-fetched ---
  {
    const caches = makeMemoryCaches();
    const storage = makeMemoryStorage();
    const auth = makeFakeAuth({ uid: 'uid-a', getIdToken: async () => 'tok-a' });
    const lc = createPdfCacheLifecycle({ auth, cacheStorage: caches, storage });
    await auth.emitAuth({ uid: 'uid-a', getIdToken: async () => 'tok-a' });
    const ctx = lc.getPdfCacheContext();
    await lc.registerPublishedLectures(ctx.uid, ctx.generation, [{ lectureId: 'db-lecture-02', sha256: shaA }]);

    let fetchCount = 0;
    const api = createPdfApi({
      auth,
      baseUrl: 'https://worker.example.com',
      enabled: true,
      cacheLifecycle: lc,
      fetcher: async () => {
        fetchCount += 1;
        return new Response(pdfBytesA, { status: 200, headers: { 'X-PDF-SHA256': shaA } });
      },
    });

    const first = await api.downloadPdf('db-lecture-02', { expectedSha256: shaA });
    assert.equal(fetchCount, 1);
    assert.equal(first.fromCache, false);

    // E1: second open -> 0 fetch calls
    const second = await api.downloadPdf('db-lecture-02', { expectedSha256: shaA });
    assert.equal(fetchCount, 1);
    assert.equal(second.fromCache, true);

    // E2: corrupt cached bytes -> deleted & re-fetched
    const bucket = await caches.open(PDF_CACHE_NAME);
    const keys = await bucket.keys();
    await bucket.put(keys[0], new Response(Buffer.from('CORRUPTED')));
    const third = await api.downloadPdf('db-lecture-02', { expectedSha256: shaA });
    assert.equal(fetchCount, 2);
    assert.equal(third.fromCache, false);
  }

  // --- E3 & E4: sign out (on Lectures OR elsewhere with stale cache) empties cache ---
  {
    const caches = makeMemoryCaches();
    const storage = makeMemoryStorage();
    const auth = makeFakeAuth({ uid: 'uid-a', getIdToken: async () => 'tok-a' });
    const lc = createPdfCacheLifecycle({ auth, cacheStorage: caches, storage });
    await auth.emitAuth({ uid: 'uid-a', getIdToken: async () => 'tok-a' });
    const ctx = lc.getPdfCacheContext();
    await lc.registerPublishedLectures(ctx.uid, ctx.generation, [{ lectureId: 'db-lecture-02', sha256: shaA }]);
    await lc.putCachedLecturePdf({ lectureId: 'db-lecture-02', sha256: shaA, bytes: pdfBytesA, uid: ctx.uid, generation: ctx.generation });
    await auth.emitAuth(null);
    const remaining = caches.buckets.has(PDF_CACHE_NAME) ? await (await caches.open(PDF_CACHE_NAME)).keys() : [];
    assert.equal(remaining.length, 0);

    // E4: app boot with prior session cache while never opening Lectures, then signing out -> wiped
    const bucket2 = await caches.open(PDF_CACHE_NAME);
    await bucket2.put('https://zerocoder-pdf-cache.local/v1/pdfs/db-lecture-01?uid=uid-a&sha256=' + shaA, new Response(pdfBytesA));
    storage.setItem(PDF_CACHE_OWNER_KEY, 'uid-a');
    const auth2 = makeFakeAuth({ uid: 'uid-a' });
    createPdfCacheLifecycle({ auth: auth2, cacheStorage: caches, storage });
    await auth2.emitAuth({ uid: 'uid-a' });
    await auth2.emitAuth(null);
    const remaining2 = caches.buckets.has(PDF_CACHE_NAME) ? await (await caches.open(PDF_CACHE_NAME)).keys() : [];
    assert.equal(remaining2.length, 0);
  }

  // --- E6: UID B logs in after UID A -> A's cache wiped, B cannot read it ---
  {
    const caches = makeMemoryCaches();
    const storage = makeMemoryStorage();
    const auth = makeFakeAuth({ uid: 'uid-a' });
    const lc = createPdfCacheLifecycle({ auth, cacheStorage: caches, storage });
    await auth.emitAuth({ uid: 'uid-a' });
    const ctxA = lc.getPdfCacheContext();
    await lc.registerPublishedLectures(ctxA.uid, ctxA.generation, [{ lectureId: 'db-lecture-02', sha256: shaA }]);
    await lc.putCachedLecturePdf({ lectureId: 'db-lecture-02', sha256: shaA, bytes: pdfBytesA, uid: ctxA.uid, generation: ctxA.generation });
    await auth.emitAuth({ uid: 'uid-b' });
    const ctxB = lc.getPdfCacheContext();
    await lc.registerPublishedLectures(ctxB.uid, ctxB.generation, [{ lectureId: 'db-lecture-02', sha256: shaA }]);
    assert.equal(await lc.getCachedLecturePdf({ lectureId: 'db-lecture-02', expectedSha256: shaA }), null);
    const remaining = caches.buckets.has(PDF_CACHE_NAME) ? await (await caches.open(PDF_CACHE_NAME)).keys() : [];
    assert.equal(remaining.length, 0);
  }

  // --- E7 & E8: switch UID or sign out mid-download (and during async put) -> discarded ---
  {
    const caches = makeMemoryCaches();
    const storage = makeMemoryStorage();
    const auth = makeFakeAuth({ uid: 'uid-a', getIdToken: async () => 'tok-a' });
    const lc = createPdfCacheLifecycle({ auth, cacheStorage: caches, storage });
    await auth.emitAuth({ uid: 'uid-a', getIdToken: async () => 'tok-a' });

    const api = createPdfApi({
      auth,
      baseUrl: 'https://worker.example.com',
      enabled: true,
      cacheLifecycle: lc,
      fetcher: async () => {
        // Switch user mid-download (E7)
        await auth.emitAuth({ uid: 'uid-b', getIdToken: async () => 'tok-b' });
        return new Response(pdfBytesA, { status: 200, headers: { 'X-PDF-SHA256': shaA } });
      },
    });
    await assert.rejects(() => api.downloadPdf('db-lecture-02', { expectedSha256: shaA }));
    const remaining7 = caches.buckets.has(PDF_CACHE_NAME) ? await (await caches.open(PDF_CACHE_NAME)).keys() : [];
    assert.equal(remaining7.length, 0);

    // E8: sign out mid-download
    await auth.emitAuth({ uid: 'uid-a', getIdToken: async () => 'tok-a' });
    const api8 = createPdfApi({
      auth,
      baseUrl: 'https://worker.example.com',
      enabled: true,
      cacheLifecycle: lc,
      fetcher: async () => {
        await auth.emitAuth(null);
        return new Response(pdfBytesA, { status: 200, headers: { 'X-PDF-SHA256': shaA } });
      },
    });
    await assert.rejects(() => api8.downloadPdf('db-lecture-02', { expectedSha256: shaA }));
    const remaining8 = caches.buckets.has(PDF_CACHE_NAME) ? await (await caches.open(PDF_CACHE_NAME)).keys() : [];
    assert.equal(remaining8.length, 0);
  }

  // --- E9, E10, E11: permission-denied wipes cache; unpublished/sha change deletes entry; network err denies cache read ---
  {
    const caches = makeMemoryCaches();
    const storage = makeMemoryStorage();
    const auth = makeFakeAuth({ uid: 'uid-a' });
    const lc = createPdfCacheLifecycle({ auth, cacheStorage: caches, storage });
    await auth.emitAuth({ uid: 'uid-a' });
    const ctx = lc.getPdfCacheContext();
    await lc.registerPublishedLectures(ctx.uid, ctx.generation, [
      { lectureId: 'db-lecture-01', sha256: shaA },
      { lectureId: 'db-lecture-02', sha256: shaA },
    ]);
    await lc.putCachedLecturePdf({ lectureId: 'db-lecture-01', sha256: shaA, bytes: pdfBytesA, uid: ctx.uid, generation: ctx.generation });
    await lc.putCachedLecturePdf({ lectureId: 'db-lecture-02', sha256: shaA, bytes: pdfBytesA, uid: ctx.uid, generation: ctx.generation });

    // E10: db-lecture-01 removed and db-lecture-02 sha changed -> old entries deleted
    const newSha = 'b'.repeat(64);
    await lc.registerPublishedLectures(ctx.uid, ctx.generation, [{ lectureId: 'db-lecture-02', sha256: newSha }]);
    const keysAfterPrune = await (await caches.open(PDF_CACHE_NAME)).keys();
    assert.equal(keysAfterPrune.length, 0);

    // E9: permission-denied clears cache
    await lc.registerPublishedLectures(ctx.uid, ctx.generation, [{ lectureId: 'db-lecture-02', sha256: shaA }]);
    await lc.putCachedLecturePdf({ lectureId: 'db-lecture-02', sha256: shaA, bytes: pdfBytesA, uid: ctx.uid, generation: ctx.generation });
    await lc.handleLecturesListError(ctx.uid, ctx.generation, Object.assign(new Error('Missing or insufficient permissions'), { code: 'permission-denied' }));
    const keysAfterDenied = caches.buckets.has(PDF_CACHE_NAME) ? await (await caches.open(PDF_CACHE_NAME)).keys() : [];
    assert.equal(keysAfterDenied.length, 0);
    assert.equal(await lc.getCachedLecturePdf({ lectureId: 'db-lecture-02', expectedSha256: shaA }), null);

    // E11: fresh session where list fetch fails with network error -> cannot read cache even if present
    await lc.handleLecturesListError(ctx.uid, ctx.generation, Object.assign(new Error('Network unavailable'), { code: 'unavailable' }));
    assert.equal(await lc.getCachedLecturePdf({ lectureId: 'db-lecture-02', expectedSha256: shaA }), null);
  }
});

test('G1-H: session lectures cache returns UID-scoped list and prevents cross-UID leakage', async () => {
  const mod = await ssrImport('/src/components/database/DatabaseLecturesView.jsx');
  assert.equal(typeof mod.createSessionLecturesStore, 'function');
  const store = mod.createSessionLecturesStore();
  store.set('uid-a', [{ lectureId: 'db-lecture-01' }]);
  assert.deepEqual(store.get('uid-a'), [{ lectureId: 'db-lecture-01' }]);
  assert.equal(store.get('uid-b'), null);
  assert.equal(store.get(null), null);
});
