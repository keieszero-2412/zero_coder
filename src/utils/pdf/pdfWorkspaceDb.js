import { PDF_LIMITS } from './pdfConfig.js';

export const PDF_WORKSPACE_DB_NAME = 'zerocoder-pdf-workspace';
export const PDF_WORKSPACE_DB_VERSION = 3;
export const PDF_WORKSPACE_STORE = 'workspaces';
export const PDF_WORKSPACE_SCHEMA_VERSION = 3;
export const PDF_SYNC_CHANNEL = 'zerocoder_pdf_sync';

export function makeWorkspaceKey(userId, documentId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new Error('Invalid userId.');
  }
  if (typeof documentId !== 'string' || !documentId.trim()) {
    throw new Error('Invalid documentId.');
  }
  return [userId, documentId];
}

export function normalizeWorkspacePages(savedPages, numPages = 0) {
  const count = Number.isInteger(numPages) && numPages > 0 ? numPages : 0;
  const result = [];
  const seenSource = new Set();
  const seenIds = new Set();

  if (Array.isArray(savedPages)) {
    for (const item of savedPages) {
      if (!item || typeof item !== 'object' || typeof item.pageId !== 'string' || !item.pageId) continue;
      if (seenIds.has(item.pageId)) continue;
      if (item.kind === 'blank') {
        seenIds.add(item.pageId);
        result.push({
          pageId: item.pageId,
          kind: 'blank',
          hidden: Boolean(item.hidden)
        });
      } else if (item.kind === 'source' && Number.isInteger(item.sourcePageIndex) && item.sourcePageIndex >= 1 && (count === 0 || item.sourcePageIndex <= count)) {
        seenIds.add(item.pageId);
        seenSource.add(item.sourcePageIndex);
        result.push({
          pageId: item.pageId,
          kind: 'source',
          sourcePageIndex: item.sourcePageIndex,
          hidden: Boolean(item.hidden)
        });
      }
    }
  }

  for (let i = 1; i <= count; i += 1) {
    if (!seenSource.has(i)) {
      const pageId = `orig-${i}`;
      if (!seenIds.has(pageId)) {
        seenIds.add(pageId);
        result.push({
          pageId,
          kind: 'source',
          sourcePageIndex: i,
          hidden: false
        });
      }
    }
  }

  return result;
}

export function backfillAnnotationsPageId(annotations = []) {
  if (!Array.isArray(annotations)) return [];
  return annotations.map((ann) => {
    if (!ann || typeof ann !== 'object') return ann;
    if (typeof ann.pageId === 'string' && ann.pageId) return ann;
    const pageNum = Number.isInteger(ann.pageNumber) && ann.pageNumber >= 1 ? ann.pageNumber : 1;
    return { ...ann, pageId: `orig-${pageNum}` };
  });
}

export async function computePdfSha256(bytes) {
  if (!bytes || !bytes.byteLength || typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Pure schema migration step for IndexedDB `onupgradeneeded` (never deletes existing stores/data).
 */
export function migrateWorkspaceDb(db, oldVersion, transaction) {
  if (!db.objectStoreNames.contains(PDF_WORKSPACE_STORE)) {
    db.createObjectStore(PDF_WORKSPACE_STORE, { keyPath: ['userId', 'documentId'] });
  }
  if (oldVersion > 0 && oldVersion < 3 && transaction) {
    const store = transaction.objectStore(PDF_WORKSPACE_STORE);
    const req = store.openCursor();
    req.onsuccess = (event) => {
      const cursor = event.target.result;
      if (!cursor) return;
      const val = cursor.value;
      if (val && typeof val === 'object' && (!val.schemaVersion || val.schemaVersion < 3)) {
        cursor.update({
          ...val,
          schemaVersion: PDF_WORKSPACE_SCHEMA_VERSION,
          revision: Number.isInteger(val.revision) && val.revision >= 1 ? val.revision : 1,
          annotations: backfillAnnotationsPageId(val.annotations),
          pages: Array.isArray(val.pages) ? val.pages : null
        });
      }
      cursor.continue();
    };
  }
}

export function openWorkspaceDb({ onBlocked, onVersionChange } = {}) {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Browser does not support IndexedDB.'));
  }

  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PDF_WORKSPACE_DB_NAME, PDF_WORKSPACE_DB_VERSION);

    req.onupgradeneeded = (event) => {
      try {
        migrateWorkspaceDb(req.result, event.oldVersion, req.transaction);
      } catch (err) {
        req.transaction?.abort();
        reject(err);
      }
    };

    req.onblocked = () => {
      onBlocked?.();
      reject(new Error('IndexedDB is blocked by another tab.'));
    };

    req.onerror = () => {
      reject(req.error || new Error('Unable to open IndexedDB for PDF Workspace.'));
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        onVersionChange?.();
      };
      resolve(db);
    };
  });
}

