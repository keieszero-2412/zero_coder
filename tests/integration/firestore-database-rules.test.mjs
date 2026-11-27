import { test, before, after } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(new URL('../../tools/firebase/package.json', import.meta.url));
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } = require('firebase/firestore');

const SOLE_ADMIN_UID = 'y2umaD5NGygETtZEnuuUzus6j4i2';
const SOLE_ADMIN_EMAIL = 'keieszero2412@gmail.com';

let env;

before(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') {
    throw new Error('Tests require explicit loopback Firestore Emulator at 127.0.0.1:8080.');
  }
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  env = await initializeTestEnvironment({
    projectId: 'demo-zerocoder-r2',
    firestore: { host: '127.0.0.1', port: 8080, rules },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const seed = {
      'user_access/blue_member': { code: 'Blue' },
      'user_access/red_blocked': { code: 'Red' },
      'settings/auth': { schemaVersion: 2, bypassBlueCode: false },
      'database_lectures/lec-pub-1': {
        lectureId: 'lec-pub-1',
        title: 'Relational Model',
        term: 'mid-term',
        chapter: 'Chapter 1',
        order: 1,
        status: 'published',
      },
      'database_lectures/lec-draft-1': {
        lectureId: 'lec-draft-1',
        title: 'Draft Lecture',
        term: 'mid-term',
        chapter: 'Chapter 2',
        order: 2,
        status: 'draft',
      },
      'database_lectures/lec-del-1': {
        lectureId: 'lec-del-1',
        title: 'Deleting Lecture',
        term: 'final-term',
        chapter: 'Chapter 3',
        order: 3,
        status: 'deleting',
      },
      'database_lectures/lec-arch-1': {
        lectureId: 'lec-arch-1',
        title: 'Archived Lecture',
        term: 'final-term',
        chapter: 'Chapter 4',
        order: 4,
        status: 'archived',
      },
    };
    for (const [path, data] of Object.entries(seed)) {
      await setDoc(doc(db, path), data);
    }
  });
});

after(async () => env?.cleanup());

const actor = (uid, claims = {}) =>
  env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true, ...claims }).firestore();

test('TC-09: member reads published database_lectures only; signed-out & Red denied; Sole Admin reads all', async () => {
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anon, 'database_lectures/lec-pub-1')));
  await assertFails(getDocs(query(collection(anon, 'database_lectures'), where('status', '==', 'published'))));

  const red = actor('red_blocked');
  await assertFails(getDoc(doc(red, 'database_lectures/lec-pub-1')));
  await assertFails(getDocs(query(collection(red, 'database_lectures'), where('status', '==', 'published'))));

  const blue = actor('blue_member');
  await assertSucceeds(getDoc(doc(blue, 'database_lectures/lec-pub-1')));
  await assertFails(getDoc(doc(blue, 'database_lectures/lec-draft-1')));
  await assertFails(getDoc(doc(blue, 'database_lectures/lec-del-1')));
  await assertFails(getDoc(doc(blue, 'database_lectures/lec-arch-1')));
  await assertSucceeds(getDocs(query(collection(blue, 'database_lectures'), where('status', '==', 'published'))));
  await assertFails(getDocs(collection(blue, 'database_lectures')));

  const rogueAdmin = actor('rogue_uid', { admin: true });
  await assertFails(getDoc(doc(rogueAdmin, 'database_lectures/lec-draft-1')));
  await assertFails(getDocs(collection(rogueAdmin, 'database_lectures')));

  const soleNoClaim = actor(SOLE_ADMIN_UID, { email: SOLE_ADMIN_EMAIL, admin: false });
  await assertFails(getDoc(doc(soleNoClaim, 'database_lectures/lec-draft-1')));
  await assertFails(getDocs(collection(soleNoClaim, 'database_lectures')));

  const admin = actor(SOLE_ADMIN_UID, { email: SOLE_ADMIN_EMAIL, admin: true });
  await assertSucceeds(getDoc(doc(admin, 'database_lectures/lec-pub-1')));
  await assertSucceeds(getDoc(doc(admin, 'database_lectures/lec-draft-1')));
  await assertSucceeds(getDoc(doc(admin, 'database_lectures/lec-del-1')));
  await assertSucceeds(getDoc(doc(admin, 'database_lectures/lec-arch-1')));
  await assertSucceeds(getDocs(collection(admin, 'database_lectures')));
});

test('TC-10: all client SDK writes to database_lectures are denied (including Sole Admin)', async () => {
  const blue = actor('blue_member');
  const admin = actor(SOLE_ADMIN_UID, { email: SOLE_ADMIN_EMAIL, admin: true });

  for (const db of [blue, admin]) {
    await assertFails(setDoc(doc(db, 'database_lectures/lec-new-1'), { lectureId: 'lec-new-1', status: 'published' }));
    await assertFails(updateDoc(doc(db, 'database_lectures/lec-pub-1'), { title: 'Tampered' }));
    await assertFails(deleteDoc(doc(db, 'database_lectures/lec-pub-1')));
  }
});

