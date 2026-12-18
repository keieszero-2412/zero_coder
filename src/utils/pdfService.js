import { auth, envConfig } from '../config/firebase.js';
import { LECTURE_ID_PATTERN } from './databaseLectures.js';
import { getDefaultPdfCacheLifecycle } from './pdfCacheLifecycle.js';

export const MAX_PDF_BYTES = 20 * 1024 * 1024; // Provisional 20 MiB limit per Contract v4.0.
export const DEFAULT_PDF_IDLE_TIMEOUT_MS = 30000;
const OPERATION_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

function createStallError(idleTimeoutMs) {
  const secs = Math.max(1, Math.round(idleTimeoutMs / 1000));
  return Object.assign(
    new Error(`PDF download stalled for ${secs}s without receiving data. Please retry.`),
    { code: 'DOWNLOAD_STALLED' }
  );
}

async function readStreamWithIdleTimeout(response, { idleTimeoutMs, idleController, onProgress } = {}) {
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
      const err = createStallError(idleTimeoutMs);
      idleController?.abort(err);
      reader.cancel(err).catch(() => {});
    }, idleTimeoutMs);
  };

  armTimer();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (stalled) throw createStallError(idleTimeoutMs);
      if (done) break;
      if (value?.byteLength > 0) {
        armTimer();
        chunks.push(value);
        loadedBytes += value.byteLength;
        onProgress?.({ stage: 'downloading', loadedBytes, totalBytes });
      }
    }
    if (stalled) throw createStallError(idleTimeoutMs);
  } catch (err) {
    if (stalled) throw createStallError(idleTimeoutMs);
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

function validateBaseUrl(baseUrl, allowLoopback) {
  if (!baseUrl) return '';
  const parsed = new URL(baseUrl);
  const isLoopback = allowLoopback && parsed.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLoopback) {
    throw new Error('PDF API requires HTTPS (or an explicit local loopback endpoint).');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Invalid PDF API URL.');
  }
  return baseUrl.replace(/\/$/, '');
}

/**
 * Encodes UTF-8 JSON metadata as base64url for X-PDF-Metadata header transport.
 */
