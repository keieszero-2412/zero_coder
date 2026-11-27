import { SOLE_ADMIN_UID } from '../../../src/utils/accessPolicy.js';

export const MAX_PDF_BYTES = 20 * 1024 * 1024; // Provisional 20 MiB limit pending staging memory telemetry.
export const PDF_STATUSES = new Set(['draft', 'published', 'deleting', 'archived']);
export const PDF_TERMS = new Set(['mid-term', 'final-term']);

const LECTURE_ID_RE = /^[a-z0-9][a-z0-9-]{2,63}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const OPERATION_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const UPDATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;

const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

function validateExpectedUpdateTime(raw) {
  if (typeof raw !== 'string' || !UPDATE_TIME_RE.test(raw) || Number.isNaN(Date.parse(raw))) {
    throw fail(400, 'expectedUpdateTime must be a valid RFC3339 UTC timestamp string.', {
      code: 'INVALID_EXPECTED_UPDATE_TIME',
    });
  }
  const [datePart, timePart] = raw.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm, ssRaw] = timePart.slice(0, -1).split(':');
  const ss = Number(ssRaw.split('.')[0]);
  const check = new Date(Date.UTC(y, m - 1, d, Number(hh), Number(mm), ss));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d ||
    check.getUTCHours() !== Number(hh) ||
    check.getUTCMinutes() !== Number(mm) ||
    check.getUTCSeconds() !== ss
  ) {
    throw fail(400, 'expectedUpdateTime must be a valid RFC3339 UTC timestamp string.', {
      code: 'INVALID_EXPECTED_UPDATE_TIME',
    });
  }
  return raw;
}

/**
 * Reads a request stream into a single Uint8Array without Blob duplication.
 * @param {Request} request
 * @returns {Promise<Uint8Array>}
 */
export async function readBoundedPdfBytes(request) {
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_PDF_BYTES)) {
    throw fail(413, 'PDF exceeds provisional 20 MiB limit.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw fail(400, 'PDF body is required.');
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PDF_BYTES) {
        await reader.cancel();
        throw fail(413, 'PDF exceeds provisional 20 MiB limit.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) throw fail(400, 'PDF body is empty.');
  if (declared && Number(declared) !== total) throw fail(400, 'PDF content-length mismatch.');

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  chunks.length = 0;
  return bytes;
}

/**
 * Validates PDF header, magic bytes (%PDF-), and SHA-256 digest using a single Uint8Array.
 * @param {Request} request
 * @param {Uint8Array} bytes
 * @returns {Promise<string>} lowercase hex SHA-256
 */
export async function validatePdfPayload(request, bytes) {
  const contentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/pdf') throw fail(400, 'Content-Type must be application/pdf.');

  const headerSlice = bytes.subarray(0, Math.min(bytes.byteLength, 1024));
  const headerText = new TextDecoder('latin1').decode(headerSlice);
  if (!headerText.includes('%PDF-')) throw fail(400, 'Invalid PDF magic header.');

  const expectedSha = (request.headers.get('x-pdf-sha256') || '').trim().toLowerCase();
  if (!SHA256_RE.test(expectedSha)) throw fail(400, 'X-PDF-SHA256 header is required.');

  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actualSha = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  if (actualSha !== expectedSha) throw fail(400, 'PDF SHA-256 checksum mismatch.');
  return actualSha;
}

export function validatePdfMetadataFields(parsed, { requireAll = false } = {}) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw fail(400, 'PDF metadata must be an object.');
  }

  const stripControl = (s, keepNewlines = false) => Array.from(String(s)).filter((ch) => {
    const code = ch.charCodeAt(0);
    return keepNewlines ? (code === 10 || code >= 32) : code >= 32;
  }).join('');

  const out = {};
  if (parsed.lectureId !== undefined) {
    const id = String(parsed.lectureId).trim();
    if (!LECTURE_ID_RE.test(id)) throw fail(400, 'Invalid lectureId format.');
    out.lectureId = id;
  }
  if (parsed.title !== undefined) {
    const title = stripControl(parsed.title, false).trim().slice(0, 160);
    if (!title) throw fail(400, 'Title cannot be empty.');
    out.title = title;
  } else if (requireAll) {
    throw fail(400, 'Title is required.');
  }
  if (parsed.description !== undefined) {
    out.description = stripControl(parsed.description, true).trim().slice(0, 1000);
  } else if (requireAll) {
    out.description = '';
  }
  if (parsed.term !== undefined) {
    if (!PDF_TERMS.has(parsed.term)) throw fail(400, 'Invalid term.');
    out.term = parsed.term;
  } else if (requireAll) {
    throw fail(400, 'Term is required (mid-term or final-term).');
  }
  if (parsed.chapter !== undefined) {
    const chapter = stripControl(parsed.chapter, false).trim().slice(0, 120);
    if (!chapter) throw fail(400, 'Chapter cannot be empty.');
    out.chapter = chapter;
  } else if (requireAll) {
    out.chapter = 'General';
  }
  if (parsed.order !== undefined) {
    const order = Number(parsed.order);
    if (!Number.isInteger(order) || order < 0 || order > 10000) throw fail(400, 'Invalid order.');
    out.order = order;
  } else if (requireAll) {
    out.order = 0;
  }
  if (parsed.status !== undefined) {
    if (!['draft', 'published', 'archived'].includes(parsed.status)) {
      throw fail(400, 'Invalid initial/target status.');
    }
    out.status = parsed.status;
  } else if (requireAll) {
    out.status = 'draft';
  }
  return out;
}

