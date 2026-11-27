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