export async function loadWorkspaceRecord({ context, currentBaselineFingerprint, dbFactory = openWorkspaceDb }) {
  const key = makeWorkspaceKey(context.userId, context.documentId);
  const db = await dbFactory();

  try {
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(PDF_WORKSPACE_STORE, 'readonly');
      const store = tx.objectStore(PDF_WORKSPACE_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('Lỗi đọc workspace từ IndexedDB.'));
    });

    if (!currentBaselineFingerprint) {
      return { status: 'baseline_unverified', record };
    }
    if (record?.baselineFingerprint && record.baselineFingerprint !== currentBaselineFingerprint) {
      return { status: 'baseline_mismatch', record };
    }
    return { status: 'ok', record };
  } finally {
    db.close();
  }
}

export async function saveWorkspaceWithRevision({
  context,
  annotations,
  pages = null,
  baselineFingerprint,
  expectedRevision,
  tabId = 'tab',
  dbFactory = openWorkspaceDb
}) {
  const key = makeWorkspaceKey(context.userId, context.documentId);
  const serializedSize = new TextEncoder().encode(JSON.stringify({ annotations: annotations || [], pages: pages || null })).byteLength;
  if (serializedSize > PDF_LIMITS.MAX_WORKSPACE_BYTES) {
    throw Object.assign(new Error('Workspace size exceeds the 20 MiB limit.'), { code: 'WORKSPACE_TOO_LARGE' });
  }

  const db = await dbFactory();
  try {
    const savedRecord = await new Promise((resolve, reject) => {
      const tx = db.transaction(PDF_WORKSPACE_STORE, 'readwrite');
      const store = tx.objectStore(PDF_WORKSPACE_STORE);
      const getReq = store.get(key);

      getReq.onerror = () => reject(getReq.error || new Error('Unable to read current workspace revision.'));
      getReq.onsuccess = () => {
        const existing = getReq.result || null;
        const currentRevision = existing?.revision || 0;

        if (currentRevision !== expectedRevision) {
          tx.abort();
          reject(
            Object.assign(new Error('Revision conflict across tabs (revision mismatch).'), {
              code: 'REVISION_CONFLICT',
              currentRevision,
              record: existing
            })
          );
          return;
        }

        const nextRecord = {
          userId: context.userId,
          documentId: context.documentId,
          schemaVersion: PDF_WORKSPACE_SCHEMA_VERSION,
          revision: currentRevision + 1,
          baselineFingerprint: baselineFingerprint ?? existing?.baselineFingerprint ?? null,
          annotations: Array.isArray(annotations) ? annotations : [],
          pages: Array.isArray(pages) ? pages : (existing?.pages ?? null),
          updatedAt: Date.now()
        };

        const putReq = store.put(nextRecord);
        putReq.onerror = () => reject(putReq.error || new Error('Failed to write workspace to IndexedDB.'));
        tx.oncomplete = () => resolve(nextRecord);
        tx.onabort = () => {
          const err = tx.error;
          if (err?.name === 'QuotaExceededError') {
            reject(Object.assign(new Error('Browser storage quota exceeded (QuotaExceededError).'), { code: 'QUOTA_EXCEEDED' }));
          } else {
            reject(err || new Error('IndexedDB transaction aborted.'));
          }
        };
      };
    });

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel(PDF_SYNC_CHANNEL);
        channel.postMessage({
          type: 'WORKSPACE_UPDATED',
          userId: context.userId,
          documentId: context.documentId,
          revision: savedRecord.revision,
          tabId
        });
        channel.close();
      } catch {
        // BroadcastChannel is best-effort notification only
      }
    }

    return savedRecord;
  } finally {
    db.close();
  }
}

