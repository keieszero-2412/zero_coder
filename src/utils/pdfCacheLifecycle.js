import { onAuthStateChanged } from 'firebase/auth';
import { auth as defaultAuth } from '../config/firebase.js';

export const PDF_CACHE_NAME = 'zc-lecture-pdf-v1';
export const PDF_CACHE_OWNER_KEY = 'zc-lecture-pdf-owner';
const PDF_CACHE_ORIGIN = 'https://zerocoder-pdf-cache.local';

function normalizeSha256(val) {
  const s = String(val || '').trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(s) ? s : '';
}

export function buildPdfCacheKeyUrl({ uid, lectureId, sha256 }) {
  const cleanSha = normalizeSha256(sha256);
  return `${PDF_CACHE_ORIGIN}/v1/pdfs/${encodeURIComponent(lectureId)}?uid=${encodeURIComponent(uid)}&sha256=${encodeURIComponent(cleanSha)}`;
}

async function computeSha256Hex(bytes) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function isPermissionDeniedError(err) {
  if (!err) return false;
  if (err.status === 401 || err.status === 403) return true;
  if (err.code === 'permission-denied' || err.code === 'UNAUTHORIZED_401' || err.code === 'FORBIDDEN_403') {
    return true;
  }
  const msg = String(err.message || '');
  return /permission-denied|insufficient permissions|unauthorized|forbidden/i.test(msg);
}