/**
 * Parses UTF-8 JSON metadata from X-PDF-Metadata header (raw JSON or base64url/base64 UTF-8).
 * @param {Request} request
 * @param {{ requireAll?: boolean }} options
 */
export function parsePdfMetadata(request, { requireAll = false } = {}) {
  const raw = request.headers.get('x-pdf-metadata');
  if (!raw) {
    if (requireAll) throw fail(400, 'X-PDF-Metadata header is required.');
    return {};
  }
  let parsed;
  try {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      parsed = JSON.parse(trimmed);
    } else {
      const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
      const bin = atob(padded);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    }
  } catch {
    throw fail(400, 'Invalid X-PDF-Metadata JSON.');
  }
  return validatePdfMetadataFields(parsed, { requireAll });
}

async function parseJsonMetadataPatch(request, lectureId) {
  const text = await request.text();
  if (!text || text.length > 65536) throw fail(400, 'Invalid JSON metadata body.');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw fail(400, 'Malformed JSON metadata body.');
  }
  const expectedUpdateTime = validateExpectedUpdateTime(parsed?.expectedUpdateTime);
  const patch = validatePdfMetadataFields(parsed, { requireAll: false });
  if (patch.lectureId && patch.lectureId !== lectureId) {
    throw fail(400, 'lectureId in body does not match route.');
  }
  delete patch.lectureId;
  if (Object.keys(patch).length === 0) {
    throw fail(400, 'At least one metadata field is required.');
  }
  return { patch, expectedUpdateTime };
}

function buildR2Key(lectureId, version, sha256, opToken) {
  const safeToken = String(opToken).replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 36);
  return `pdfs/v1/database-lectures/${lectureId}/v${version}-${sha256.slice(0, 16)}-${safeToken}.pdf`;
}

function sanitizeOperationId(request) {
  const op = (request.headers.get('x-operation-id') || '').trim();
  if (!op) return null;
  if (!OPERATION_ID_RE.test(op)) throw fail(400, 'Invalid X-Operation-Id header.');
  return op;
}

/**
 * Handles /v1/pdfs and /v1/pdfs/:lectureId routes for Database Lectures.
 */
