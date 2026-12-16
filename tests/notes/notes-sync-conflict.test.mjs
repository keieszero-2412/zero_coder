import { register } from 'node:module';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const clone = (val) => (val === undefined ? undefined : structuredClone(val));

const mockState = {
  docs: new Map(),
  reads: [],
  writes: [],
  txReads: [],
  commitErrors: [],
  hooks: { onAfterGetDoc: null, onAfterTxGet: null, onBeforeTxCommit: null },
};
globalThis.__zcMockFirestore = mockState;

const loaderHookSource = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'firebase/firestore') {
    return { shortCircuit: true, url: 'mock-firestore://firebase/firestore' };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === 'mock-firestore://firebase/firestore') {
    return {
      shortCircuit: true,
      format: 'module',
      source: \`
        const st = () => globalThis.__zcMockFirestore;
        const cloneVal = (v) => (v === undefined ? undefined : structuredClone(v));
        export function doc(db, ...segments) {
          const path = segments.join('/');
          return { path, id: segments[segments.length - 1] };
        }
        export function collection(db, ...segments) {
          return { path: segments.join('/') };
        }
        export function increment(n) {
          return { __op: 'increment', by: n };
        }
        export function onSnapshot() {
          return () => {};
        }
        export async function getDoc(ref) {
          const s = st();
          const entry = s.docs.get(ref.path) || null;
          s.reads.push({ path: ref.path, kind: 'getDoc', revision: entry?.data?.revision ?? null });
          if (s.hooks.onAfterGetDoc) await s.hooks.onAfterGetDoc(ref, cloneVal(entry));
          return {
            exists: () => Boolean(entry),
            id: ref.id,
            data: () => cloneVal(entry?.data),
          };
        }
        export async function setDoc(ref, data) {
          const s = st();
          const prev = s.docs.get(ref.path);
          const nextVer = (prev?.version || 0) + 1;
          s.docs.set(ref.path, { data: cloneVal(data), version: nextVer });
          s.writes.push({ path: ref.path, kind: 'setDoc', revision: data?.revision ?? null });
        }
        export async function updateDoc(ref, patch) {
          const s = st();
          const prev = s.docs.get(ref.path);
          if (!prev) { const err = new Error('not-found'); err.code = 'not-found'; throw err; }
          const nextData = { ...cloneVal(prev.data) };
          for (const [k, v] of Object.entries(patch)) {
            nextData[k] = v && v.__op === 'increment' ? (Number(nextData[k]) || 0) + v.by : cloneVal(v);
          }
          s.docs.set(ref.path, { data: nextData, version: prev.version + 1 });
          s.writes.push({ path: ref.path, kind: 'updateDoc', revision: nextData?.revision ?? null });
        }
        export async function runTransaction(db, updateFn) {
          const s = st();
          for (let attempt = 1; attempt <= 5; attempt++) {
            const readVersions = new Map();
            const staged = [];
            const tx = {
              async get(ref) {
                const entry = s.docs.get(ref.path) || null;
                if (!readVersions.has(ref.path)) {
                  readVersions.set(ref.path, entry ? entry.version : 0);
                }
                s.txReads.push({ attempt, path: ref.path, revision: entry?.data?.revision ?? null });
                if (s.hooks.onAfterTxGet) await s.hooks.onAfterTxGet({ attempt, ref, entry: cloneVal(entry) });
                return {
                  exists: () => Boolean(entry),
                  id: ref.id,
                  data: () => cloneVal(entry?.data),
                };
              },
              set(ref, data) {
                staged.push({ op: 'set', ref, data: cloneVal(data) });
              },
              update(ref, patch) {
                staged.push({ op: 'update', ref, patch: cloneVal(patch) });
              },
            };
            const result = await updateFn(tx);
            if (s.hooks.onBeforeTxCommit) await s.hooks.onBeforeTxCommit({ attempt, staged, readVersions });
            let conflict = false;
            for (const [p, expectedVer] of readVersions.entries()) {
              const curVer = s.docs.get(p)?.version || 0;
              if (curVer !== expectedVer) { conflict = true; break; }
            }
            if (conflict) {
              s.commitErrors.push({ attempt, code: 'aborted' });
              if (attempt === 5) {
                const err = new Error('Transaction aborted due to concurrent modification');
                err.code = 'aborted';
                throw err;
              }
              continue;
            }
            for (const w of staged) {
              const prev = s.docs.get(w.ref.path);
              const nextVer = (prev?.version || 0) + 1;
              if (w.op === 'set') {
                s.docs.set(w.ref.path, { data: cloneVal(w.data), version: nextVer });
                s.writes.push({ path: w.ref.path, kind: 'tx.set', attempt, revision: w.data?.revision ?? null });
              } else {
                const nextData = { ...cloneVal(prev?.data || {}), ...cloneVal(w.patch) };
                s.docs.set(w.ref.path, { data: nextData, version: nextVer });
                s.writes.push({ path: w.ref.path, kind: 'tx.update', attempt, revision: nextData?.revision ?? null });
              }
            }
            return result;
          }
        }
      \`,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript;base64,${Buffer.from(loaderHookSource).toString('base64')}`, import.meta.url);

const { syncNoteToFirestore } = await import('../../src/utils/notesStorage.js');
const db = { __mock: true };

function resetMock() {
  mockState.docs.clear();
  mockState.reads.length = 0;
  mockState.writes.length = 0;
  mockState.txReads.length = 0;
  mockState.commitErrors.length = 0;
  mockState.hooks.onAfterGetDoc = null;
  mockState.hooks.onAfterTxGet = null;
  mockState.hooks.onBeforeTxCommit = null;
}

function seedRemoteNote(uid, note) {
  mockState.docs.set(`users/${uid}/notes/${note.id}`, { data: clone(note), version: 1 });
}

function listRemoteNotes(uid) {
  const prefix = `users/${uid}/notes/`;
  const out = [];
  for (const [p, entry] of mockState.docs.entries()) {
    if (p.startsWith(prefix)) out.push(clone(entry.data));
  }
  return out;
}

let seq = 0;
const freshUid = (label) => `unit-${label}-${++seq}-${Date.now()}`;

test('I1/I2/I4: real-world timestamp conflict (remote now-30s rev 3, local now-60s rev 1, UI edit at now) never overwrites remote', async () => {
  resetMock();
  const uid = freshUid('real-clock');
  const noteId = 'note-real-1';
  const now = Date.now();
  const remote = {
    id: noteId, ownerUid: uid, title: 'Remote v3', content: '<p>Remote newer</p>',
    tags: ['t1'], source: null, createdAt: now - 120_000, updatedAt: now - 30_000, revision: 3, imageIds: [],
  };
  seedRemoteNote(uid, remote);

  // Step 1: migration reconcile submits old local note (rev 1, updatedAt = now - 60s)
  const resReconcile = await syncNoteToFirestore(db, uid, {
    id: noteId, title: 'Local old', content: '<p>Local older</p>',
    tags: ['t1'], source: null, createdAt: now - 120_000, updatedAt: now - 60_000, revision: 1, imageIds: [],
  });
  assert.ok(resReconcile.conflictCopy, 'reconcile should return conflict copy for old local');

  // Step 2: persist() submits user in-flight edit at `now` (still carrying base revision 1)
  const resPersist = await syncNoteToFirestore(db, uid, {
    id: noteId, title: 'User In-Flight Edit', content: '<p>User edited at now</p>',
    tags: ['t1'], source: null, createdAt: now - 120_000, updatedAt: now, revision: 1, imageIds: [],
  });

  const docs = listRemoteNotes(uid);
  const orig = docs.find((d) => d.id === noteId);
  assert.equal(orig.revision, 3, `remote revision overwritten to ${orig.revision}`);
  assert.equal(orig.title, 'Remote v3');
  assert.equal(orig.content, '<p>Remote newer</p>');
  assert.ok(resPersist.conflictCopy, 'persist() with stale base rev 1 must create conflict copy');
  assert.equal(resPersist.conflictCopy.conflictOf, noteId);
  assert.equal(resPersist.conflictCopy.content, '<p>User edited at now</p>');
});

test('I4: conflict handling is identical when remote updatedAt is equal to or ahead of local edit', async () => {
  for (const deltaMs of [0, 3_600_000]) {
    resetMock();
    const uid = freshUid(`clock-${deltaMs}`);
    const noteId = 'note-clock';
    const now = Date.now();
    seedRemoteNote(uid, {
      id: noteId, ownerUid: uid, title: 'Remote v3', content: '<p>Remote newer</p>',
      tags: [], source: null, createdAt: now - 120_000, updatedAt: now + deltaMs, revision: 3, imageIds: [],
    });
    const res = await syncNoteToFirestore(db, uid, {
      id: noteId, title: 'Local edit', content: '<p>Local edited</p>',
      tags: [], source: null, createdAt: now - 120_000, updatedAt: now, revision: 1, imageIds: [],
    });
    const orig = listRemoteNotes(uid).find((d) => d.id === noteId);
    assert.equal(orig.revision, 3, `delta=${deltaMs}: remote overwritten`);
    assert.equal(orig.content, '<p>Remote newer</p>');
    assert.ok(res.conflictCopy);
    assert.equal(res.conflictCopy.conflictOf, noteId);
  }
});

test('I1-race (§0.2): interleaved Device B write between read and write preserves Device B and creates exactly 1 conflict copy', async () => {
  resetMock();
  const uid = freshUid('i1-race');
  const noteId = 'note-race';
  const now = Date.now();
  seedRemoteNote(uid, {
    id: noteId, ownerUid: uid, title: 'Base v1', content: '<p>Base</p>',
    tags: ['a'], source: null, createdAt: now - 60_000, updatedAt: now - 60_000, revision: 1, imageIds: [],
  });

  let bInjected = false;
  const injectB = () => {
    if (bInjected) return;
    bInjected = true;
    const p = `users/${uid}/notes/${noteId}`;
    const prev = mockState.docs.get(p);
    mockState.docs.set(p, {
      data: {
        id: noteId, ownerUid: uid, title: 'Device B v2', content: '<p>Device B won</p>',
        tags: ['a'], source: null, createdAt: now - 60_000, updatedAt: now - 20_000, revision: 2, imageIds: [],
      },
      version: (prev?.version || 0) + 1,
    });
  };
  const isLegacyNonTx = !syncNoteToFirestore.toString().includes('runTransaction');
  mockState.hooks.onAfterGetDoc = async (ref) => {
    if (isLegacyNonTx && ref.path.endsWith(`/${noteId}`)) injectB();
  };
  mockState.hooks.onAfterTxGet = async ({ attempt, ref }) => {
    if (attempt === 1 && ref.path.endsWith(`/${noteId}`)) injectB();
  };

  const editA = {
    id: noteId, title: 'Tab A Edit', content: '<p>Tab A edit</p>',
    tags: ['a'], source: { category: 'Learn', course: 'database' }, createdAt: now - 60_000, updatedAt: now, revision: 1, imageIds: [],
  };
  const res1 = await syncNoteToFirestore(db, uid, editA);
  // Resend exact same edit A a second time (different Date.now() would previously duplicate under old IDs)
  await new Promise((r) => setTimeout(r, 15));
  const res2 = await syncNoteToFirestore(db, uid, { ...editA });

  const docs = listRemoteNotes(uid);
  const orig = docs.find((d) => d.id === noteId);
  const copies = docs.filter((d) => d.id !== noteId);
  assert.equal(orig.revision, 2, `Device B rev 2 overwritten to ${orig.revision}`);
  assert.equal(orig.title, 'Device B v2');
  assert.equal(orig.content, '<p>Device B won</p>');
  assert.ok(res1.conflictCopy, 'A should produce a conflict copy');
  assert.equal(copies.length, 1, `expected 1 conflict copy, got ${copies.length}`);
  assert.equal(copies[0].conflictOf, noteId);
  assert.equal(copies[0].content, '<p>Tab A edit</p>');
  assert.equal(res2.conflictCopy.id, res1.conflictCopy.id);
  const origReads = mockState.txReads.filter((r) => r.path.endsWith(`/${noteId}`));
  assert.ok(origReads.some((r) => r.attempt === 1 && r.revision === 1), 'attempt 1 must observe rev 1');
  assert.ok(origReads.some((r) => r.attempt === 2 && r.revision === 2), 'retry attempt 2 must observe Device B rev 2');
});

test('I3: normal sequential saves, rapid same-session stale-rev saves, and identical content skip produce 0 false conflicts', async () => {
  resetMock();
  const uid = freshUid('i3-normal');
  const noteId = 'note-normal';
  const base = {
    id: noteId, title: 'N1', content: '<p>V1</p>', tags: [], source: null,
    createdAt: 10_000, updatedAt: 10_000, revision: 1, imageIds: [],
  };

  const c1 = await syncNoteToFirestore(db, uid, base);
  assert.equal(c1.revision, 1);
  assert.equal(c1.conflictCopy, undefined);

  const same = await syncNoteToFirestore(db, uid, { ...c1, updatedAt: 10_500 });
  assert.equal(same.revision, 1);
  assert.equal(mockState.writes.length, 1, 'sameContent should skip writes');

  const c2 = await syncNoteToFirestore(db, uid, { ...c1, content: '<p>V2</p>', updatedAt: 11_000 });
  assert.equal(c2.revision, 2);
  assert.equal(c2.conflictCopy, undefined);

  // Rapid same-session save still carrying old rev 1 must advance cleanly to rev 3
  const c3 = await syncNoteToFirestore(db, uid, { ...base, content: '<p>V3 rapid</p>', updatedAt: 11_200, revision: 1 });
  assert.equal(c3.revision, 3);
  assert.equal(c3.conflictCopy, undefined);

  // Sequential edit after adopting c3 advances to rev 4
  const c4 = await syncNoteToFirestore(db, uid, { ...c3, content: '<p>V4</p>', updatedAt: 12_000 });
  assert.equal(c4.revision, 4);
  assert.equal(c4.conflictCopy, undefined);

  const docs = listRemoteNotes(uid);
  assert.equal(docs.length, 1);
  assert.equal(docs[0].revision, 4);
  assert.equal(docs[0].content, '<p>V4</p>');
});

test('I5: idempotent conflict copy on identical resends; separate conflict copies for distinct edits; tags/source divergence detected', async () => {
  resetMock();
  const uid = freshUid('i5-dedup');
  const noteId = 'note-dedup';
  const now = Date.now();
  seedRemoteNote(uid, {
    id: noteId, ownerUid: uid, title: 'Remote v3', content: '<p>Remote</p>',
    tags: ['remote'], source: { category: 'Lecture', lectureId: 'L1' },
    createdAt: now - 100_000, updatedAt: now - 50_000, revision: 3, imageIds: [],
  });

  const editX = {
    id: noteId, title: 'Edit X', content: '<p>X</p>', tags: ['x'],
    source: { category: 'Learn', course: 'database' }, createdAt: now - 100_000, updatedAt: now, revision: 1, imageIds: [],
  };
  const r1 = await syncNoteToFirestore(db, uid, editX);
  await new Promise((r) => setTimeout(r, 15));
  const r2 = await syncNoteToFirestore(db, uid, { ...editX, updatedAt: now + 50 });

  assert.ok(r1.conflictCopy && r2.conflictCopy);
  assert.equal(r1.conflictCopy.id, r2.conflictCopy.id, 'identical resend must yield deterministic same conflict ID');
  let copies = listRemoteNotes(uid).filter((d) => d.id !== noteId);
  assert.equal(copies.length, 1);

  // Distinct edit Y (e.g., different tags/content) creates a second conflict copy
  const editY = { ...editX, title: 'Edit Y', content: '<p>Y</p>', updatedAt: now + 100 };
  const r3 = await syncNoteToFirestore(db, uid, editY);
  assert.ok(r3.conflictCopy);
  assert.notEqual(r3.conflictCopy.id, r1.conflictCopy.id);
  copies = listRemoteNotes(uid).filter((d) => d.id !== noteId);
  assert.equal(copies.length, 2);

  // Tags-only divergence when remoteRev > knownLocalRev also triggers conflict
  const editTagsOnly = {
    id: noteId, title: 'Remote v3', content: '<p>Remote</p>',
    tags: ['remote', 'extra'], source: { category: 'Lecture', lectureId: 'L1' },
    createdAt: now - 100_000, updatedAt: now + 200, revision: 1, imageIds: [],
  };
  const rTags = await syncNoteToFirestore(db, uid, editTagsOnly);
  assert.ok(rTags.conflictCopy, 'tags divergence at stale revision must trigger conflict');
  assert.equal(listRemoteNotes(uid).find((d) => d.id === noteId).revision, 3);
});

test('I1-race permission-denied recovery vs genuine permission-denied fail-closed', async () => {
  // 1) When interleaved commit caused security-rule permission-denied AND remote revision raced ahead, recover cleanly.
  resetMock();
  const uid1 = freshUid('perm-race');
  const noteId = 'note-perm-race';
  const now = Date.now();
  seedRemoteNote(uid1, {
    id: noteId, ownerUid: uid1, title: 'Base v1', content: '<p>Base</p>',
    tags: [], source: null, createdAt: now - 60_000, updatedAt: now - 60_000, revision: 1, imageIds: [],
  });
  let fired = false;
  mockState.hooks.onBeforeTxCommit = async ({ staged }) => {
    if (!fired && staged.some((w) => w.ref.path.endsWith(`/${noteId}`))) {
      fired = true;
      const p = `users/${uid1}/notes/${noteId}`;
      const prev = mockState.docs.get(p);
      mockState.docs.set(p, {
        data: { ...clone(prev.data), title: 'Device B v2', content: '<p>B</p>', revision: 2, updatedAt: now - 10_000 },
        version: prev.version + 1,
      });
      const err = new Error('PERMISSION_DENIED: revision check failed');
      err.code = 'permission-denied';
      throw err;
    }
  };
  const res = await syncNoteToFirestore(db, uid1, {
    id: noteId, title: 'Edit A', content: '<p>A</p>', tags: [], source: null, createdAt: now - 60_000, updatedAt: now, revision: 1, imageIds: [],
  });
  assert.ok(res.conflictCopy, 'should recover when server revision advanced');
  assert.equal(listRemoteNotes(uid1).find((d) => d.id === noteId).revision, 2);

  // 2) When permission-denied occurs WITHOUT server revision advancing (e.g. unauthorized Red user), rethrow fail-closed.
  resetMock();
  const uid2 = freshUid('perm-deny');
  seedRemoteNote(uid2, {
    id: noteId, ownerUid: uid2, title: 'Base v1', content: '<p>Base</p>',
    tags: [], source: null, createdAt: now - 60_000, updatedAt: now - 60_000, revision: 1, imageIds: [],
  });
  mockState.hooks.onBeforeTxCommit = async () => {
    const err = new Error('PERMISSION_DENIED: unauthorized');
    err.code = 'permission-denied';
    throw err;
  };
  await assert.rejects(
    syncNoteToFirestore(db, uid2, {
      id: noteId, title: 'Unauthorized Edit', content: '<p>X</p>', tags: [], source: null, createdAt: now - 60_000, updatedAt: now, revision: 1, imageIds: [],
    }),
    (e) => e?.code === 'permission-denied'
  );
  assert.equal(listRemoteNotes(uid2).length, 1);
});
