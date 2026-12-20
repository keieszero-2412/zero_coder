import { auth, envConfig } from '../../config/firebase.js';

export const SQL_DB_CACHE_NAME = 'zerocoder-sql-dbs-v1';
export const DEFAULT_SQL_IDLE_TIMEOUT_MS = 30000;
const DB_ID_RE = /^[a-z0-9_-]{1,64}$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const CACHE_ORIGIN = 'https://zerocoder-sql-cache.local';
const SQLITE_MAGIC = new TextEncoder().encode('SQLite format 3\0');

function hasGzipMagic(bytes) {
  return Boolean(bytes && bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b);
}

function hasSqliteMagic(bytes) {
  if (!bytes || bytes.byteLength < SQLITE_MAGIC.length) return false;
  for (let i = 0; i < SQLITE_MAGIC.length; i += 1) {
    if (bytes[i] !== SQLITE_MAGIC[i]) return false;
  }
  return true;
}

async function gunzipBytes(bytes) {
  const ds = new globalThis.DecompressionStream('gzip');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  const decompressed = new Uint8Array(await new Response(stream).arrayBuffer());
  if (decompressed.byteLength === 0) {
    throw new Error('Decompressed SQLite dataset is empty.');
  }
  return decompressed;
}

function validateBaseUrl(baseUrl, allowLoopback) {
  if (!baseUrl) return '';
  const parsed = new URL(baseUrl);
  const isLoopback =
    allowLoopback && parsed.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLoopback) {
    throw new Error('SQL Database API requires HTTPS (or an explicit local loopback endpoint).');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Invalid SQL Database API URL.');
  }
  return baseUrl.replace(/\/$/, '');
}

export async function computeSha256Upper(bytes) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function buildSqlApiError(status, serverMessage = '') {
  let code = 'SQL_API_ERROR';
  let message = serverMessage || `SQL Database request failed (${status}).`;
  if (status === 401) {
    code = 'UNAUTHORIZED_401';
    message = serverMessage || 'Session expired or unauthorized. Please sign in again.';
  } else if (status === 403) {
    code = 'FORBIDDEN_403';
    message = serverMessage || 'Workspace access is required to download SQL datasets.';
  } else if (status === 404) {
    code = 'NOT_FOUND_404';
    message = serverMessage || 'Requested SQL database was not found.';
  } else if (status === 503) {
    code = 'SERVICE_UNAVAILABLE_503';
  }
  return Object.assign(new Error(message), { status, code });
}

function buildCacheUrl(dbId, sha256Hex) {
  const cleanSha = String(sha256Hex || '').trim().toLowerCase();
  return `${CACHE_ORIGIN}/v1/sql-dbs/${encodeURIComponent(dbId)}${cleanSha ? `?sha256=${cleanSha}` : ''}`;
}

function createSqlStallError(idleTimeoutMs) {
  const secs = Math.max(1, Math.round(idleTimeoutMs / 1000));
  return Object.assign(
    new Error(`SQL dataset download stalled for ${secs}s without receiving data. Please retry.`),
    { code: 'DOWNLOAD_STALLED' }
  );
}