export function exportWorkspaceJson({ userId, documentId, baselineFingerprint, revision, annotations }) {
  return JSON.stringify(
    {
      format: 'zerocoder-pdf-workspace-backup',
      schemaVersion: PDF_WORKSPACE_SCHEMA_VERSION,
      userId,
      documentId,
      baselineFingerprint: baselineFingerprint || null,
      revision: Number.isInteger(revision) ? revision : 0,
      exportedAt: new Date().toISOString(),
      annotations: Array.isArray(annotations) ? annotations : []
    },
    null,
    2
  );
}

function isFinitePdfCoord(val) {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100000;
}

/**
 * Fully validates an imported JSON backup BEFORE any IndexedDB write occurs.
 */
export function validateWorkspaceImport(rawJson, { expectedUserId, expectedDocumentId, currentBaselineFingerprint, maxPageCount = PDF_LIMITS.MAX_PAGES }) {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    throw new Error('File JSON rỗng.');
  }
  const byteSize = new TextEncoder().encode(rawJson).byteLength;
  if (byteSize > PDF_LIMITS.MAX_IMPORT_BYTES) {
    throw new Error('File JSON vượt quá giới hạn 10 MiB.');
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('File JSON không đúng cú pháp.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Cấu trúc JSON backup không hợp lệ.');
  }
  if (parsed.format !== 'zerocoder-pdf-workspace-backup') {
    throw new Error('Định dạng backup không phải zerocoder-pdf-workspace-backup.');
  }
  if (![1, 2, 3].includes(parsed.schemaVersion)) {
    throw new Error(`Unsupported schema version (${String(parsed.schemaVersion)}).`);
  }
  if (parsed.userId !== expectedUserId) {
    throw new Error('Backup thuộc tài khoản khác, bị từ chối để bảo vệ cô lập dữ liệu.');
  }
  if (parsed.documentId !== expectedDocumentId) {
    throw new Error('Backup thuộc tài liệu khác, bị từ chối.');
  }
  if (currentBaselineFingerprint && parsed.baselineFingerprint && parsed.baselineFingerprint !== currentBaselineFingerprint) {
    throw new Error('Backup không khớp với phiên bản PDF gốc hiện tại (baseline mismatch).');
  }
  if (!Array.isArray(parsed.annotations)) {
    throw new Error('Danh sách annotations trong JSON không hợp lệ.');
  }
  if (parsed.annotations.length > PDF_LIMITS.MAX_ANNOTATIONS) {
    throw new Error(`Số lượng annotation vượt quá giới hạn ${PDF_LIMITS.MAX_ANNOTATIONS}.`);
  }

  const sanitizedAnnotations = parsed.annotations.map((ann, idx) => {
    if (!ann || typeof ann !== 'object') {
      throw new Error(`Annotation #${idx + 1} không hợp lệ.`);
    }
    if (typeof ann.id !== 'string' || !ann.id.trim() || ann.id.length > 128) {
      throw new Error(`Annotation #${idx + 1} thiếu id hợp lệ.`);
    }
    if (!['highlight', 'note', 'pen'].includes(ann.type)) {
      throw new Error(`Annotation #${idx + 1} có loại không hợp lệ.`);
    }
    if (!Number.isInteger(ann.pageNumber) || ann.pageNumber < 1 || ann.pageNumber > maxPageCount) {
      throw new Error(`Annotation #${idx + 1} có số trang ngoài phạm vi.`);
    }

    if (ann.type === 'highlight' || ann.type === 'note') {
      const r = ann.rect;
      if (!r || !isFinitePdfCoord(r.x) || !isFinitePdfCoord(r.y) || !isFinitePdfCoord(r.width) || !isFinitePdfCoord(r.height)) {
        throw new Error(`Annotation #${idx + 1} có tọa độ rect không hợp lệ.`);
      }
      if (ann.type === 'note') {
        const text = typeof ann.text === 'string' ? ann.text.slice(0, 4000) : '';
        return {
          id: ann.id,
          type: 'note',
          pageNumber: ann.pageNumber,
          rect: { x: r.x, y: r.y, width: r.width, height: r.height },
          text,
          color: typeof ann.color === 'string' ? ann.color.slice(0, 32) : '#fef08a'
        };
      }
      return {
        id: ann.id,
        type: 'highlight',
        pageNumber: ann.pageNumber,
        rect: { x: r.x, y: r.y, width: r.width, height: r.height },
        color: typeof ann.color === 'string' ? ann.color.slice(0, 32) : '#facc15',
        opacity: typeof ann.opacity === 'number' && Number.isFinite(ann.opacity) ? Math.max(0.1, Math.min(1, ann.opacity)) : 0.35
      };
    }

    if (!Array.isArray(ann.points) || ann.points.length < 2 || ann.points.length > 10000) {
      throw new Error(`Nét vẽ #${idx + 1} có danh sách điểm không hợp lệ.`);
    }
    const pts = ann.points.map((pt) => {
      if (!pt || !isFinitePdfCoord(pt.x) || !isFinitePdfCoord(pt.y)) {
        throw new Error(`Nét vẽ #${idx + 1} chứa tọa độ không hữu hạn.`);
      }
      return { x: pt.x, y: pt.y };
    });
    return {
      id: ann.id,
      type: 'pen',
      pageNumber: ann.pageNumber,
      points: pts,
      color: typeof ann.color === 'string' ? ann.color.slice(0, 32) : '#ef4444',
      strokeWidth: typeof ann.strokeWidth === 'number' && Number.isFinite(ann.strokeWidth) ? Math.max(0.5, Math.min(20, ann.strokeWidth)) : 2
    };
  });

  return {
    schemaVersion: parsed.schemaVersion,
    userId: parsed.userId,
    documentId: parsed.documentId,
    baselineFingerprint: parsed.baselineFingerprint || null,
    annotations: sanitizedAnnotations
  };
}

