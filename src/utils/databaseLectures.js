import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../config/firebase.js';

export const DATABASE_LECTURES_COLLECTION = 'database_lectures';
export const LECTURE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,63}$/;

const DEFAULT_SDK = { collection, doc, getDoc, getDocs, query, where };

/**
 * Normalizes a `database_lectures/{lectureId}` Firestore document for client reads.
 * Never mutates Firestore; all writes are restricted to the Worker IAM service account.
 */
export function normalizeDatabaseLecture(docId, data = {}) {
  const lectureId = typeof data.lectureId === 'string' && data.lectureId ? data.lectureId : String(docId || '');
  return {
    lectureId,
    title: typeof data.title === 'string' ? data.title : '',
    description: typeof data.description === 'string' ? data.description : '',
    term: data.term === 'final-term' ? 'final-term' : 'mid-term',
    chapter: typeof data.chapter === 'string' ? data.chapter : '',
    order: typeof data.order === 'number' && Number.isFinite(data.order) ? data.order : 0,
    status: typeof data.status === 'string' ? data.status : 'draft',
    version: typeof data.version === 'number' && Number.isInteger(data.version) ? data.version : 1,
    sha256: typeof data.sha256 === 'string' ? data.sha256 : '',
    byteSize: typeof data.byteSize === 'number' && Number.isFinite(data.byteSize) ? data.byteSize : 0,
    mimeType: typeof data.mimeType === 'string' ? data.mimeType : 'application/pdf',
    reconcileRequired: Boolean(data.reconcileRequired),
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : 0,
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : 0,
  };
}

/**
 * Deterministic client-side sort (order asc, chapter asc, title asc, lectureId asc)
 * so Firestore queries do not require deploying composite indexes.
 */
