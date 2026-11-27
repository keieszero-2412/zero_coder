import { SOLE_ADMIN_UID } from '../../src/utils/accessPolicy.js';
const { createImageWorker } = await import('../../workers/images/src/index.js');

export function createPdfWorkerFixture() {
  const docs = new Map();
  const objects = new Map();
  let updateSeq = 1;
  const nextUpdateTime = () => `2026-11-26T00:00:${String(updateSeq++).padStart(2, '0')}.123456Z`;

  const repository = {
    authorize: async (claims) => ({
      ...claims,
      role: claims.sub === SOLE_ADMIN_UID && claims.admin === true ? 'Admin' : claims.sub === 'red-user' ? 'Unauthorized' : 'User',
      admin: claims.sub === SOLE_ADMIN_UID && claims.admin === true,
    }),
    getPdf: async (lectureId) => docs.get(lectureId) ? structuredClone(docs.get(lectureId)) : null,
    getPdfWithMeta: async (lectureId) => {
      const doc = docs.get(lectureId);
      return doc ? { data: structuredClone(doc), updateTime: doc.updateTime } : null;
    },
    listPdfsWithMeta: async () => Array.from(docs.values()).map((d) => structuredClone(d)),
    createPdf: async (record) => {
      if (docs.has(record.lectureId)) throw Object.assign(new Error('PDF lecture already exists.'), { status: 409 });
      const created = { ...structuredClone(record), updateTime: nextUpdateTime() };
      docs.set(record.lectureId, created);
      return structuredClone(created);
    },
    acquirePdfLock: async (lectureId, { lockToken, ttlMs = 60000, expectedUpdateTime } = {}) => {
      const doc = docs.get(lectureId);
      if (!doc) throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
      if (doc.status === 'deleting') throw Object.assign(new Error('PDF lecture is currently being deleted.'), { status: 409 });
      if (doc.lockToken && doc.lockExpiresAt > Date.now()) throw Object.assign(new Error('PDF lecture is locked.'), { status: 409 });
      if (expectedUpdateTime !== undefined && doc.updateTime !== expectedUpdateTime) {
        throw Object.assign(new Error('PDF lecture metadata was modified by another session. Reload and retry.'), {
          status: 409,
          code: 'STALE_UPDATE_TIME',
          currentUpdateTime: doc.updateTime,
        });
      }
      docs.set(lectureId, { ...doc, lockToken, lockExpiresAt: Date.now() + ttlMs, updateTime: nextUpdateTime() });
      return structuredClone(doc);
    },
    commitPdfReplace: async (lectureId, { lockToken, expectedVersion, newR2Key, sha256, byteSize, metadataPatch = {}, operationId = null }) => {
      const doc = docs.get(lectureId);
      if (!doc) throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
      if (doc.lockToken !== lockToken || doc.version !== expectedVersion) throw Object.assign(new Error('Conflict.'), { status: 409 });
      const oldKey = doc.r2Key;
      const orphanR2Keys = Array.from(new Set([...(doc.orphanR2Keys || []), oldKey].filter(Boolean)));
      const next = { ...doc, ...metadataPatch, lectureId, version: expectedVersion + 1, r2Key: newR2Key, previousR2Key: oldKey, sha256, byteSize, mimeType: 'application/pdf', lockToken: null, lockExpiresAt: null, orphanR2Keys, reconcileRequired: orphanR2Keys.length > 0, lastOperationId: operationId, updatedBy: SOLE_ADMIN_UID, updatedAt: Date.now(), updateTime: nextUpdateTime() };
      docs.set(lectureId, next);
      return structuredClone(next);
    },
    commitPdfMetadata: async (lectureId, { lockToken, metadataPatch = {}, operationId = null }) => {
      const doc = docs.get(lectureId);
      if (!doc) throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
      if (doc.status === 'deleting') throw Object.assign(new Error('Deleting'), { status: 409 });
      if (doc.lockToken !== lockToken) throw Object.assign(new Error('Lock mismatch'), { status: 409 });
      const next = { ...doc, ...metadataPatch, lectureId, lockToken: null, lockExpiresAt: null, lastOperationId: operationId, updatedBy: SOLE_ADMIN_UID, updatedAt: Date.now(), updateTime: nextUpdateTime() };
      docs.set(lectureId, next);
      return structuredClone(next);
    },
    releasePdfLock: async (lectureId, lockToken) => {
      const doc = docs.get(lectureId);
      if (!doc || doc.lockToken !== lockToken) return false;
      docs.set(lectureId, { ...doc, lockToken: null, lockExpiresAt: null });
      return true;
    },
    clearPdfOrphans: async (lectureId, cleanedKeys) => {
      const doc = docs.get(lectureId);
      if (!doc) return false;
      const set = new Set(cleanedKeys);
      const remaining = (doc.orphanR2Keys || []).filter((k) => !set.has(k));
      docs.set(lectureId, { ...doc, orphanR2Keys: remaining, reconcileRequired: remaining.length > 0 });
      return true;
    },
    startPdfDelete: async (lectureId, { lockToken, ttlMs = 60000 }) => {
      const doc = docs.get(lectureId);
      if (!doc) throw Object.assign(new Error('PDF lecture is unavailable.'), { status: 404 });
      if (doc.lockToken && doc.lockExpiresAt > Date.now()) throw Object.assign(new Error('Locked.'), { status: 409 });
      const keysToDelete = Array.from(new Set([doc.r2Key, doc.previousR2Key, ...(doc.orphanR2Keys || [])].filter(Boolean)));
      docs.set(lectureId, { ...doc, status: 'deleting', lockToken, lockExpiresAt: Date.now() + ttlMs });
      return { doc: structuredClone(doc), keysToDelete };
    },
    markPdfDeleteReconcile: async (lectureId, { lockToken, failedKeys }) => {
      const doc = docs.get(lectureId);
      if (!doc || doc.lockToken !== lockToken) return false;
      docs.set(lectureId, { ...doc, status: 'deleting', orphanR2Keys: failedKeys, reconcileRequired: true, lockToken: null, lockExpiresAt: null });
      return true;
    },
    finishPdfDelete: async (lectureId, { lockToken }) => {
      const doc = docs.get(lectureId);
      if (!doc) return true;
      if (doc.lockToken !== lockToken) throw Object.assign(new Error('Lock lost.'), { status: 409 });
      docs.delete(lectureId);
      return true;
    },
  };

  const bucket = {
    head: async (key) => {
      const o = objects.get(key);
      return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata } : null;
    },
    put: async (key, data, options) => {
      const bytes = new Uint8Array(data);
      objects.set(key, { bytes, customMetadata: options?.customMetadata || {} });
      return { size: bytes.byteLength };
    },
    get: async (key) => {
      const o = objects.get(key);
      return o ? { size: o.bytes.byteLength, customMetadata: o.customMetadata, body: new Blob([o.bytes]).stream() } : null;
    },
    delete: async (key) => objects.delete(key),
  };

  const worker = createImageWorker({
    verifyToken: async (token) => {
      if (token === 'admin') return { sub: SOLE_ADMIN_UID, admin: true, auth_time: 100 };
      if (token === 'member') return { sub: 'member-1', admin: false, auth_time: 100 };
      if (token === 'red') return { sub: 'red-user', admin: false, auth_time: 100 };
      throw new Error('Invalid token');
    },
    makeRepository: () => repository,
  });

  const env = { IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'zerocoder-staging', ALLOWED_ORIGINS: 'http://localhost:5173', PRIVATE_R2: bucket };
  const call = (path = '', options = {}) => worker.fetch(new Request(`https://worker.example/v1/pdfs${path}`, {
    ...options,
    headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer admin', ...options.headers },
  }), env);

  return { docs, objects, call, repository, bucket };
}