export async function handlePdfRequest({ request, url, env, headers, json, claims, identity, repository }) {
  const isRoot = url.pathname === '/v1/pdfs';
  const reconcileMatch = url.pathname.match(/^\/v1\/pdfs\/([a-z0-9][a-z0-9-]{2,63})\/reconcile$/);
  const match = url.pathname.match(/^\/v1\/pdfs\/([a-z0-9][a-z0-9-]{2,63})$/);
  if (!isRoot && !match && !reconcileMatch) throw fail(400, 'Invalid PDF lecture identity.');

  const isSoleAdmin = identity.role === 'Admin' && claims.sub === SOLE_ADMIN_UID && identity.admin === true;

  if (reconcileMatch) {
    if (request.method !== 'POST') throw fail(405, 'Method is not supported.');
    if (!isSoleAdmin) throw fail(403, 'Administrator access is restricted to the sole project owner.');
    const lectureId = reconcileMatch[1];
    const lockToken = crypto.randomUUID();
    const locked = await repository.acquirePdfLock(lectureId, { lockToken });
    const candidates = Array.from(new Set((locked.orphanR2Keys || []).filter((k) => k && k !== locked.r2Key)));
    const cleanedKeys = [];
    const failedKeys = [];
    for (const key of candidates) {
      try {
        await env.PRIVATE_R2.delete(key);
        cleanedKeys.push(key);
      } catch {
        failedKeys.push(key);
      }
    }
    let updated = locked;
    const keysToClearFromOrphans = locked.r2Key ? [...cleanedKeys, locked.r2Key] : cleanedKeys;
    try {
      updated = await repository.clearPdfOrphans(lectureId, keysToClearFromOrphans, { releaseLockToken: lockToken });
    } catch (error) {
      await repository.releasePdfLock(lectureId, lockToken).catch(() => {});
      throw error;
    }
    if (failedKeys.length > 0) {
      throw fail(503, 'Orphan R2 cleanup incomplete; reconciliation still required.');
    }
    return json(updated || locked, 200);
  }

  if (isRoot) {
    if (request.method === 'GET' && url.searchParams.get('metadata') === '1') {
      if (!isSoleAdmin) throw fail(403, 'Administrator access is restricted to the sole project owner.');
      const lectures = typeof repository.listPdfsWithMeta === 'function'
        ? await repository.listPdfsWithMeta()
        : [];
      return json({ lectures }, 200);
    }
    if (request.method !== 'POST') throw fail(405, 'Method is not supported.');
    if (!isSoleAdmin) throw fail(403, 'Administrator access is restricted to the sole project owner.');

    const operationId = sanitizeOperationId(request);
    const meta = parsePdfMetadata(request, { requireAll: true });
    const lectureId = meta.lectureId || (operationId ? `lec-${operationId.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 48)}` : `lec-${crypto.randomUUID().slice(0, 12)}`);
    if (!LECTURE_ID_RE.test(lectureId)) throw fail(400, 'Invalid lectureId format.');

    if (operationId) {
      const existing = await repository.getPdf(lectureId);
      if (existing && existing.lastOperationId === operationId) {
        return json(existing, 200);
      }
    }

    const bytes = await readBoundedPdfBytes(request);
    const sha256 = await validatePdfPayload(request, bytes);
    const opOwnerId = operationId || crypto.randomUUID();
    const r2Key = buildR2Key(lectureId, 1, sha256, opOwnerId);

    const existingBeforePut = await repository.getPdf(lectureId);
    if (existingBeforePut) throw fail(409, 'PDF lecture already exists.');

    const putResult = await env.PRIVATE_R2.put(r2Key, bytes, {
      onlyIf: new Headers({ 'If-None-Match': '*' }),
      httpMetadata: { contentType: 'application/pdf' },
      customMetadata: { lectureId, version: '1', sha256, operationId: opOwnerId, updatedBy: SOLE_ADMIN_UID },
    });
    if (!putResult) throw fail(409, 'PDF lecture upload conflict; retry operation.');

    const head = await env.PRIVATE_R2.head(r2Key);
    if (!head || head.size !== bytes.byteLength || head.customMetadata?.sha256 !== sha256 || head.customMetadata?.operationId !== opOwnerId) {
      await env.PRIVATE_R2.delete(r2Key).catch(() => {});
      throw fail(503, 'R2 verification failed after upload.');
    }

    const now = Date.now();
    const record = {
      lectureId,
      title: meta.title,
      description: meta.description,
      term: meta.term,
      chapter: meta.chapter,
      order: meta.order,
      status: meta.status,
      r2Key,
      previousR2Key: null,
      version: 1,
      sha256,
      byteSize: bytes.byteLength,
      mimeType: 'application/pdf',
      lockToken: null,
      lockExpiresAt: null,
      reconcileRequired: false,
      orphanR2Keys: [],
      lastOperationId: operationId,
      updatedBy: SOLE_ADMIN_UID,
      createdAt: now,
      updatedAt: now,
    };

    try {
      const created = await repository.createPdf(record);
      return json(created || record, 201);
    } catch (error) {
      const committedDoc = await repository.getPdf(lectureId).catch(() => null);
      if (committedDoc?.r2Key === r2Key) {
        return json(committedDoc, 201);
      }
      try {
        await env.PRIVATE_R2.delete(r2Key);
      } catch {
        throw fail(503, 'PDF upload failed during compensation; reconciliation required.');
      }
      throw error;
    }
  }

  const lectureId = match[1];

  if (request.method === 'GET') {
    if (url.searchParams.get('metadata') === '1') {
      if (!isSoleAdmin) throw fail(403, 'Administrator access is restricted to the sole project owner.');
      const withMeta = typeof repository.getPdfWithMeta === 'function'
        ? await repository.getPdfWithMeta(lectureId)
        : null;
      const doc = withMeta ? { ...withMeta.data, updateTime: withMeta.updateTime } : await repository.getPdf(lectureId);
      if (!doc || doc.status === 'deleting') {
        throw fail(404, 'PDF lecture is unavailable.');
      }
      return json(doc, 200);
    }
    const doc = await repository.getPdf(lectureId);
    if (!doc || doc.status === 'deleting' || (!isSoleAdmin && doc.status !== 'published')) {
      throw fail(404, 'PDF lecture is unavailable.');
    }
    const object = await env.PRIVATE_R2.get(doc.r2Key);
    if (!object || object.size !== doc.byteSize || (object.customMetadata?.sha256 && object.customMetadata.sha256 !== doc.sha256)) {
      throw fail(409, 'PDF lecture requires integrity recovery.');
    }
    return new Response(object.body, {
      headers: {
        ...headers,
        'Content-Type': 'application/pdf',
        'Content-Length': String(doc.byteSize),
        'X-PDF-SHA256': doc.sha256,
        'X-PDF-Version': String(doc.version || 1),
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(`${lectureId}-v${doc.version}.pdf`)}`,
      },
    });
  }

  if (request.method === 'PUT') {
    if (!isSoleAdmin) throw fail(403, 'Administrator access is restricted to the sole project owner.');
    const operationId = sanitizeOperationId(request);
    if (operationId) {
      const existing = await repository.getPdf(lectureId);
      if (existing && existing.lastOperationId === operationId) {
        return json(existing, 200);
      }
    }

    const reqContentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (reqContentType === 'application/json') {
      const { patch, expectedUpdateTime } = await parseJsonMetadataPatch(request, lectureId);
      const lockToken = crypto.randomUUID();
      await repository.acquirePdfLock(lectureId, { lockToken, expectedUpdateTime });
      try {
        const updated = await repository.commitPdfMetadata(lectureId, {
          lockToken,
          metadataPatch: patch,
          operationId,
        });
        return json(updated, 200);
      } catch (error) {
        await repository.releasePdfLock(lectureId, lockToken).catch(() => {});
        throw error;
      }
    }

    const patch = parsePdfMetadata(request, { requireAll: false });
    const bytes = await readBoundedPdfBytes(request);
    const sha256 = await validatePdfPayload(request, bytes);
    const lockToken = crypto.randomUUID();

    const locked = await repository.acquirePdfLock(lectureId, { lockToken });
    const nextVersion = locked.version + 1;
    const newR2Key = buildR2Key(lectureId, nextVersion, sha256, lockToken);
    let committed = false;
    let uploadedByThisOp = false;

    try {
      const putResult = await env.PRIVATE_R2.put(newR2Key, bytes, {
        onlyIf: new Headers({ 'If-None-Match': '*' }),
        httpMetadata: { contentType: 'application/pdf' },
        customMetadata: { lectureId, version: String(nextVersion), sha256, operationId: lockToken, updatedBy: SOLE_ADMIN_UID },
      });
      if (!putResult) throw fail(409, 'Replacement R2 object conflict; retry operation.');
      uploadedByThisOp = true;

      const head = await env.PRIVATE_R2.head(newR2Key);
      if (!head || head.size !== bytes.byteLength || head.customMetadata?.sha256 !== sha256 || head.customMetadata?.operationId !== lockToken) {
        throw fail(409, 'Replacement R2 ownership conflict.');
      }

      const updated = await repository.commitPdfReplace(lectureId, {
        lockToken,
        expectedVersion: locked.version,
        newR2Key,
        sha256,
        byteSize: bytes.byteLength,
        metadataPatch: patch,
        operationId,
      });
      committed = true;

      if (locked.r2Key && locked.r2Key !== newR2Key) {
        try {
          await env.PRIVATE_R2.delete(locked.r2Key);
          await repository.clearPdfOrphans(lectureId, [locked.r2Key]);
          updated.orphanR2Keys = (updated.orphanR2Keys || []).filter((k) => k !== locked.r2Key);
          updated.reconcileRequired = updated.orphanR2Keys.length > 0;
        } catch {
          // Commit succeeded; oldKey remains tracked in orphanR2Keys for reconciliation.
        }
      }

      return json(updated, 200);
    } catch (error) {
      if (!committed) {
        if (uploadedByThisOp) {
          await env.PRIVATE_R2.delete(newR2Key).catch(() => {});
        }
        await repository.releasePdfLock(lectureId, lockToken).catch(() => {});
      }
      throw error;
    }
  }

  if (request.method === 'DELETE') {
    if (!isSoleAdmin) throw fail(403, 'Administrator access is restricted to the sole project owner.');
    const lockToken = crypto.randomUUID();
    const { keysToDelete } = await repository.startPdfDelete(lectureId, { lockToken });

    const failedKeys = [];
    for (const key of keysToDelete) {
      try {
        await env.PRIVATE_R2.delete(key);
      } catch {
        failedKeys.push(key);
      }
    }

    if (failedKeys.length > 0) {
      await repository.markPdfDeleteReconcile(lectureId, { lockToken, failedKeys }).catch(() => {});
      throw fail(503, 'R2 cleanup incomplete; lecture marked deleting for reconciliation.');
    }

    await repository.finishPdfDelete(lectureId, { lockToken });
    return json({ lectureId, deleted: true }, 200);
  }

  throw fail(405, 'Method is not supported.');
}