export function sortDatabaseLectures(lectures = []) {
  return [...lectures].sort((a, b) => {
    const orderDiff = (a.order ?? 0) - (b.order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    const chapterDiff = String(a.chapter || '').localeCompare(String(b.chapter || ''));
    if (chapterDiff !== 0) return chapterDiff;
    const titleDiff = String(a.title || '').localeCompare(String(b.title || ''));
    if (titleDiff !== 0) return titleDiff;
    return String(a.lectureId || '').localeCompare(String(b.lectureId || ''));
  });
}

/**
 * Lists published lectures for authenticated members (`status == 'published'` constraint
 * satisfies Firestore Security Rules `list` evaluation without admin privileges).
 */
export async function listPublishedDatabaseLectures({ term = null, dbInstance = db, sdk = DEFAULT_SDK } = {}) {
  const q = sdk.query(
    sdk.collection(dbInstance, DATABASE_LECTURES_COLLECTION),
    sdk.where('status', '==', 'published')
  );
  const snapshot = await sdk.getDocs(q);
  const items = [];
  snapshot.forEach((snap) => {
    const item = normalizeDatabaseLecture(snap.id, snap.data());
    if (item.status !== 'published') return;
    if (term && item.term !== term) return;
    items.push(item);
  });
  return sortDatabaseLectures(items);
}

/**
 * Lists all lectures regardless of status (intended for verified Sole Admin only;
 * Firestore Rules denies non-admin callers).
 */
export async function listAllDatabaseLectures({ term = null, dbInstance = db, sdk = DEFAULT_SDK } = {}) {
  const snapshot = await sdk.getDocs(sdk.collection(dbInstance, DATABASE_LECTURES_COLLECTION));
  const items = [];
  snapshot.forEach((snap) => {
    const item = normalizeDatabaseLecture(snap.id, snap.data());
    if (term && item.term !== term) return;
    items.push(item);
  });
  return sortDatabaseLectures(items);
}

/**
 * Fetches a single lecture metadata document by validated `lectureId`.
 */
export async function getDatabaseLecture(lectureId, { dbInstance = db, sdk = DEFAULT_SDK } = {}) {
  if (typeof lectureId !== 'string' || !LECTURE_ID_PATTERN.test(lectureId)) {
    throw new Error('Invalid lectureId.');
  }
  const snap = await sdk.getDoc(sdk.doc(dbInstance, DATABASE_LECTURES_COLLECTION, lectureId));
  if (!snap.exists()) return null;
  return normalizeDatabaseLecture(snap.id, snap.data());
}

/**
 * Parses lecture metadata (`lectureId`, `title`, `chapter`, `order`) from a PDF filename.
 */
export function parseDatabaseLectureMetaFromFilename(
  filename = '',
  fallbackOrder = 1,
  defaultChapter = 'Chapter 1'
) {
  const stem = String(filename || '').trim().replace(/\.pdf$/i, '').trim();
  const title = stem.replace(/_/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Untitled Lecture';

  const namedNumMatch = stem.match(/^(?:lecture|lec|chapter|chap|bai|bài)\s*0*(\d+)(?:\s*[-_.:]\s*|\s+)(.+)$/i);
  const leadingNumMatch = !namedNumMatch ? stem.match(/^0*(\d+)(?:\s*[-_.:]\s*|\s+)(.+)$/) : null;
  const parsedNumRaw = namedNumMatch?.[1] || leadingNumMatch?.[1] || '';
  const parsedNum = parsedNumRaw ? Number(parsedNumRaw) : NaN;
  const hasNumber = Number.isInteger(parsedNum) && parsedNum >= 1 && parsedNum <= 10000;

  let lectureId;
  let chapter;
  if (hasNumber) {
    const numStr = String(parsedNum).padStart(2, '0');
    lectureId = `db-lecture-${numStr}`;
    chapter = `Lecture ${numStr}`;
  } else {
    const asciiSlug = stem
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const base = asciiSlug.length >= 3 && /^[a-z0-9]/.test(asciiSlug)
      ? asciiSlug
      : `lec-${asciiSlug || 'pdf'}`;
    lectureId = base.slice(0, 63).replace(/-+$/g, '');
    if (!LECTURE_ID_PATTERN.test(lectureId)) {
      lectureId = 'lec-pdf';
    }
    chapter = String(defaultChapter || '').trim().slice(0, 120) || 'General';
  }

  const order = hasNumber
    ? parsedNum
    : Math.max(1, Math.min(10000, Math.trunc(Number(fallbackOrder) || 1)));

  return {
    lectureId,
    title,
    chapter,
    order,
    hasNumber,
  };
}

/**
 * Builds a deterministic, uniquely keyed sequential upload queue from selected PDF files.
 */
export function buildDatabaseLectureUploadQueue(
  files = [],
  { startOrder = 1, defaultChapter = 'Chapter 1' } = {}
) {
  const entries = Array.from(files || []).map((file, rawIndex) => ({
    file,
    rawIndex,
    parsed: parseDatabaseLectureMetaFromFilename(file?.name, startOrder + rawIndex, defaultChapter),
  }));

  entries.sort((a, b) => {
    if (a.parsed.hasNumber !== b.parsed.hasNumber) return a.parsed.hasNumber ? -1 : 1;
    if (a.parsed.hasNumber && b.parsed.hasNumber && a.parsed.order !== b.parsed.order) {
      return a.parsed.order - b.parsed.order;
    }
    return String(a.file?.name || '').localeCompare(String(b.file?.name || ''), undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });

  const usedIds = new Set();
  let nextOrder = Math.max(1, Math.trunc(Number(startOrder) || 1));

  return entries.map(({ file, parsed }, idx) => {
    const order = parsed.hasNumber && parsed.order >= nextOrder
      ? parsed.order
      : Math.min(10000, nextOrder);
    nextOrder = Math.min(10000, order + 1);

    let candidateId = parsed.lectureId;
    if (usedIds.has(candidateId)) {
      let suffixIdx = 2;
      while (usedIds.has(candidateId)) {
        const suffix = `-${suffixIdx}`;
        candidateId = `${parsed.lectureId.slice(0, 63 - suffix.length).replace(/-+$/g, '')}${suffix}`;
        suffixIdx += 1;
      }
    }
    usedIds.add(candidateId);

    return {
      key: `${file?.name || 'file'}-${file?.size || 0}-${idx}`,
      file,
      lectureId: candidateId,
      title: parsed.title,
      chapter: parsed.chapter,
      order,
      status: 'pending',
      progressMessage: '',
      errorMessage: '',
      version: null,
    };
  });
}