export function encodePdfMetadataHeader(metadata = {}) {
  const jsonText = JSON.stringify(metadata);
  const utf8 = new TextEncoder().encode(jsonText);
  let binary = '';
  for (let i = 0; i < utf8.length; i++) {
    binary += String.fromCharCode(utf8[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function createOperationId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Reads a File/Blob/Uint8Array once, verifies %PDF- magic header and provisional size cap,
 * and computes SHA-256 hex digest.
 */
export async function preparePdfPayload(fileOrBytes) {
  if (!fileOrBytes) throw new Error('Please select a PDF file.');
  let bytes;
  if (fileOrBytes instanceof Uint8Array) {
    bytes = fileOrBytes;
  } else if (typeof fileOrBytes.arrayBuffer === 'function') {
    bytes = new Uint8Array(await fileOrBytes.arrayBuffer());
  } else {
    throw new Error('Unsupported PDF input.');
  }

  if (bytes.byteLength === 0) throw new Error('PDF file is empty.');
  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new Error(`PDF exceeds the provisional ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MiB limit.`);
  }

  const headerSlice = bytes.subarray(0, Math.min(bytes.byteLength, 1024));
  const headerText = new TextDecoder('latin1').decode(headerSlice);
  if (!headerText.includes('%PDF-')) {
    throw new Error('Selected file is not a valid PDF (%PDF- header missing).');
  }

  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { bytes, sha256, byteSize: bytes.byteLength };
}

function buildApiError(status, serverMessage, errJson = null) {
  let message = serverMessage || 'PDF operation failed.';
  let code = typeof errJson?.code === 'string' && errJson.code ? errJson.code : 'PDF_ERROR';
  const currentUpdateTime = typeof errJson?.currentUpdateTime === 'string' ? errJson.currentUpdateTime : null;
  if (status === 409) {
    if (code === 'PDF_ERROR') code = 'CONFLICT_409';
    message = serverMessage || 'Conflict (409): Another update or lock is active. Refresh and retry.';
  } else if (status === 503) {
    code = 'RECONCILE_503';
    message = serverMessage || 'Service unavailable (503): R2 cleanup or reconciliation is incomplete. Retry to complete cleanup.';
  } else if (status === 401) {
    code = 'UNAUTHORIZED_401';
  } else if (status === 403) {
    code = 'FORBIDDEN_403';
  } else if (status === 400 && code === 'PDF_ERROR') {
    code = 'BAD_REQUEST_400';
  }
  return Object.assign(new Error(message), { status, code, ...(currentUpdateTime ? { currentUpdateTime } : {}) });
}

export function createPdfApi({
  auth: authInstance,
  baseUrl = '',
  enabled = false,
  fetcher = (...args) => globalThis.fetch(...args),
  allowLoopback = false,
  idleTimeoutMs = DEFAULT_PDF_IDLE_TIMEOUT_MS,
  cacheLifecycle = null,
} = {}) {
  const root = validateBaseUrl(baseUrl, allowLoopback);

  const ensureUid = () => {
    const uid = authInstance?.currentUser?.uid;
    if (!uid) throw new Error('Sign in to access PDF services.');
    return uid;
  };
  const checkAccountUnchanged = (uid) => {
    if (authInstance?.currentUser?.uid !== uid) {
      throw new Error('Account changed during operation. Please retry.');
    }
  };

  async function sendRequest(path, { method = 'GET', body, headers = {}, onProgress, stageLabel, signal = null } = {}) {
    const uid = ensureUid();
    if (!enabled || !root) {
      throw new Error('PDF Worker API is not configured (VITE_IMAGES_WORKER_URL / VITE_IMAGES_ENABLED).');
    }
    const token = await authInstance.currentUser.getIdToken();
    checkAccountUnchanged(uid);
    onProgress?.({ stage: 'uploading', message: stageLabel || 'Sending request to Worker...' });

    const response = await fetcher(`${root}${path}`, {
      method,
      body,
      headers: { Authorization: `Bearer ${token}`, ...headers },
      signal: signal || AbortSignal.timeout(60000),
      redirect: 'error',
    });
    checkAccountUnchanged(uid);

    if (!response.ok) {
      let serverMessage = '';
      let errJson = null;
      try {
        errJson = await response.json();
        serverMessage = errJson?.error || '';
      } catch {
        // Non-JSON gateway error
      }
      throw buildApiError(response.status, serverMessage, errJson);
    }
    return response;
  }

  return {
    isConfigured() {
      return Boolean(enabled && root);
    },

    async uploadPdf({ file, metadata = {}, operationId = createOperationId(), onProgress } = {}) {
      if (!OPERATION_ID_RE.test(operationId)) throw new Error('Invalid operationId.');
      onProgress?.({ stage: 'preparing', message: 'Validating PDF and computing SHA-256...' });
      const { bytes, sha256 } = await preparePdfPayload(file);
      const response = await sendRequest('/v1/pdfs', {
        method: 'POST',
        body: bytes,
        headers: {
          'Content-Type': 'application/pdf',
          'X-PDF-SHA256': sha256,
          'X-PDF-Metadata': encodePdfMetadataHeader(metadata),
          'X-Operation-Id': operationId,
        },
        onProgress,
        stageLabel: 'Uploading PDF to R2 and committing Firestore metadata...',
      });
      const result = await response.json();
      onProgress?.({ stage: 'done', message: 'Upload complete.' });
      return result;
    },

    async replacePdf(lectureId, { file, metadata = {}, operationId = createOperationId(), onProgress } = {}) {
      if (typeof lectureId !== 'string' || !LECTURE_ID_PATTERN.test(lectureId)) {
        throw new Error('Invalid lectureId.');
      }
      if (!OPERATION_ID_RE.test(operationId)) throw new Error('Invalid operationId.');
      onProgress?.({ stage: 'preparing', message: 'Validating replacement PDF and computing SHA-256...' });
      const { bytes, sha256 } = await preparePdfPayload(file);
      const response = await sendRequest(`/v1/pdfs/${lectureId}`, {
        method: 'PUT',
        body: bytes,
        headers: {
          'Content-Type': 'application/pdf',
          'X-PDF-SHA256': sha256,
          'X-PDF-Metadata': encodePdfMetadataHeader(metadata),
          'X-Operation-Id': operationId,
        },
        onProgress,
        stageLabel: 'Replacing PDF in R2 and updating Firestore version...',
      });
      const result = await response.json();
      onProgress?.({ stage: 'done', message: 'Replacement complete.' });
      return result;
    },

    async listPdfMetadata({ onProgress } = {}) {
      const response = await sendRequest('/v1/pdfs?metadata=1', {
        method: 'GET',
        onProgress,
        stageLabel: 'Loading PDF metadata from Worker...',
      });
      const result = await response.json();
      return Array.isArray(result?.lectures) ? result.lectures : [];
    },

    async getPdfMetadata(lectureId, { onProgress } = {}) {
      if (typeof lectureId !== 'string' || !LECTURE_ID_PATTERN.test(lectureId)) {
        throw new Error('Invalid lectureId.');
      }
      const response = await sendRequest(`/v1/pdfs/${lectureId}?metadata=1`, {
        method: 'GET',
        onProgress,
        stageLabel: 'Loading lecture metadata from Worker...',
      });
      return await response.json();
    },

    async updatePdfMetadata(lectureId, { metadata = {}, expectedUpdateTime, operationId = createOperationId(), onProgress } = {}) {
      if (typeof lectureId !== 'string' || !LECTURE_ID_PATTERN.test(lectureId)) {
        throw new Error('Invalid lectureId.');
      }
      if (!OPERATION_ID_RE.test(operationId)) throw new Error('Invalid operationId.');
      if (!metadata || typeof metadata !== 'object' || Object.keys(metadata).length === 0) {
        throw new Error('At least one metadata field is required.');
      }
      if (typeof expectedUpdateTime !== 'string' || !expectedUpdateTime.trim()) {
        throw new Error('expectedUpdateTime is required to update lecture metadata.');
      }
      const response = await sendRequest(`/v1/pdfs/${lectureId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...metadata, expectedUpdateTime }),
        headers: {
          'Content-Type': 'application/json',
          'X-Operation-Id': operationId,
        },
        onProgress,
        stageLabel: 'Updating lecture metadata in Firestore...',
      });
      const result = await response.json();
      onProgress?.({ stage: 'done', message: 'Metadata updated.' });
      return result;
    },

    async reconcilePdf(lectureId, { onProgress } = {}) {
      if (typeof lectureId !== 'string' || !LECTURE_ID_PATTERN.test(lectureId)) {
        throw new Error('Invalid lectureId.');
      }
      const response = await sendRequest(`/v1/pdfs/${lectureId}/reconcile`, {
        method: 'POST',
        onProgress,
        stageLabel: 'Reconciling orphan R2 objects...',
      });
      const result = await response.json();
      onProgress?.({ stage: 'done', message: 'Orphan R2 reconciliation complete.' });
      return result;
    },

    async deletePdf(lectureId, { onProgress } = {}) {
      if (typeof lectureId !== 'string' || !LECTURE_ID_PATTERN.test(lectureId)) {
        throw new Error('Invalid lectureId.');
      }
      const response = await sendRequest(`/v1/pdfs/${lectureId}`, {
        method: 'DELETE',
        onProgress,
        stageLabel: 'Deleting R2 objects and Firestore lecture metadata...',
      });
      const result = await response.json();
      onProgress?.({ stage: 'done', message: 'Lecture deleted.' });
      return result;
    },

    async downloadPdf(
      lectureId,
      { onProgress, expectedSha256 = '', expectedVersion = null, signal: externalSignal = null, idleTimeoutMs: overrideIdleMs } = {}
    ) {
      if (typeof lectureId !== 'string' || !LECTURE_ID_PATTERN.test(lectureId)) {
        throw new Error('Invalid lectureId.');
      }

      if (cacheLifecycle && expectedSha256) {
        const cached = await cacheLifecycle.getCachedLecturePdf({ lectureId, expectedSha256 });
        if (cached?.bytes) {
          onProgress?.({
            stage: 'done',
            message: 'Loaded from cache.',
            loadedBytes: cached.bytes.byteLength,
            totalBytes: cached.bytes.byteLength,
            fromCache: true,
          });
          return {
            bytes: cached.bytes,
            lectureId,
            version: expectedVersion || 1,
            reportedVersion: expectedVersion || null,
            sha256: cached.sha256,
            fromCache: true,
          };
        }
      }

      const authCtx = cacheLifecycle?.getPdfCacheContext?.() || null;
      const effectiveIdleMs = Number.isFinite(overrideIdleMs) && overrideIdleMs > 0 ? overrideIdleMs : idleTimeoutMs;
      const idleController = new AbortController();
      let connectStalled = false;
      const connectTimer = setTimeout(() => {
        connectStalled = true;
        idleController.abort(createStallError(effectiveIdleMs));
      }, effectiveIdleMs);

      const combinedSignal = externalSignal
        ? AbortSignal.any([externalSignal, idleController.signal])
        : idleController.signal;

      let response;
      try {
        response = await sendRequest(`/v1/pdfs/${lectureId}`, {
          method: 'GET',
          onProgress,
          stageLabel: 'Downloading PDF...',
          signal: combinedSignal,
        });
      } catch (err) {
        if (connectStalled) throw createStallError(effectiveIdleMs);
        throw err;
      } finally {
        clearTimeout(connectTimer);
      }

      const bytes = await readStreamWithIdleTimeout(response, {
        idleTimeoutMs: effectiveIdleMs,
        idleController,
        onProgress,
      });
      if (bytes.byteLength === 0) {
        throw new Error('Downloaded PDF is empty.');
      }
      if (authCtx) {
        const liveCtx = cacheLifecycle.getPdfCacheContext();
        if (!liveCtx.settled || liveCtx.uid !== authCtx.uid || liveCtx.generation !== authCtx.generation) {
          throw new Error('Account changed during PDF download. Please retry.');
        }
      }

      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      const actualSha = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      const headerSha = (response.headers?.get?.('x-pdf-sha256') || '').trim().toLowerCase();
      if (headerSha && actualSha !== headerSha) {
        throw new Error('Downloaded PDF integrity check failed.');
      }

      if (cacheLifecycle && authCtx) {
        const cacheRes = await cacheLifecycle.putCachedLecturePdf({
          lectureId,
          sha256: actualSha,
          bytes,
          uid: authCtx.uid,
          generation: authCtx.generation,
        });
        if (cacheRes?.aborted) {
          throw new Error('Account changed during PDF download. Please retry.');
        }
      }

      onProgress?.({ stage: 'done', message: 'Download complete.', loadedBytes: bytes.byteLength, totalBytes: bytes.byteLength });
      const rawVersion = response.headers?.get?.('x-pdf-version');
      const parsedVersion = rawVersion !== null && rawVersion !== undefined && rawVersion !== '' ? Number(rawVersion) : null;
      const hasValidVersion = parsedVersion !== null && Number.isFinite(parsedVersion) && parsedVersion >= 1;
      return {
        bytes,
        lectureId,
        version: hasValidVersion ? parsedVersion : 1,
        reportedVersion: hasValidVersion ? parsedVersion : null,
        sha256: actualSha,
        fromCache: false,
      };
    },
  };
}

const baseUrl = envConfig.workerUrl || '';
const enabled = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_IMAGES_ENABLED === 'true');
const allowLoopback = envConfig.useEmulator;

export const pdfApi = createPdfApi({
  auth,
  baseUrl,
  enabled,
  allowLoopback,
  cacheLifecycle: getDefaultPdfCacheLifecycle(),
});

export function isPdfApiConfigured() {
  return pdfApi.isConfigured();
}

