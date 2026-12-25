import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  isBlankNote,
  loadLocalNotes,
  makeNote,
  makePlaceholderNote,
  normalizeNote,
  noteStorageKey,
  pickNoteToReopen,
  rememberLastNote,
  saveLocalNotes,
  withoutPlaceholders
} from '../../src/utils/notesStorage.js';

const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let store;

beforeEach(() => {
  store = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    }
  });
});

afterEach(() => {
  if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
  else delete globalThis.localStorage;
});

const note = (id, updatedAt, extra = {}) => normalizeNote({ id, title: id, content: `<p>${id}</p>`, createdAt: 1, updatedAt, ...extra });

test('an untouched placeholder is never written to storage', () => {
  const loaded = loadLocalNotes('alice');
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].placeholder, true);

  saveLocalNotes('alice', loaded);
  assert.equal(store.get(noteStorageKey('alice')), '[]');

  saveLocalNotes('alice', [...loaded, note('a', 10)]);
  assert.deepEqual(loadLocalNotes('alice').map((n) => n.id), ['a']);
});

test('the placeholder gives way to real notes but stays when it is alone or in use', () => {
  const placeholder = makePlaceholderNote();
  const real = note('a', 10);
  assert.deepEqual(withoutPlaceholders([placeholder, real]), [real]);
  assert.deepEqual(withoutPlaceholders([placeholder]), [placeholder]);
  assert.deepEqual(withoutPlaceholders([placeholder, real], placeholder.id), [placeholder, real]);
});

test('an empty note the user created on purpose is kept', () => {
  const created = makeNote();
  saveLocalNotes('alice', [created, note('a', 10)]);
  assert.deepEqual(loadLocalNotes('alice').map((n) => n.id), [created.id, 'a']);
});

test('reopens the last used note per account, else the latest note with content', () => {
  const blank = normalizeNote({ ...makeNote(), id: 'blank', updatedAt: 99 });
  const notes = [blank, note('old', 10), note('new', 20)];

  assert.equal(pickNoteToReopen('alice', notes).id, 'new');
  rememberLastNote('alice', 'old');
  assert.equal(pickNoteToReopen('alice', notes).id, 'old');
  assert.equal(pickNoteToReopen('bob', notes).id, 'new');

  rememberLastNote('alice', 'deleted-elsewhere');
  assert.equal(pickNoteToReopen('alice', notes).id, 'new');
  assert.equal(pickNoteToReopen('alice', [blank]).id, 'blank');
  assert.equal(pickNoteToReopen('alice', []), null);
});

test('only notes without title, text, tags or images count as blank', () => {
  assert.equal(isBlankNote(makeNote()), true);
  assert.equal(isBlankNote({ ...makeNote(), title: 'SQL' }), false);
  assert.equal(isBlankNote({ ...makeNote(), content: '<p>x</p>' }), false);
  assert.equal(isBlankNote({ ...makeNote(), tags: ['sql'] }), false);
  assert.equal(isBlankNote({ ...makeNote(), content: '<figure><img data-image-id="x"></figure>' }), false);
});
