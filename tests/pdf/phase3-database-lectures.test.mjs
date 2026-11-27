import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DATABASE_LECTURES_COLLECTION,
  getDatabaseLecture,
  listAllDatabaseLectures,
  listPublishedDatabaseLectures,
  normalizeDatabaseLecture,
} from '../../src/utils/databaseLectures.js';

function createMockSdk(docsMap = {}) {
  const recordedQueries = [];
  const makeSnap = (id, data) => ({
    id,
    exists: () => data !== undefined,
    data: () => data,
  });

  const sdk = {
    collection: (db, name) => ({ type: 'collection', db, name }),
    doc: (db, name, id) => ({ type: 'doc', db, name, id }),
    where: (field, op, value) => ({ type: 'where', field, op, value }),
    query: (target, ...constraints) => ({ type: 'query', target, constraints }),
    getDocs: async (targetOrQuery) => {
      recordedQueries.push(targetOrQuery);
      const constraints = targetOrQuery.type === 'query' ? targetOrQuery.constraints : [];
      const statusFilter = constraints.find((c) => c.type === 'where' && c.field === 'status' && c.op === '==')?.value;
      const snaps = Object.entries(docsMap)
        .filter(([, data]) => (statusFilter ? data.status === statusFilter : true))
        .map(([id, data]) => makeSnap(id, data));
      return { forEach: (cb) => snaps.forEach(cb) };
    },
    getDoc: async (ref) => makeSnap(ref.id, docsMap[ref.id]),
  };

  return { sdk, recordedQueries };
}

test('listPublishedDatabaseLectures enforces status == published query, filters term, and sorts deterministically', async () => {
  const { sdk, recordedQueries } = createMockSdk({
    'lec-b': { lectureId: 'lec-b', title: 'B-Tree Indexing', term: 'final-term', chapter: 'Ch 4', order: 2, status: 'published' },
    'lec-a': { lectureId: 'lec-a', title: 'Relational Algebra', term: 'mid-term', chapter: 'Ch 2', order: 2, status: 'published' },
    'lec-0': { lectureId: 'lec-0', title: 'Intro to DBMS', term: 'mid-term', chapter: 'Ch 1', order: 1, status: 'published' },
    'lec-draft': { lectureId: 'lec-draft', title: 'Unpublished Draft', term: 'mid-term', chapter: 'Ch 3', order: 0, status: 'draft' },
  });

  const midOnly = await listPublishedDatabaseLectures({ term: 'mid-term', dbInstance: 'mock-db', sdk });
  assert.equal(recordedQueries.length, 1);
  assert.equal(recordedQueries[0].target.name, DATABASE_LECTURES_COLLECTION);
  assert.deepEqual(recordedQueries[0].constraints, [{ type: 'where', field: 'status', op: '==', value: 'published' }]);
  assert.deepEqual(midOnly.map((item) => item.lectureId), ['lec-0', 'lec-a']);

  const allPublished = await listPublishedDatabaseLectures({ dbInstance: 'mock-db', sdk });
  assert.deepEqual(allPublished.map((item) => item.lectureId), ['lec-0', 'lec-a', 'lec-b']);
});

test('listAllDatabaseLectures returns all statuses for admin and sorts by order/chapter/title', async () => {
  const { sdk } = createMockSdk({
    'lec-2': { lectureId: 'lec-2', title: 'Second', term: 'mid-term', chapter: 'Ch 2', order: 2, status: 'draft', reconcileRequired: true },
    'lec-1': { lectureId: 'lec-1', title: 'First', term: 'mid-term', chapter: 'Ch 1', order: 1, status: 'published' },
  });

  const all = await listAllDatabaseLectures({ dbInstance: 'mock-db', sdk });
  assert.deepEqual(all.map((item) => [item.lectureId, item.status, item.reconcileRequired]), [
    ['lec-1', 'published', false],
    ['lec-2', 'draft', true],
  ]);
});

test('getDatabaseLecture validates lectureId strictly and normalizes results', async () => {
  const { sdk } = createMockSdk({
    'lec-valid-1': { title: 'SQL Joins', term: 'final-term', chapter: 'Ch 5', order: 5, status: 'published', version: 2, byteSize: 1024 },
  });

  await assert.rejects(() => getDatabaseLecture('../secret', { dbInstance: 'mock-db', sdk }), /Invalid lectureId/);
  await assert.rejects(() => getDatabaseLecture('INVALID_UPPER', { dbInstance: 'mock-db', sdk }), /Invalid lectureId/);
  assert.equal(await getDatabaseLecture('lec-missing', { dbInstance: 'mock-db', sdk }), null);

  const found = await getDatabaseLecture('lec-valid-1', { dbInstance: 'mock-db', sdk });
  assert.equal(found.lectureId, 'lec-valid-1');
  assert.equal(found.version, 2);
  assert.equal(found.byteSize, 1024);

  const normalized = normalizeDatabaseLecture('fallback-id', {});
  assert.equal(normalized.lectureId, 'fallback-id');
  assert.equal(normalized.mimeType, 'application/pdf');
});

test('firestore.rules defines database_lectures read-only client contract and preserves catch-all deny', () => {
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  assert.match(
    rules,
    /match \/database_lectures\/\{lectureId\}\s*\{[\s\S]*allow read:\s*if admin\(\) \|\| \(signedIn\(\) && member\(\) && resource\.data\.status == 'published'\);[\s\S]*allow create, update, delete:\s*if false;[\s\S]*\}/
  );
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
});