export function createPdfCacheLifecycle({
  auth = defaultAuth,
  subscribeAuth = null,
  cacheStorage = typeof globalThis.caches !== 'undefined' ? globalThis.caches : null,
  storage = typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null,
} = {}) {
  let generation = 0;
  let settled = false;
  let activeUid = null;
  let purgeChain = Promise.resolve();
  const publishedByGeneration = new Map();

  const enqueuePurge = (task) => {
    purgeChain = purgeChain.then(task).catch(() => {});
    return purgeChain;
  };

  const clearBucket = async () => {
    if (!cacheStorage || typeof cacheStorage.open !== 'function') return;
    try {
      const bucket = await cacheStorage.open(PDF_CACHE_NAME);
      if (typeof bucket.keys === 'function') {
        const keys = await bucket.keys();
        await Promise.all(keys.map((k) => bucket.delete(k).catch(() => {})));
      }
      if (typeof cacheStorage.delete === 'function') {
        await cacheStorage.delete(PDF_CACHE_NAME).catch(() => {});
      }
    } catch {
      // Ignore cache clear failures on restricted storage contexts
    }
  };

  const readStoredOwner = () => {
    try {
      return storage?.getItem?.(PDF_CACHE_OWNER_KEY) || null;
    } catch {
      return null;
    }
  };

  const writeStoredOwner = (uid) => {
    try {
      if (!storage) return;
      if (uid) storage.setItem(PDF_CACHE_OWNER_KEY, uid);
      else storage.removeItem(PDF_CACHE_OWNER_KEY);
    } catch {
      // Ignore storage write errors
    }
  };

  const handleAuthEvent = async (user) => {
    const nextUid = user?.uid || null;
    const prevOwner = readStoredOwner();
    const shouldWipe = !nextUid || (prevOwner && prevOwner !== nextUid) || (activeUid && activeUid !== nextUid);

    if (!settled || nextUid !== activeUid) {
      generation += 1;
    }
    activeUid = nextUid;
    publishedByGeneration.clear();

    if (shouldWipe) {
      writeStoredOwner(null);
      await enqueuePurge(() => clearBucket());
    }
    if (nextUid) {
      writeStoredOwner(nextUid);
    } else {
      writeStoredOwner(null);
    }
    settled = true;
  };

  let unsubscribe = null;
  if (auth) {
    if (typeof subscribeAuth === 'function') {
      unsubscribe = subscribeAuth(auth, handleAuthEvent);
    } else if (typeof auth.onAuthStateChanged === 'function') {
      unsubscribe = auth.onAuthStateChanged(handleAuthEvent);
    } else {
      unsubscribe = onAuthStateChanged(auth, handleAuthEvent);
    }
  }

  const isContextValid = (uid, capturedGen) => {
    if (!settled || !uid) return false;
    const liveUid = auth?.currentUser?.uid || null;
    return liveUid === uid && activeUid === uid && generation === capturedGen;
  };

  return {
    getPdfCacheContext() {
      return {
        settled,
        uid: settled ? (auth?.currentUser?.uid || null) : null,
        generation,
      };
    },

    async registerPublishedLectures(uid, capturedGen, lectures = []) {
      await purgeChain;
      if (!isContextValid(uid, capturedGen)) return;

      const validMap = new Map();
      for (const lec of lectures || []) {
        if (!lec?.lectureId) continue;
        validMap.set(lec.lectureId, normalizeSha256(lec.sha256));
      }
      publishedByGeneration.set(capturedGen, { uid, map: validMap });

      if (!cacheStorage || typeof cacheStorage.open !== 'function') return;
      try {
        const bucket = await cacheStorage.open(PDF_CACHE_NAME);
        if (typeof bucket.keys !== 'function') return;
        const keys = await bucket.keys();
        for (const req of keys) {
          const url = new URL(String(req.url || req));
          const keyUid = url.searchParams.get('uid');
          const keySha = normalizeSha256(url.searchParams.get('sha256'));
          const lectureId = decodeURIComponent(url.pathname.split('/').pop() || '');
          const publishedSha = validMap.get(lectureId);
          if (keyUid !== uid || !validMap.has(lectureId) || (publishedSha && publishedSha !== keySha)) {
            await bucket.delete(req).catch(() => {});
          }
        }
      } catch {
        // Ignore pruning errors
      }
    },

    async handleLecturesListError(uid, capturedGen, err) {
      publishedByGeneration.delete(capturedGen);
      if (isPermissionDeniedError(err)) {
        generation += 1;
        publishedByGeneration.clear();
        await enqueuePurge(() => clearBucket());
      }
    },

    async getCachedLecturePdf({ lectureId, expectedSha256 = '' } = {}) {
      await purgeChain;
      const cleanExpected = normalizeSha256(expectedSha256);
      if (!settled || !activeUid || !lectureId || !cleanExpected) return null;
      const liveUid = auth?.currentUser?.uid || null;
      if (liveUid !== activeUid) return null;

      const capturedGen = generation;
      const capturedUid = activeUid;
      const pub = publishedByGeneration.get(capturedGen);
      if (!pub || pub.uid !== capturedUid) return null;
      const allowedSha = pub.map.get(lectureId);
      if (!allowedSha || allowedSha !== cleanExpected) return null;

      if (!cacheStorage || typeof cacheStorage.open !== 'function') return null;
      const keyUrl = buildPdfCacheKeyUrl({ uid: capturedUid, lectureId, sha256: cleanExpected });
      try {
        const bucket = await cacheStorage.open(PDF_CACHE_NAME);
        const match = await bucket.match(keyUrl);
        if (!match) return null;
        const bytes = new Uint8Array(await match.arrayBuffer());
        if (!isContextValid(capturedUid, capturedGen) || bytes.byteLength === 0) {
          return null;
        }
        const actualSha = await computeSha256Hex(bytes);
        if (actualSha !== cleanExpected) {
          await bucket.delete(keyUrl).catch(() => {});
          return null;
        }
        return {
          bytes,
          sha256: actualSha,
          lectureId,
        };
      } catch {
        return null;
      }
    },

    async putCachedLecturePdf({ lectureId, sha256, bytes, uid, generation: capturedGen } = {}) {
      await purgeChain;
      const cleanSha = normalizeSha256(sha256);
      if (!isContextValid(uid, capturedGen) || !lectureId || !cleanSha || !bytes?.byteLength) {
        return { cached: false, aborted: true };
      }
      if (!cacheStorage || typeof cacheStorage.open !== 'function') {
        return { cached: false, aborted: false };
      }

      const keyUrl = buildPdfCacheKeyUrl({ uid, lectureId, sha256: cleanSha });
      try {
        const bucket = await cacheStorage.open(PDF_CACHE_NAME);
        if (!isContextValid(uid, capturedGen)) {
          return { cached: false, aborted: true };
        }
        await bucket.put(
          keyUrl,
          new Response(bytes, {
            headers: {
              'Content-Type': 'application/pdf',
              'X-PDF-SHA256': cleanSha,
            },
          })
        );
        if (!isContextValid(uid, capturedGen)) {
          await bucket.delete(keyUrl).catch(() => {});
          return { cached: false, aborted: true };
        }
        return { cached: true, aborted: false };
      } catch {
        return { cached: false, aborted: false };
      }
    },

    dispose() {
      if (typeof unsubscribe === 'function') unsubscribe();
      unsubscribe = null;
    },
  };
}

let defaultLifecycle = null;

export function initPdfCacheLifecycle() {
  if (!defaultLifecycle) {
    defaultLifecycle = createPdfCacheLifecycle({
      auth: defaultAuth,
      subscribeAuth: onAuthStateChanged,
    });
  }
  return defaultLifecycle;
}

export function getDefaultPdfCacheLifecycle() {
  return defaultLifecycle || initPdfCacheLifecycle();
}