async function readResponseBytes(response, onProgress, { idleTimeoutMs = DEFAULT_SQL_IDLE_TIMEOUT_MS, idleController = null } = {}) {
  const totalHeader = response.headers?.get?.('content-length');
  const totalBytes = totalHeader && /^\d+$/.test(totalHeader) ? Number(totalHeader) : null;
  if (!response.body?.getReader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    onProgress?.({ stage: 'downloading', loadedBytes: bytes.byteLength, totalBytes: totalBytes ?? bytes.byteLength });
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let loadedBytes = 0;
  let timer = null;
  let stalled = false;

  const armTimer = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      const err = createSqlStallError(idleTimeoutMs);
      idleController?.abort(err);
      reader.cancel(err).catch(() => {});
    }, idleTimeoutMs);
  };

  armTimer();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (stalled) throw createSqlStallError(idleTimeoutMs);
      if (done) break;
      if (value?.byteLength > 0) {
        armTimer();
        chunks.push(value);
        loadedBytes += value.byteLength;
        onProgress?.({ stage: 'downloading', loadedBytes, totalBytes });
      }
    }
    if (stalled) throw createSqlStallError(idleTimeoutMs);
  } catch (err) {
    if (stalled) throw createSqlStallError(idleTimeoutMs);
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    try {
      reader.releaseLock();
    } catch {
      // Ignore already released reader
    }
  }
  const merged = new Uint8Array(loadedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export function createSqlDatasetClient({
  auth: authInstance = null,
  baseUrl = '',
  enabled = false,
  fetcher = (...args) => globalThis.fetch(...args),
  allowLoopback = false,
  cacheStorage = typeof globalThis.caches !== 'undefined' ? globalThis.caches : null,
  idleTimeoutMs = DEFAULT_SQL_IDLE_TIMEOUT_MS,
  supportsGzipDecompression = typeof globalThis.DecompressionStream === 'function',
} = {}) {
  const root = validateBaseUrl(baseUrl, allowLoopback);

  const ensureUidIfBound = () => {
    if (!authInstance) return null;
    const uid = authInstance.currentUser?.uid;
    if (!uid) throw buildSqlApiError(401, 'Sign in to access SQL datasets.');
    return uid;
  };

  const assertAccountUnchanged = (uid) => {
    if (uid && authInstance?.currentUser?.uid !== uid) {
      throw new Error('Account changed during dataset transfer. Please retry.');
    }
  };

  const resolveToken = async (getIdToken, forceRefresh = false) => {
    if (typeof getIdToken === 'function') {
      return await getIdToken(forceRefresh);
    }
    if (!authInstance?.currentUser?.getIdToken) {
      throw buildSqlApiError(401, 'Sign in to access SQL datasets.');
    }
    return await authInstance.currentUser.getIdToken(forceRefresh);
  };

  async function sendAuthedRequest(path, { method = 'GET', headers = {}, getIdToken, signal } = {}) {
    if (!enabled || !root) {
      throw Object.assign(
        new Error('SQL Dataset Worker API is not configured (VITE_IMAGES_WORKER_URL / VITE_IMAGES_ENABLED).'),
        { code: 'NOT_CONFIGURED' }
      );
    }
    const uid = ensureUidIfBound();

    const attemptFetch = async (forceRefresh) => {
      const token = await resolveToken(getIdToken, forceRefresh);
      assertAccountUnchanged(uid);
      if (!token) throw buildSqlApiError(401);
      const res = await fetcher(`${root}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...headers },
        signal: signal || AbortSignal.timeout(120000),
        redirect: 'error',
      });
      assertAccountUnchanged(uid);
      return res;
    };

    let response = await attemptFetch(false);
    if (response.status === 401) {
      // Mid-session expiry: force-refresh ID token once and retry once
      response = await attemptFetch(true);
    }

    if (!response.ok && response.status !== 304) {
      let serverMessage = '';
      try {
        const errJson = await response.json();
        serverMessage = errJson?.error || '';
      } catch {
        // ignore non-JSON error
      }
      throw buildSqlApiError(response.status, serverMessage);
    }

    return response;
  }

  async function fetchCatalog({ getIdToken, signal } = {}) {
    const response = await sendAuthedRequest('/v1/sql-dbs', { method: 'GET', getIdToken, signal });
    const data = await response.json();
    return {
      schemaVersion: data?.schemaVersion ?? 1,
      generatedAt: data?.generatedAt ?? null,
      databases: Array.isArray(data?.databases) ? data.databases : [],
      etag: response.headers?.get?.('etag') || null,
    };
  }

  // Keep the promise itself so concurrent mounts share both pending and completed reads.
  // Bind it to this client and Firebase login, including re-login with the same UID.
  let sessionCatalog = null;
  async function getSessionCatalog(uid) {
    const user = authInstance?.currentUser;
    if (!user || !uid || user.uid !== uid) throw buildSqlApiError(401);
    if (sessionCatalog?.user === user) return sessionCatalog.promise;

    const promise = fetchCatalog().then(catalog => {
      if (authInstance.currentUser !== user) throw buildSqlApiError(401);
      if (!catalog.databases.some(db => db?.id === 'adventureworks')) {
        throw new Error('SQL catalog is missing the default adventureworks database.');
      }
      return catalog;
    });
    sessionCatalog = { user, promise };
    try {
      return await promise;
    } catch (error) {
      if (sessionCatalog?.promise === promise) sessionCatalog = null;
      throw error;
    }
  }

  return {
    isConfigured() {
      return Boolean(enabled && root);
    },

    fetchCatalog,
    getSessionCatalog,
    invalidateCatalog() {
      sessionCatalog = null;
    },

    async fetchDataset(id, { getIdToken, expectedSha256 = '', expectedGzipSha256 = '', gzipBytes = null, onProgress, signal, idleTimeoutMs: overrideIdleMs } = {}) {
      if (!DB_ID_RE.test(String(id || ''))) {
        throw new Error('Invalid SQL database identifier.');
      }
      const normalizedExpected = expectedSha256 ? String(expectedSha256).trim().toUpperCase() : '';
      if (normalizedExpected && !SHA256_RE.test(normalizedExpected)) {
        throw new Error('Invalid expectedSha256 format.');
      }

      const targetPrefix = `${CACHE_ORIGIN}/v1/sql-dbs/${encodeURIComponent(id)}`;
      const exactCacheUrl = normalizedExpected ? buildCacheUrl(id, normalizedExpected) : null;

      let cache = null;
      let existingEntry = null;
      if (cacheStorage && typeof cacheStorage.open === 'function') {
        try {
          cache = await cacheStorage.open(SQL_DB_CACHE_NAME);
          if (exactCacheUrl) {
            const hit = await cache.match(exactCacheUrl);
            if (hit) {
              const cachedBytes = new Uint8Array(await hit.arrayBuffer());
              const cachedSha = await computeSha256Upper(cachedBytes);
              if (cachedSha === normalizedExpected) {
                return {
                  id,
                  bytes: cachedBytes,
                  sha256: cachedSha,
                  byteSize: cachedBytes.byteLength,
                  fromCache: true,
                  cacheBypassed: false,
                };
              }
              await cache.delete(exactCacheUrl).catch(() => {});
            }
          } else if (typeof cache.keys === 'function') {
            const keys = await cache.keys();
            const matchedReq = keys.find((k) => String(k.url || k).startsWith(targetPrefix));
            if (matchedReq) {
              const matchedRes = await cache.match(matchedReq);
              if (matchedRes) {
                existingEntry = {
                  request: matchedReq,
                  etag: matchedRes.headers?.get?.('etag') || null,
                  response: matchedRes,
                };
              }
            }
          }
        } catch {
          cache = null;
        }
      }

      const reqHeaders = {};
      if (existingEntry?.etag) {
        reqHeaders['If-None-Match'] = existingEntry.etag;
      }

      const effectiveIdleMs = Number.isFinite(overrideIdleMs) && overrideIdleMs > 0 ? overrideIdleMs : idleTimeoutMs;
      const idleController = new AbortController();
      let connectStalled = false;
      const connectTimer = setTimeout(() => {
        connectStalled = true;
        idleController.abort(createSqlStallError(effectiveIdleMs));
      }, effectiveIdleMs);
      const combinedSignal = signal
        ? AbortSignal.any([signal, idleController.signal])
        : idleController.signal;

      const canDecompressGzip = Boolean(supportsGzipDecompression && typeof globalThis.DecompressionStream === 'function');
      const requestPath = `/v1/sql-dbs/${encodeURIComponent(id)}${canDecompressGzip ? '?format=gzip' : ''}`;
      onProgress?.({ stage: 'downloading', loadedBytes: 0, totalBytes: canDecompressGzip && gzipBytes ? gzipBytes : null });
      let response;
      try {
        response = await sendAuthedRequest(requestPath, {
          method: 'GET',
          headers: reqHeaders,
          getIdToken,
          signal: combinedSignal,
        });
      } catch (err) {
        if (connectStalled) throw createSqlStallError(effectiveIdleMs);
        throw err;
      } finally {
        clearTimeout(connectTimer);
      }

      if (response.status === 304 && existingEntry?.response) {
        const cachedBytes = new Uint8Array(await existingEntry.response.arrayBuffer());
        const cachedSha = await computeSha256Upper(cachedBytes);
        if (normalizedExpected && cachedSha !== normalizedExpected) {
          await cache?.delete?.(existingEntry.request).catch(() => {});
          throw new Error('Cached SQLite dataset failed SHA-256 verification after 304.');
        }
        return {
          id,
          bytes: cachedBytes,
          sha256: cachedSha,
          byteSize: cachedBytes.byteLength,
          fromCache: true,
          cacheBypassed: false,
        };
      }

      const wireBytes = await readResponseBytes(response, (prog) => {
        if (!onProgress) return;
        onProgress({
          ...prog,
          totalBytes: prog.totalBytes ?? (canDecompressGzip && gzipBytes ? gzipBytes : null),
        });
      }, {
        idleTimeoutMs: effectiveIdleMs,
        idleController,
      });
      if (wireBytes.byteLength === 0) {
        throw new Error('Downloaded SQLite dataset is empty.');
      }

      const encodingHeader = String(response.headers?.get?.('x-sql-encoding') || '').trim().toLowerCase();
      const headerEtag = response.headers?.get?.('etag')?.replace(/^W\//i, '').replace(/"/g, '').toUpperCase();
      const isGzipWire = encodingHeader === 'gzip' && hasGzipMagic(wireBytes);
      const isRawSqliteWire = !encodingHeader && hasSqliteMagic(wireBytes);

      if (!isGzipWire && !isRawSqliteWire) {
        throw new Error(`Invalid SQLite transport encoding/signature (header=${encodingHeader || 'none'}).`);
      }
      if (isGzipWire && !canDecompressGzip) {
        throw new Error('Browser does not support DecompressionStream for gzipped SQLite dataset.');
      }

      onProgress?.({ stage: 'verifying', loadedBytes: wireBytes.byteLength, totalBytes: wireBytes.byteLength });
      let bytes;
      if (isGzipWire) {
        const wireSha = await computeSha256Upper(wireBytes);
        const normalizedExpectedGz = expectedGzipSha256 ? String(expectedGzipSha256).trim().toUpperCase() : '';
        if (normalizedExpectedGz && wireSha !== normalizedExpectedGz) {
          throw new Error(`Downloaded gzip SHA-256 mismatch for ${id}.`);
        }
        if (headerEtag && SHA256_RE.test(headerEtag) && headerEtag !== wireSha) {
          throw new Error(`Gzip ETag SHA-256 mismatch for ${id}.`);
        }
        try {
          bytes = await gunzipBytes(wireBytes);
        } catch (err) {
          throw new Error(`Failed to decompress gzipped SQLite dataset for ${id}: ${err?.message || err}`);
        }
        if (!hasSqliteMagic(bytes)) {
          throw new Error(`Decompressed SQLite header is invalid for ${id}.`);
        }
      } else {
        bytes = wireBytes;
      }

      const actualSha = await computeSha256Upper(bytes);
      if (normalizedExpected && actualSha !== normalizedExpected) {
        throw new Error(`Downloaded SQLite SHA-256 mismatch for ${id}.`);
      }

      if (!isGzipWire && headerEtag && SHA256_RE.test(headerEtag) && headerEtag !== actualSha) {
        throw new Error(`ETag SHA-256 mismatch for ${id}.`);
      }

      let cacheBypassed = !cache;
      const storeUrl = exactCacheUrl || buildCacheUrl(id, actualSha);
      if (cache) {
        try {
          if (typeof cache.keys === 'function') {
            const existingKeys = await cache.keys();
            for (const req of existingKeys) {
              const reqUrl = String(req.url || req);
              if (reqUrl.startsWith(targetPrefix) && reqUrl !== storeUrl) {
                await cache.delete(req);
              }
            }
          }
          await cache.put(
            storeUrl,
            new Response(bytes, {
              headers: {
                'Content-Type': 'application/octet-stream',
                ETag: `"${actualSha.toLowerCase()}"`,
              },
            })
          );
          cacheBypassed = false;
        } catch {
          // Graceful fallback on QuotaExceededError or private/restricted browser storage
          cacheBypassed = true;
        }
      }

      return {
        id,
        bytes,
        sha256: actualSha,
        byteSize: bytes.byteLength,
        fromCache: false,
        cacheBypassed,
      };
    },
  };
}

const workerBaseUrl = envConfig.workerUrl || '';
const workerEnabled = typeof import.meta !== 'undefined' && import.meta.env?.VITE_IMAGES_ENABLED === 'true';

export const sqlDatasetClient = createSqlDatasetClient({
  auth,
  baseUrl: workerBaseUrl,
  enabled: workerEnabled,
  allowLoopback: envConfig.useEmulator,
});