export async function importWorkspaceAtomic({
  context,
  rawJson,
  currentBaselineFingerprint,
  maxPageCount = PDF_LIMITS.MAX_PAGES,
  allowOverwrite = false,
  dbFactory = openWorkspaceDb
}) {
  const validated = validateWorkspaceImport(rawJson, {
    expectedUserId: context.userId,
    expectedDocumentId: context.documentId,
    currentBaselineFingerprint,
    maxPageCount
  });

  const key = makeWorkspaceKey(context.userId, context.documentId);
  const db = await dbFactory();

  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PDF_WORKSPACE_STORE, 'readwrite');
      const store = tx.objectStore(PDF_WORKSPACE_STORE);
      const getReq = store.get(key);

      getReq.onerror = () => reject(getReq.error || new Error('Không thể kiểm tra workspace hiện tại.'));
      getReq.onsuccess = () => {
        const existing = getReq.result || null;
        if (existing && Array.isArray(existing.annotations) && existing.annotations.length > 0 && !allowOverwrite) {
          tx.abort();
          reject(
            Object.assign(new Error('Workspace hiện tại đang có dữ liệu. Xác nhận ghi đè trước khi khôi phục.'), {
              code: 'CONFIRM_OVERWRITE_REQUIRED'
            })
          );
          return;
        }

        const nextRecord = {
          userId: context.userId,
          documentId: context.documentId,
          schemaVersion: PDF_WORKSPACE_SCHEMA_VERSION,
          revision: (existing?.revision || 0) + 1,
          baselineFingerprint: currentBaselineFingerprint ?? existing?.baselineFingerprint ?? null,
          annotations: validated.annotations,
          updatedAt: Date.now()
        };

        const putReq = store.put(nextRecord);
        putReq.onerror = () => reject(putReq.error || new Error('Lỗi ghi dữ liệu khôi phục vào IndexedDB.'));
        tx.oncomplete = () => resolve(nextRecord);
      };
    });
  } finally {
    db.close();
  }
}

export async function requestPersistentStorage() {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return { supported: false, persisted: false };
  }
  try {
    const already = typeof navigator.storage.persisted === 'function' ? await navigator.storage.persisted() : false;
    if (already) return { supported: true, persisted: true };
    const granted = await navigator.storage.persist();
    return { supported: true, persisted: Boolean(granted) };
  } catch {
    return { supported: true, persisted: false };
  }
}
