// Regression E2E: Notes cloud migration must not run concurrently for one UID in one tab.
// Covers the 409 ALREADY_EXISTS duplicate migration commit (React StrictMode effect replay),
// `online` re-triggers, remote-newer data preservation (K2) and UID isolation after sign-out.
// Runs only against isolated local emulators + Vite dev (StrictMode). Requires Java and
// FIREBASE_CLI_PATH (installed firebase-tools lib/bin/firebase.js); never uses `npx --yes`.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const PROJECT_ID = 'demo-zerocoder-r2';
const PORTS = { auth: 19099, fs: 18080, hub: 14400, log: 14500, vite: 4177 };
const AUTH_URL = `http://127.0.0.1:${PORTS.auth}`;
const FS_URL = `http://127.0.0.1:${PORTS.fs}`;
const BASE_URL = `http://127.0.0.1:${PORTS.vite}`;
const PASSWORD = 'NotesMigrationRace123!';
const CHROME_PATH = process.env.CHROME_PATH || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
const user = (k) => ({ uid: `notes-race-${k}-0001`, email: `notes.race.${k}@example.com` });
const USERS = { strict: user('strict'), conflict: user('conflict'), online: user('online'), switchA: user('switch-a'), switchB: user('switch-b'), s8Seq: user('s8-seq'), keepEdit: user('keep-edit'), keepEditReal: user('keep-edit-real'), rapidEdit: user('rapid-edit'), extDev: user('ext-dev'), dedup: user('dedup'), i1Race: user('i1-race') };
const k1 = (id) => ({ id, title: 'Race title', content: '<p>Race body</p>', tags: ['race'], source: null, createdAt: 1797000000000, updatedAt: 1797000001000, revision: 1, imageIds: [] });

const portBusy = (p) => spawnSync(process.platform === 'win32' ? 'netstat' : 'lsof', process.platform === 'win32' ? ['-ano'] : ['-nP', `-iTCP:${p}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' }).stdout
  .split(/\r?\n/).some((l) => (process.platform === 'win32' ? l.includes(`127.0.0.1:${p} `) && l.includes('LISTENING') : l.trim() !== ''));
async function reachable(url) { try { return (await fetch(url, { signal: AbortSignal.timeout(1500) })).status > 0; } catch { return false; } }
async function waitFor(label, fn, ms, logs) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return; await new Promise((r) => setTimeout(r, 300)); }
  throw new Error(`Timed out waiting for ${label}\n${(logs?.() || '').slice(-2000)}`);
}
const docUrl = (path) => `${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`;
async function patchDoc(path, fields) {
  const r = await fetch(docUrl(path), { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  assert.equal(r.ok, true, `seed ${path}: ${r.status}`);
}
async function listNotes(uid) {
  const r = await fetch(docUrl(`users/${uid}/notes`), { headers: { Authorization: 'Bearer owner' } });
  assert.equal(r.ok, true);
  const val = (x) => ('stringValue' in x ? x.stringValue : 'integerValue' in x ? Number(x.integerValue) : 'nullValue' in x ? null : 'arrayValue' in x ? (x.arrayValue.values || []).map(val) : x);
  return ((await r.json()).documents || []).map((d) => ({ docId: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)])) }));
}
const S = (v) => ({ stringValue: v });

async function seedUser(u) {
  const r = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
    method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: u.uid, email: u.email, password: PASSWORD, emailVerified: true }),
  });
  assert.equal(r.ok, true, `seed auth ${u.email}`);
  await patchDoc(`users/${u.uid}`, { uid: S(u.uid), email: S(u.email), username: S(u.uid) });
  await patchDoc(`user_access/${u.uid}`, { uid: S(u.uid), email: S(u.email), code: S('Gray') });
  await patchDoc(`authorized_emails/${u.email}`, { email: S(u.email), code: S('Gray'), addedBy: S(u.uid) });
}

/** Network probe for one page: notes commits (REST transactions), notes transaction reads, quiet detection. */
function probe(page, uid) {
  const st = { commits: [], reads: 0, last: Date.now(), hold: null };
  const notesPath = (body, who = uid) => body.includes(`/documents/users/${who}/notes/`);
  page.on('request', (rq) => {
    const u = rq.url();
    if (!u.startsWith(FS_URL)) return;
    const body = rq.postData() || '';
    if (u.includes('/documents:batchGet') && notesPath(body)) { st.reads += 1; st.last = Date.now(); }
    if (u.includes('/documents:commit') && body.includes('/notes/')) {
      const c = { owner: (body.match(/\/documents\/users\/([^/]+)\/notes\//) || [])[1], status: null, code: null, at: Date.now() };
      st.commits.push(c);
      st.last = Date.now();
      rq.response().then(async (r) => {
        c.status = r ? r.status() : 'failed';
        if (r && r.status() >= 400) {
          try { c.code = JSON.parse(await r.text())?.error?.status || null; } catch { c.code = null; }
        }
        st.last = Date.now();
      }).catch(() => { c.status = 'failed'; });
    }
  });
  return st;
}
async function holdFirst(context, uid, kind) {
  let release;
  const released = new Promise((r) => { release = r; });
  let engaged;
  const engagedP = new Promise((r) => { engaged = r; });
  const ctl = { release: () => release(), engagedP, engaged: false };
  await context.route(`${FS_URL}/**`, async (route) => {
    const rq = route.request();
    const hit = rq.url().includes(kind === 'commit' ? '/documents:commit' : '/documents:batchGet') && (rq.postData() || '').includes(`/documents/users/${uid}/notes/`);
    if (hit && !ctl.engaged) { ctl.engaged = true; engaged(); await released; }
    return route.continue();
  });
  return ctl;
}
async function quiet(st, ms = 3000, max = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < max) {
    if (Date.now() - st.last >= ms && st.commits.every((c) => c.status !== null)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Notes Firestore traffic did not settle within 30s');
}
async function signIn(page, u) {
  await page.fill('input[type="email"]', u.email);
  await page.click('button[type="submit"]');
  await page.waitForSelector('input[type="password"]', { timeout: 15000 });
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForSelector('[data-testid="home-course-card-database"]', { timeout: 20000 });
}
async function openWithLocalNotes(browser, u, notes) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('blockedbyclient'));
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ key, notes }) => localStorage.setItem(key, JSON.stringify(notes)), { key: `zerocoder_notes_${u.uid}`, notes });
  return { context, page };
}

// Used by Cases 5 & 6 to defer `subscribeNotesFromFirestore` delivery and track delivered snapshots.
async function installNotesSyncDefer(context, page) {
  await page.addInitScript(() => {
    globalThis.__zcDelayNotesSync = true;
    globalThis.__zcDeferredNotesSyncs = [];
    globalThis.__zcNotesSnapshotDeferredCount = 0;
    globalThis.__zcNotesSnapshotDeliveredCount = 0;
    globalThis.__zcFlushNotesSyncs = () => {
      globalThis.__zcDelayNotesSync = false;
      const q = globalThis.__zcDeferredNotesSyncs || [];
      globalThis.__zcDeferredNotesSyncs = [];
      q.forEach((fn) => fn());
    };
  });
  await context.route(`${BASE_URL}/src/utils/notesStorage.js*`, async (route) => {
    const res = await route.fetch();
    const text = await res.text();
    const target = 'onSync(remoteNotes, deletedIds);';
    assert.ok(text.includes(target), 'notesStorage.js missing onSync(remoteNotes, deletedIds)');
    const patched = text.replace(
      target,
      'if (globalThis.__zcDelayNotesSync) { globalThis.__zcNotesSnapshotDeferredCount = (globalThis.__zcNotesSnapshotDeferredCount || 0) + 1; (globalThis.__zcDeferredNotesSyncs = globalThis.__zcDeferredNotesSyncs || []).push(() => { globalThis.__zcNotesSnapshotDeliveredCount = (globalThis.__zcNotesSnapshotDeliveredCount || 0) + 1; onSync(remoteNotes, deletedIds); }); } else { globalThis.__zcNotesSnapshotDeliveredCount = (globalThis.__zcNotesSnapshotDeliveredCount || 0) + 1; onSync(remoteNotes, deletedIds); }'
    );
    await route.fulfill({ response: res, body: patched });
  });
}

// Holds the first matching /Write/channel or /documents:commit POST whose body contains `needle`, and records Write/channel commits.
async function setupWriteHoldAndProbe(context, page, uid, needle) {
  let release;
  const released = new Promise((r) => { release = r; });
  let engaged;
  const engagedP = new Promise((r) => { engaged = r; });
  const ctl = { release: () => release(), engagedP, engaged: false, armed: true, streamWrites: [] };
  await context.route(`${FS_URL}/**`, async (route) => {
    const rq = route.request();
    const u = rq.url();
    const isWritePost = (u.includes('/Write/channel') || u.includes('/documents:commit')) && rq.method() === 'POST';
    if (ctl.armed && isWritePost) {
      const post = rq.postData() || '';
      if (!ctl.engaged && post.includes(needle)) {
        ctl.engaged = true;
        engaged();
        await released;
      }
    }
    return route.continue();
  });
  page.on('request', (rq) => {
    const u = rq.url();
    if (!u.startsWith(FS_URL) || !u.includes('/Write/channel') || rq.method() !== 'POST') return;
    try {
      const params = new URLSearchParams(rq.postData() || '');
      for (const [k, v] of params) {
        if (/^req\d+___data__$/.test(k)) {
          const parsed = JSON.parse(v);
          if (Array.isArray(parsed.writes)) {
            for (const w of parsed.writes) {
              const name = w.update?.name || w.delete || w.transform?.document || '';
              if (name.includes(`/users/${uid}/notes/`)) {
                ctl.streamWrites.push({ docId: name.split('/').pop(), at: Date.now() });
              }
            }
          }
        }
      }
    } catch { /* ignore */ }
  });
  return ctl;
}

// Attach CDP logpoints (used only by Case 6) to attribute every syncNoteToFirestore write to `persist` vs `migration-reconcile`.
async function attachSyncFlowLogpoints(context, page) {
  const flowEvents = [];
  await page.addInitScript(() => {
    globalThis.__zcFlowQueue = [];
    globalThis.__zcActiveFlow = null;
    globalThis.__zcFlowLog = (ev, data) => {
      try { console.debug('[zc-flow]', JSON.stringify({ ev, t: Date.now(), ...data })); } catch { /* ignore */ }
      return false;
    };
  });
  page.on('console', (msg) => {
    const txt = msg.text();
    if (txt.startsWith('[zc-flow] ')) {
      try { flowEvents.push(JSON.parse(txt.slice(10))); } catch { /* ignore */ }
    }
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Debugger.enable');
  const addLp = async (modPath, snippet, occ, cond) => {
    const text = await (await fetch(`${BASE_URL}${modPath}`)).text();
    const lines = text.split('\n');
    const hits = [];
    lines.forEach((l, i) => { if (l.includes(snippet)) hits.push(i); });
    assert.ok(hits.length >= occ, `CDP logpoint snippet not found: ${modPath} :: ${snippet}`);
    const lineNumber = hits[occ - 1];
    const columnNumber = lines[lineNumber].indexOf(snippet);
    const urlRegex = `^${BASE_URL.replace(/[.]/g, '\\.')}${modPath.replace(/[.]/g, '\\.')}(\\?.*)?$`;
    await cdp.send('Debugger.setBreakpointByUrl', { urlRegex, lineNumber, columnNumber, condition: cond });
  };
  await addLp('/src/pages/Notes.jsx', 'syncNoteToFirestore(db, currentUser.uid, active)', 1, `(globalThis.__zcFlowQueue.push('persist'), false)`);
  await addLp('/src/pages/Notes.jsx', 'syncNoteToFirestore(db, uid, note)', 1, `(globalThis.__zcFlowQueue.push('migration-reconcile'), false)`);
  await addLp('/src/pages/Notes.jsx', 'const next = reconcileConflicts(prev);', 1, `((() => { let lsOrigTitle = null, stateOrigTitle = null, lsCopyCount = 0, stateCopyCount = 0; try { const lsArr = JSON.parse(localStorage.getItem('zerocoder_notes_' + uid) || '[]'); const stArr = typeof reconcileConflicts === 'function' ? reconcileConflicts(prev || []) : []; lsOrigTitle = lsArr.find((x) => x && (x.id === 'keep-edit-1' || x.id === 'keep-edit-real-1'))?.title ?? null; stateOrigTitle = stArr.find((x) => x && (x.id === 'keep-edit-1' || x.id === 'keep-edit-real-1'))?.title ?? null; lsCopyCount = lsArr.filter((x) => x && (String(x.id).startsWith('keep-edit-1-conflict-') || String(x.id).startsWith('keep-edit-real-1-conflict-'))).length; stateCopyCount = stArr.filter((x) => x && (String(x.id).startsWith('keep-edit-1-conflict-') || String(x.id).startsWith('keep-edit-real-1-conflict-'))).length; } catch {} return globalThis.__zcFlowLog('s82-reconcile', { lsOrigTitle, stateOrigTitle, lsCopyCount, stateCopyCount }); })())`);
  await addLp('/src/utils/notesStorage.js', 'const imageIds = extractImageIds(note.content).slice(0, 200);', 1, `(globalThis.__zcActiveFlow = (globalThis.__zcFlowQueue.shift() || 'direct'), globalThis.__zcFlowLog('sync-start', { flow: globalThis.__zcActiveFlow, noteId: note.id }))`);
  await addLp('/src/utils/notesStorage.js', 'const existing = snap.exists() ? snap.data() : null;', 1, `globalThis.__zcFlowLog('read-rev', { flow: globalThis.__zcActiveFlow, noteId: note.id, readRev: snap.exists() ? (Number(snap.data().revision) || 1) : null })`);
  await addLp('/src/utils/notesStorage.js', 'tx.set(conflictRef, conflictPayload);', 1, `globalThis.__zcFlowLog('write-conflict', { flow: globalThis.__zcActiveFlow, noteId: note.id })`);
  await addLp('/src/utils/notesStorage.js', 'tx.set(noteRef, payload);', 1, `globalThis.__zcFlowLog('write-orig', { flow: globalThis.__zcActiveFlow, noteId: note.id, nextRevision: payload.revision })`);
  return flowEvents;
}

async function main() {
  const firebaseCli = process.env.FIREBASE_CLI_PATH;
  assert.ok(firebaseCli && existsSync(firebaseCli), 'FIREBASE_CLI_PATH must point to the installed firebase-tools lib/bin/firebase.js');
  assert.ok(existsSync(CHROME_PATH), `Chrome not found at ${CHROME_PATH}`);
  for (const p of Object.values(PORTS)) assert.equal(portBusy(p), false, `Isolated port ${p} is busy; aborting.`);

  const tmpDir = join(os.tmpdir(), `zc-notes-race-${process.pid}-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });
  const cfg = join(tmpDir, 'emulators.json');
  writeFileSync(cfg, JSON.stringify({
    firestore: { rules: join(process.cwd(), 'firestore.rules') },
    emulators: { auth: { host: '127.0.0.1', port: PORTS.auth }, firestore: { host: '127.0.0.1', port: PORTS.fs }, hub: { host: '127.0.0.1', port: PORTS.hub }, logging: { host: '127.0.0.1', port: PORTS.log }, ui: { enabled: false }, singleProjectMode: true },
  }));
  let emu = null;
  let vite = null;
  let browser = null;
  const results = [];
  try {
    let emuLogs = '';
    emu = spawn(process.execPath, [firebaseCli, 'emulators:start', '--config', cfg, '--project', PROJECT_ID, '--only', 'auth,firestore'], { cwd: tmpDir, stdio: 'pipe', env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' } });
    emu.stdout.on('data', (d) => { emuLogs += d; }); emu.stderr.on('data', (d) => { emuLogs += d; });
    await waitFor('emulators', async () => (await reachable(`${AUTH_URL}/`)) && (await reachable(`${FS_URL}/`)), 120000, () => emuLogs);
    await patchDoc('settings/auth', { schemaVersion: { integerValue: '2' }, bypassGrayCode: { booleanValue: false } });
    for (const u of Object.values(USERS)) await seedUser(u);

    let viteLogs = '';
    vite = spawn(process.execPath, [join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(PORTS.vite), '--strictPort', '--mode', 'local-emulator', '--clearScreen', 'false'], {
      stdio: 'pipe',
      env: {
        ...process.env, VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true', VITE_AUTH_EMULATOR_URL: AUTH_URL,
        VITE_FIRESTORE_EMULATOR_HOST: '127.0.0.1', VITE_FIRESTORE_EMULATOR_PORT: String(PORTS.fs),
        FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${PORTS.auth}`, FIRESTORE_EMULATOR_HOST: `127.0.0.1:${PORTS.fs}`,
        VITE_IMAGES_ENABLED: 'false', VITE_IMAGES_WORKER_URL: '', VITE_LOCAL_PREAUTH_URL: '',
      },
    });
    vite.stdout.on('data', (d) => { viteLogs += d; }); vite.stderr.on('data', (d) => { viteLogs += d; });
    await waitFor('vite', () => reachable(`${BASE_URL}/auth`), 60000, () => viteLogs);
    browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });

    const run = async (name, fn) => {
      try { await fn(); results.push(`${name}: PASS`); } catch (err) { results.push(`${name}: FAIL — ${err.message.split('\n')[0]}`); }
    };

    // 1. StrictMode effect replay: the first migration commit is held so a racing second run would
    //    commit `currentDocument.exists=false` behind it and receive 409 ALREADY_EXISTS.
    await run('1. StrictMode login runs one migration (no 409)', async () => {
      const u = USERS.strict;
      const { context, page } = await openWithLocalNotes(browser, u, [k1('race-strict-1')]);
      const st = probe(page, u.uid);
      const hold = await holdFirst(context, u.uid, 'commit');
      await signIn(page, u);
      await Promise.race([hold.engagedP, new Promise((r) => setTimeout(r, 10000))]);
      assert.equal(hold.engaged, true, 'Case 1 hold on first commit did not engage');
      await page.waitForTimeout(1500);
      hold.release();
      await quiet(st);
      const docs = await listNotes(u.uid);
      await context.close();
      assert.equal(st.commits.filter((c) => c.status === 409).length, 0, `notes commit 409 count (statuses: ${st.commits.map((c) => c.status)})`);
      assert.equal(st.reads, 1, `exactly one migration transaction read expected, got ${st.reads}`);
      assert.equal(docs.length, 1);
      assert.equal(docs[0].revision, 1);
      assert.equal(docs[0].updatedAt, 1797000001000);
      assert.equal(docs[0].content, '<p>Race body</p>');
    });

    // 2. Remote-newer note (K2): migration must skip; the newer remote document must survive untouched.
    await run('2. Remote-newer note is preserved, one conflict copy', async () => {
      const u = USERS.conflict;
      const id = 'race-conflict-1';
      const remote = { id: S(id), ownerUid: S(u.uid), title: S('Remote newer'), content: S('<p>Remote newer</p>'), tags: { arrayValue: {} }, source: { nullValue: null }, createdAt: { integerValue: '1797000000000' }, updatedAt: { integerValue: '1797000900000' }, revision: { integerValue: '3' }, imageIds: { arrayValue: {} } };
      await patchDoc(`users/${u.uid}/notes/${id}`, remote);
      const { context, page } = await openWithLocalNotes(browser, u, [{ ...k1(id), title: 'Local older', content: '<p>Local older</p>' }]);
      const st = probe(page, u.uid);
      await signIn(page, u);
      await page.waitForTimeout(1000);
      await quiet(st);
      await page.waitForTimeout(1500); // stream writes (setDoc) are not REST commits
      const docs = await listNotes(u.uid);
      await context.close();
      const orig = docs.find((d) => d.docId === id);
      assert.equal(orig.content, '<p>Remote newer</p>', 'remote-newer content must not be overwritten');
      assert.equal(orig.title, 'Remote newer');
      assert.equal(orig.revision, 3);
      assert.equal(orig.updatedAt, 1797000900000);
      const copies = docs.filter((d) => d.docId.startsWith(`${id}-conflict-`));
      assert.equal(copies.length, 1, `exactly one conflict copy expected, got ${copies.length}`);
      assert.equal(copies[0].conflictOf, id);
    });

    // 3. `online` while the migration is in flight must join it, not start a parallel run.
    await run('3. online event during migration joins the in-flight run', async () => {
      const u = USERS.online;
      const { context, page } = await openWithLocalNotes(browser, u, [k1('race-online-1')]);
      const st = probe(page, u.uid);
      const hold = await holdFirst(context, u.uid, 'read');
      await signIn(page, u);
      await Promise.race([hold.engagedP, new Promise((r) => setTimeout(r, 10000))]);
      assert.equal(hold.engaged, true, 'Case 3 hold on first read did not engage');
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.waitForTimeout(1500);
      hold.release();
      await quiet(st);
      await context.close();
      assert.equal(st.reads, 1, `exactly one migration transaction read expected, got ${st.reads}`);
      assert.equal(st.commits.filter((c) => c.status === 409).length, 0);
    });

    // 4. Sign-out + other UID while the old migration is in flight: nothing of A reaches B.
    await run('4. Account switch during migration keeps UID isolation', async () => {
      const a = USERS.switchA;
      const b = USERS.switchB;
      const { context, page } = await openWithLocalNotes(browser, a, [k1('race-switch-a-1')]);
      const st = probe(page, a.uid);
      const hold = await holdFirst(context, a.uid, 'read');
      await signIn(page, a);
      await Promise.race([hold.engagedP, new Promise((r) => setTimeout(r, 10000))]);
      assert.equal(hold.engaged, true, 'Case 4 hold on first read did not engage');
      const signOutBtn = page.locator('button[title="Sign Out"], button[aria-label="Sign Out"]').first();
      await signOutBtn.click();
      await page.waitForURL('**/auth', { timeout: 15000 });
      await signIn(page, b);
      hold.release();
      await quiet(st);
      await page.waitForTimeout(1000);
      const localB = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), `zerocoder_notes_${b.uid}`);
      const docsB = await listNotes(b.uid);
      await context.close();
      assert.equal(localB.some((n) => String(n.id).startsWith('race-switch-a')), false, 'A notes leaked into B localStorage');
      assert.equal(docsB.length, 0, 'A data leaked into B Firestore');
      assert.equal(st.commits.filter((c) => c.owner === b.uid).length, 0);
    });

    // 5. Sequential K2 sync (S8): while onSnapshot delivery is deferred, an `online` re-run after Run 1
    //    must preserve the newer remote document (rev 3) and leave exactly one conflict copy.
    await run('5. Sequential K2 sync (S8) preserves remote-newer doc and creates one conflict copy', async () => {
      const u = USERS.s8Seq;
      const id = 's8-seq-1';
      await patchDoc(`users/${u.uid}/notes/${id}`, {
        id: S(id), ownerUid: S(u.uid), title: S('K2 remote title'), content: S('<p>K2 remote newer</p>'),
        tags: { arrayValue: { values: [S('k2')] } }, source: { nullValue: null },
        createdAt: { integerValue: '1797000000000' }, updatedAt: { integerValue: '1797000900000' },
        revision: { integerValue: '3' }, imageIds: { arrayValue: {} },
      });
      const localOlder = { id, title: 'K2 local title', content: '<p>K2 local older</p>', tags: ['k2'], source: null, createdAt: 1797000000000, updatedAt: 1797000001000, revision: 1, imageIds: [] };
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('blockedbyclient'));
      const page = await context.newPage();
      await installNotesSyncDefer(context, page);
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(({ key, notes }) => localStorage.setItem(key, JSON.stringify(notes)), { key: `zerocoder_notes_${u.uid}`, notes: [localOlder] });
      const st = probe(page, u.uid);
      await signIn(page, u);
      await waitFor('S8 run 1 tx', () => st.reads >= 1, 15000);
      await quiet(st, 2000, 30000);
      await page.waitForTimeout(1000);
      const deferredBeforeRun2 = await page.evaluate(() => ({
        deferred: globalThis.__zcNotesSnapshotDeferredCount || 0,
        delivered: globalThis.__zcNotesSnapshotDeliveredCount || 0,
      }));
      assert.ok(deferredBeforeRun2.deferred >= 1, `onSnapshot must be deferred (deferred=${deferredBeforeRun2.deferred})`);
      assert.equal(deferredBeforeRun2.delivered, 0, 'onSnapshot must not be delivered before Run 2');
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await waitFor('S8 run 2 tx', () => st.reads >= 2, 15000);
      await quiet(st, 2500, 30000);
      await page.evaluate(() => globalThis.__zcFlushNotesSyncs?.());
      await quiet(st, 2000, 30000);
      const docs = await listNotes(u.uid);
      await context.close();
      const orig = docs.find((d) => d.docId === id);
      assert.equal(orig.revision, 3, `remote revision overwritten to ${orig.revision}`);
      assert.equal(orig.title, 'K2 remote title');
      assert.equal(orig.content, '<p>K2 remote newer</p>');
      assert.equal(orig.updatedAt, 1797000900000);
      const copies = docs.filter((d) => d.docId.startsWith(`${id}-conflict-`));
      assert.equal(copies.length, 1, `expected 1 conflict copy, got ${copies.length}`);
      assert.equal(copies[0].conflictOf, id);
    });

    // 6. In-flight UI edit during S8-2 conflict sync must keep the new user edit in state & localStorage
    //    AND neither persist() nor subsequent online reconcile may overwrite the remote-newer document.
    await run('6. In-flight UI edit during conflict sync keeps edit and never overwrites remote', async () => {
      const u = USERS.keepEdit;
      const id = 'keep-edit-1';
      const now = Date.now();
      const remoteUpdatedAt = now + 3_600_000;
      const remoteTitle = 'K2 remote title';
      const remoteContent = '<p>K2 remote newer</p>';
      await patchDoc(`users/${u.uid}/notes/${id}`, {
        id: S(id), ownerUid: S(u.uid), title: S(remoteTitle), content: S(remoteContent),
        tags: { arrayValue: { values: [S('k2')] } }, source: { nullValue: null },
        createdAt: { integerValue: String(now - 120_000) }, updatedAt: { integerValue: String(remoteUpdatedAt) },
        revision: { integerValue: '3' }, imageIds: { arrayValue: {} },
      });
      const localOlder = { id, title: 'K2 local title', content: '<p>K2 local older</p>', tags: ['k2'], source: null, createdAt: now - 120_000, updatedAt: now - 60_000, revision: 1, imageIds: [] };
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('blockedbyclient'));
      const page = await context.newPage();
      await installNotesSyncDefer(context, page);
      const flowEvents = await attachSyncFlowLogpoints(context, page);
      const writeCtl = await setupWriteHoldAndProbe(context, page, u.uid, `${id}-conflict-`);
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(({ key, notes }) => localStorage.setItem(key, JSON.stringify(notes)), { key: `zerocoder_notes_${u.uid}`, notes: [localOlder] });
      const st = probe(page, u.uid);
      await signIn(page, u);
      await Promise.race([writeCtl.engagedP, new Promise((r) => setTimeout(r, 15000))]);
      assert.equal(writeCtl.engaged, true, 'Case 6 hold on conflict copy Write/channel did not engage');

      // While migration step 3 syncNoteToFirestore response is held, edit the note via Floating Notes UI
      await page.click('button[aria-label="Open Notes"]');
      await page.waitForSelector('input[aria-label="Note title"]', { timeout: 5000 });
      const titleBeforeEdit = await page.locator('input[aria-label="Note title"]').inputValue();
      assert.equal(titleBeforeEdit, 'K2 local title', `expected K2 local title before edit, got ${titleBeforeEdit}`);
      const userEditedTitle = 'User In-Flight Edit';
      await page.fill('input[aria-label="Note title"]', userEditedTitle);
      await page.waitForTimeout(750); // allow 450ms debounce to enqueue persist() behind migration sync

      // Release held conflict write -> migration step 3 reconciles -> queued persist() runs
      writeCtl.release();
      await quiet(st, 2000, 30000);
      await page.waitForTimeout(1500);
      await page.click('.zc-notes-panel-controls button.zc-notes-library-toggle');
      await page.waitForTimeout(200);
      const afterRun1 = await page.evaluate(({ key, noteId, editedTitle }) => {
        const ls = JSON.parse(localStorage.getItem(key) || '[]');
        const listTitles = [...document.querySelectorAll('.zc-notes-list .zc-note-list-item strong')].map((el) => el.textContent || '');
        return {
          uiTitle: document.querySelector('input[aria-label="Note title"]')?.value || null,
          lsHasEditedTitle: ls.some((n) => String(n.title || '').startsWith(editedTitle)),
          uiHasEditedTitle: listTitles.some((t) => t.includes(editedTitle)) || document.querySelector('input[aria-label="Note title"]')?.value === editedTitle,
          lsCopyCount: ls.filter((n) => String(n.id).startsWith(`${noteId}-conflict-`)).length,
        };
      }, { key: `zerocoder_notes_${u.uid}`, noteId: id, editedTitle: userEditedTitle });

      // Trigger another `online` reconcile and check after settle
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await quiet(st, 2000, 30000);
      await page.waitForTimeout(1500);
      const beforeFlush = await page.evaluate(({ key, noteId, editedTitle }) => {
        const ls = JSON.parse(localStorage.getItem(key) || '[]');
        const listTitles = [...document.querySelectorAll('.zc-notes-list .zc-note-list-item strong')].map((el) => el.textContent || '');
        return {
          uiTitle: document.querySelector('input[aria-label="Note title"]')?.value || null,
          lsHasEditedTitle: ls.some((n) => String(n.title || '').startsWith(editedTitle)),
          uiHasEditedTitle: listTitles.some((t) => t.includes(editedTitle)) || document.querySelector('input[aria-label="Note title"]')?.value === editedTitle,
          lsCopyCount: ls.filter((n) => String(n.id).startsWith(`${noteId}-conflict-`)).length,
        };
      }, { key: `zerocoder_notes_${u.uid}`, noteId: id, editedTitle: userEditedTitle });

      await page.evaluate(() => globalThis.__zcFlushNotesSyncs?.());
      await quiet(st, 2000, 30000);
      const afterFlush = await page.evaluate(({ key, noteId, editedTitle }) => {
        const ls = JSON.parse(localStorage.getItem(key) || '[]');
        const listTitles = [...document.querySelectorAll('.zc-notes-list .zc-note-list-item strong')].map((el) => el.textContent || '');
        return {
          lsHasEditedTitle: ls.some((n) => String(n.title || '').startsWith(editedTitle)),
          uiHasEditedTitle: listTitles.some((t) => t.includes(editedTitle)) || document.querySelector('input[aria-label="Note title"]')?.value === editedTitle,
          lsCopyCount: ls.filter((n) => String(n.id).startsWith(`${noteId}-conflict-`)).length,
        };
      }, { key: `zerocoder_notes_${u.uid}`, noteId: id, editedTitle: userEditedTitle });
      const docs = await listNotes(u.uid);
      await context.close();

      const origDoc = docs.find((d) => d.docId === id);
      const s82Ev = flowEvents.find((e) => e.ev === 's82-reconcile');
      const origWrites = flowEvents.filter((e) => e.ev === 'write-orig' && e.noteId === id).map((e) => ({ flow: e.flow, nextRevision: e.nextRevision }));
      const conflictWrites = flowEvents.filter((e) => e.ev === 'write-conflict' && e.noteId === id).map((e) => ({ flow: e.flow }));
      console.log(`Case 6 trace: s82Ev=${JSON.stringify(s82Ev)} origWrites=${JSON.stringify(origWrites)} conflictWrites=${JSON.stringify(conflictWrites)} afterRun1=${JSON.stringify(afterRun1)} beforeFlush=${JSON.stringify(beforeFlush)} afterFlush=${JSON.stringify(afterFlush)} remoteRev=${origDoc?.revision}`);

      // Checkpoint 1 (§1.2): S8-2 reconcile preserved the in-flight edit in BOTH state & localStorage and added a conflict copy
      assert.ok(s82Ev, 'Case 6 S8-2 reconcile logpoint did not fire');
      assert.equal(s82Ev.lsOrigTitle, userEditedTitle, `S8-2 overwrote in-flight localStorage edit (${s82Ev.lsOrigTitle})`);
      assert.equal(s82Ev.stateOrigTitle, userEditedTitle, `S8-2 overwrote in-flight state edit (${s82Ev.stateOrigTitle})`);
      assert.ok(s82Ev.lsCopyCount >= 1 && s82Ev.stateCopyCount >= 1, 'S8-2 missing conflict copy at reconcile');

      // Checkpoint 2 (§2.2): User edit remains preserved in both state/UI & localStorage with conflict copy,
      // AND neither persist() nor online reconcile overwrote the remote-newer document.
      assert.equal(afterRun1.lsHasEditedTitle, true, 'localStorage lost user edit after Run1+persist');
      assert.equal(afterRun1.uiHasEditedTitle, true, 'UI/state lost user edit after Run1+persist');
      assert.equal(beforeFlush.lsHasEditedTitle, true, 'localStorage lost user edit after online reconcile');
      assert.equal(beforeFlush.uiHasEditedTitle, true, 'UI/state lost user edit after online reconcile');
      assert.equal(afterFlush.lsHasEditedTitle, true, 'localStorage lost user edit after onSnapshot flush');
      assert.equal(afterFlush.uiHasEditedTitle, true, 'UI/state lost user edit after onSnapshot flush');
      assert.ok(afterFlush.lsCopyCount >= 1, 'conflict copy missing from localStorage');

      assert.equal(origWrites.length, 0, `original remote note overwritten by flows=${JSON.stringify(origWrites)}`);
      assert.equal(conflictWrites.length, 2, `expected 2 conflict writes (migration + persist, 0 on extra online), got ${JSON.stringify(conflictWrites)}`);
      assert.equal(origDoc.revision, 3, `remote revision changed to ${origDoc.revision}`);
      assert.equal(origDoc.title, remoteTitle);
      assert.equal(origDoc.content, remoteContent);
      assert.equal(origDoc.updatedAt, remoteUpdatedAt);
      const copies = docs.filter((d) => d.docId.startsWith(`${id}-conflict-`));
      assert.ok(copies.some((c) => c.title.startsWith(userEditedTitle) && c.conflictOf === id), 'user edited conflict copy missing in Firestore');
      assert.ok(copies.some((c) => c.title.startsWith('K2 local title') && c.conflictOf === id), 'old local conflict copy missing in Firestore');
    });

    // 6b. Real-world timestamp order (remote now-30s rev 3, local now-60s rev 1, user edit at now):
    //     must preserve edit AND never overwrite remote document regardless of updatedAt clock order.
    await run('6b. Real-world clock conflict during in-flight UI edit preserves edit and never overwrites remote', async () => {
      const u = USERS.keepEditReal;
      const id = 'keep-edit-real-1';
      const now = Date.now();
      const remoteUpdatedAt = now - 30_000;
      const remoteTitle = 'K2 remote title';
      const remoteContent = '<p>K2 remote newer</p>';
      await patchDoc(`users/${u.uid}/notes/${id}`, {
        id: S(id), ownerUid: S(u.uid), title: S(remoteTitle), content: S(remoteContent),
        tags: { arrayValue: { values: [S('k2')] } }, source: { nullValue: null },
        createdAt: { integerValue: String(now - 120_000) }, updatedAt: { integerValue: String(remoteUpdatedAt) },
        revision: { integerValue: '3' }, imageIds: { arrayValue: {} },
      });
      const localOlder = { id, title: 'K2 local title', content: '<p>K2 local older</p>', tags: ['k2'], source: null, createdAt: now - 120_000, updatedAt: now - 60_000, revision: 1, imageIds: [] };
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('blockedbyclient'));
      const page = await context.newPage();
      await installNotesSyncDefer(context, page);
      const flowEvents = await attachSyncFlowLogpoints(context, page);
      const writeCtl = await setupWriteHoldAndProbe(context, page, u.uid, `${id}-conflict-`);
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(({ key, notes }) => localStorage.setItem(key, JSON.stringify(notes)), { key: `zerocoder_notes_${u.uid}`, notes: [localOlder] });
      const st = probe(page, u.uid);
      await signIn(page, u);
      await Promise.race([writeCtl.engagedP, new Promise((r) => setTimeout(r, 15000))]);
      assert.equal(writeCtl.engaged, true, 'Case 6b hold on conflict copy write did not engage');

      await page.click('button[aria-label="Open Notes"]');
      await page.waitForSelector('input[aria-label="Note title"]', { timeout: 5000 });
      const userEditedTitle = 'User Real-Clock Edit';
      await page.fill('input[aria-label="Note title"]', userEditedTitle);
      await page.waitForTimeout(750);

      writeCtl.release();
      await quiet(st, 2000, 30000);
      await page.waitForTimeout(1500);
      await page.click('.zc-notes-panel-controls button.zc-notes-library-toggle');
      await page.waitForTimeout(200);
      const afterRun1 = await page.evaluate(({ key, editedTitle }) => {
        const ls = JSON.parse(localStorage.getItem(key) || '[]');
        const listTitles = [...document.querySelectorAll('.zc-notes-list .zc-note-list-item strong')].map((el) => el.textContent || '');
        return {
          lsHasEditedTitle: ls.some((n) => String(n.title || '').startsWith(editedTitle)),
          uiHasEditedTitle: listTitles.some((t) => t.includes(editedTitle)) || document.querySelector('input[aria-label="Note title"]')?.value === editedTitle,
        };
      }, { key: `zerocoder_notes_${u.uid}`, editedTitle: userEditedTitle });

      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await quiet(st, 2000, 30000);
      await page.waitForTimeout(1500);
      await page.evaluate(() => globalThis.__zcFlushNotesSyncs?.());
      await quiet(st, 2000, 30000);
      const afterFlush = await page.evaluate(({ key, noteId, editedTitle }) => {
        const ls = JSON.parse(localStorage.getItem(key) || '[]');
        const listTitles = [...document.querySelectorAll('.zc-notes-list .zc-note-list-item strong')].map((el) => el.textContent || '');
        return {
          lsHasEditedTitle: ls.some((n) => String(n.title || '').startsWith(editedTitle)),
          uiHasEditedTitle: listTitles.some((t) => t.includes(editedTitle)) || document.querySelector('input[aria-label="Note title"]')?.value === editedTitle,
          lsCopyCount: ls.filter((n) => n.conflictOf === noteId).length,
        };
      }, { key: `zerocoder_notes_${u.uid}`, noteId: id, editedTitle: userEditedTitle });
      const docs = await listNotes(u.uid);
      await context.close();

      const origDoc = docs.find((d) => d.docId === id);
      const s82Ev = flowEvents.find((e) => e.ev === 's82-reconcile');
      const origWrites = flowEvents.filter((e) => e.ev === 'write-orig' && e.noteId === id).map((e) => ({ flow: e.flow, nextRevision: e.nextRevision }));
      const conflictWrites = flowEvents.filter((e) => e.ev === 'write-conflict' && e.noteId === id).map((e) => ({ flow: e.flow }));
      console.log(`Case 6b trace: origWrites=${JSON.stringify(origWrites)} conflictWrites=${JSON.stringify(conflictWrites)} remoteRev=${origDoc?.revision}`);

      assert.ok(s82Ev, 'Case 6b S8-2 reconcile logpoint did not fire');
      assert.equal(s82Ev.lsOrigTitle, userEditedTitle, `Case 6b S8-2 overwrote localStorage (${s82Ev.lsOrigTitle})`);
      assert.equal(s82Ev.stateOrigTitle, userEditedTitle, `Case 6b S8-2 overwrote state (${s82Ev.stateOrigTitle})`);
      assert.equal(afterRun1.lsHasEditedTitle, true, 'Case 6b localStorage lost user edit');
      assert.equal(afterRun1.uiHasEditedTitle, true, 'Case 6b UI lost user edit');
      assert.equal(afterFlush.lsHasEditedTitle, true, 'Case 6b localStorage lost user edit after flush');
      assert.equal(afterFlush.uiHasEditedTitle, true, 'Case 6b UI lost user edit after flush');
      assert.equal(origWrites.length, 0, `Case 6b remote overwritten by ${JSON.stringify(origWrites)}`);
      assert.equal(origDoc.revision, 3, `Case 6b remote revision changed to ${origDoc.revision}`);
      assert.equal(origDoc.title, remoteTitle);
      assert.equal(origDoc.content, remoteContent);
      assert.equal(origDoc.updatedAt, remoteUpdatedAt);
      const copies = docs.filter((d) => d.conflictOf === id);
      assert.ok(copies.some((c) => c.title.startsWith(userEditedTitle)), 'Case 6b user edit conflict copy missing');
      assert.equal(conflictWrites.length, 2, `Case 6b expected 2 conflict writes, got ${JSON.stringify(conflictWrites)}`);
    });

    // 7. I3: Subsequent edits (3 faster than 450ms debounce, then 3 slower than debounce) create 0 false conflicts.
    await run('7. Sequential UI edits fast (<450ms) and spaced (>450ms) produce 0 conflict copies', async () => {
      const u = USERS.rapidEdit;
      const id = 'rapid-edit-1';
      const baseTime = Date.now() - 30_000;
      await patchDoc(`users/${u.uid}/notes/${id}`, {
        id: S(id), ownerUid: S(u.uid), title: S('Same Base'), content: S('<p>Same base body</p>'),
        tags: { arrayValue: {} }, source: { nullValue: null },
        createdAt: { integerValue: String(baseTime) }, updatedAt: { integerValue: String(baseTime) },
        revision: { integerValue: '1' }, imageIds: { arrayValue: {} },
      });
      const localSame = { id, title: 'Same Base', content: '<p>Same base body</p>', tags: [], source: null, createdAt: baseTime, updatedAt: baseTime, revision: 1, imageIds: [] };
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('blockedbyclient'));
      const page = await context.newPage();
      const flowEvents = await attachSyncFlowLogpoints(context, page);
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(({ key, notes }) => localStorage.setItem(key, JSON.stringify(notes)), { key: `zerocoder_notes_${u.uid}`, notes: [localSame] });
      const st = probe(page, u.uid);
      await signIn(page, u);
      await quiet(st, 2000, 30000);
      await page.click('button[aria-label="Open Notes"]');
      await page.waitForSelector('input[aria-label="Note title"]', { timeout: 5000 });

      // 3 edits faster than 450ms debounce
      for (let i = 1; i <= 3; i++) {
        await page.fill('input[aria-label="Note title"]', `Rapid ${i}`);
        await page.waitForTimeout(100);
      }
      await quiet(st, 2000, 30000);
      await page.waitForTimeout(1200);

      // 3 edits slower than 450ms debounce
      for (let i = 1; i <= 3; i++) {
        await page.fill('input[aria-label="Note title"]', `Spaced ${i}`);
        await page.locator('.zc-notes-editor').fill(`<p>Spaced body ${i}</p>`);
        await page.waitForTimeout(1100);
        await quiet(st, 1500, 30000);
      }
      const localFinal = await page.evaluate(({ key, noteId }) => JSON.parse(localStorage.getItem(key) || '[]').find((n) => n.id === noteId), { key: `zerocoder_notes_${u.uid}`, noteId: id });
      const docs = await listNotes(u.uid);
      await context.close();

      const origWrites = flowEvents.filter((e) => e.ev === 'write-orig' && e.noteId === id);
      const conflictWrites = flowEvents.filter((e) => e.ev === 'write-conflict' && e.noteId === id);
      const origDoc = docs.find((d) => d.docId === id);
      assert.equal(docs.filter((d) => d.conflictOf === id).length, 0, 'false conflict copies created during normal edits');
      assert.equal(conflictWrites.length, 0);
      assert.ok(origWrites.length >= 4, `expected at least 4 sequential writes, got ${origWrites.length}`);
      origWrites.forEach((w, idx) => assert.equal(w.nextRevision, idx + 2, `write ${idx + 1} nextRevision mismatch`));
      assert.equal(origDoc.revision, 1 + origWrites.length);
      assert.equal(origDoc.title, 'Spaced 3');
      assert.equal(localFinal.title, 'Spaced 3');
      assert.equal(origDoc.content, localFinal.content);
    });

    // 8. I1/I2: External device commits newer revision before onSnapshot arrives -> Tab A edit yields conflict copy.
    await run('8. External device write before onSnapshot preserves remote rev 2 and saves Tab A edit as conflict copy', async () => {
      const u = USERS.extDev;
      const id = 'ext-dev-1';
      const now = Date.now();
      await patchDoc(`users/${u.uid}/notes/${id}`, {
        id: S(id), ownerUid: S(u.uid), title: S('Shared v1'), content: S('<p>Shared v1</p>'),
        tags: { arrayValue: {} }, source: { nullValue: null },
        createdAt: { integerValue: String(now - 90_000) }, updatedAt: { integerValue: String(now - 60_000) },
        revision: { integerValue: '1' }, imageIds: { arrayValue: {} },
      });
      const localBase = { id, title: 'Shared v1', content: '<p>Shared v1</p>', tags: [], source: null, createdAt: now - 90_000, updatedAt: now - 60_000, revision: 1, imageIds: [] };
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('blockedbyclient'));
      const page = await context.newPage();
      await installNotesSyncDefer(context, page);
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(({ key, notes }) => localStorage.setItem(key, JSON.stringify(notes)), { key: `zerocoder_notes_${u.uid}`, notes: [localBase] });
      const st = probe(page, u.uid);
      await signIn(page, u);
      await quiet(st, 2000, 30000);

      // Other device writes rev 2 BEFORE deferred onSnapshot is delivered to Tab A
      const extUpdatedAt = now - 20_000;
      await patchDoc(`users/${u.uid}/notes/${id}`, {
        id: S(id), ownerUid: S(u.uid), title: S('External Device v2'), content: S('<p>External Device body</p>'),
        tags: { arrayValue: {} }, source: { nullValue: null },
        createdAt: { integerValue: String(now - 90_000) }, updatedAt: { integerValue: String(extUpdatedAt) },
        revision: { integerValue: '2' }, imageIds: { arrayValue: {} },
      });

      await page.click('button[aria-label="Open Notes"]');
      await page.waitForSelector('input[aria-label="Note title"]', { timeout: 5000 });
      await page.fill('input[aria-label="Note title"]', 'Tab A Unsynced Edit');
      await page.waitForTimeout(1200);
      await quiet(st, 2000, 30000);
      await page.evaluate(() => globalThis.__zcFlushNotesSyncs?.());
      await quiet(st, 2000, 30000);
      const docs = await listNotes(u.uid);
      await context.close();

      const origDoc = docs.find((d) => d.docId === id);
      const copies = docs.filter((d) => d.conflictOf === id);
      assert.equal(origDoc.revision, 2, `External device rev 2 overwritten to ${origDoc.revision}`);
      assert.equal(origDoc.title, 'External Device v2');
      assert.equal(origDoc.content, '<p>External Device body</p>');
      assert.equal(copies.length, 1, `expected 1 conflict copy, got ${copies.length}`);
      assert.ok(copies[0].title.startsWith('Tab A Unsynced Edit'));
    });

    // 9. I5: Repeating the same diverging edit creates 1 conflict copy; a different edit creates a 2nd conflict copy.
    await run('9. I5 deduplicates identical conflict resends while preserving distinct edits', async () => {
      const u = USERS.dedup;
      const id = 'dedup-note-1';
      const now = Date.now();
      await patchDoc(`users/${u.uid}/notes/${id}`, {
        id: S(id), ownerUid: S(u.uid), title: S('Remote v3'), content: S('<p>Remote</p>'),
        tags: { arrayValue: {} }, source: { nullValue: null },
        createdAt: { integerValue: String(now - 90_000) }, updatedAt: { integerValue: String(now - 30_000) },
        revision: { integerValue: '3' }, imageIds: { arrayValue: {} },
      });
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('blockedbyclient'));
      const page = await context.newPage();
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      const st = probe(page, u.uid);
      await signIn(page, u);
      await quiet(st, 2000, 30000);

      await page.evaluate(async ({ uid, id, now }) => {
        const { db } = await import('/src/config/firebase.js');
        const { syncNoteToFirestore } = await import('/src/utils/notesStorage.js');
        const editX = { id, title: 'Edit X', content: '<p>X</p>', tags: ['x'], source: null, createdAt: now - 90_000, updatedAt: now, revision: 1, imageIds: [] };
        await syncNoteToFirestore(db, uid, editX);
        await new Promise((r) => setTimeout(r, 60));
        await syncNoteToFirestore(db, uid, { ...editX, updatedAt: now + 60 });
        await syncNoteToFirestore(db, uid, { ...editX, title: 'Edit Y', content: '<p>Y</p>', updatedAt: now + 120 });
      }, { uid: u.uid, id, now });
      await quiet(st, 2000, 30000);
      const docs = await listNotes(u.uid);
      await context.close();

      const origDoc = docs.find((d) => d.docId === id);
      const copies = docs.filter((d) => d.conflictOf === id);
      assert.equal(origDoc.revision, 3, `remote revision overwritten to ${origDoc.revision}`);
      assert.equal(copies.length, 2, `expected 2 conflict copies (1 for Edit X, 1 for Edit Y), got ${copies.length}`);
      assert.ok(copies.some((c) => c.title.startsWith('Edit X')));
      assert.ok(copies.some((c) => c.title.startsWith('Edit Y')));
    });

    // 10. I1-race (§0.2): Device B commits rev 2 AFTER Tab A reads rev 1 and BEFORE Tab A commits.
    await run('10. I1-race on emulator: Device B interleaved write after A read rev 1 preserves B and keeps A in 1 conflict copy', async () => {
      const u = USERS.i1Race;
      const id = 'i1-race-1';
      const now = Date.now();
      await patchDoc(`users/${u.uid}/notes/${id}`, {
        id: S(id), ownerUid: S(u.uid), title: S('Base v1'), content: S('<p>Base v1</p>'),
        tags: { arrayValue: { values: [S('r')] } }, source: { nullValue: null },
        createdAt: { integerValue: String(now - 90_000) }, updatedAt: { integerValue: String(now - 60_000) },
        revision: { integerValue: '1' }, imageIds: { arrayValue: {} },
      });
      const localBase = { id, title: 'Base v1', content: '<p>Base v1</p>', tags: ['r'], source: null, createdAt: now - 90_000, updatedAt: now - 60_000, revision: 1, imageIds: [] };
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort('blockedbyclient'));
      const page = await context.newPage();
      await installNotesSyncDefer(context, page);
      const flowEvents = await attachSyncFlowLogpoints(context, page);
      const writeCtl = await setupWriteHoldAndProbe(context, page, u.uid, id);
      writeCtl.armed = false;
      await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(({ key, notes }) => localStorage.setItem(key, JSON.stringify(notes)), { key: `zerocoder_notes_${u.uid}`, notes: [localBase] });
      const st = probe(page, u.uid);
      await signIn(page, u);
      await quiet(st, 2000, 30000);

      // Arm hold on A's write commit for i1-race-1, then edit in Tab A
      writeCtl.armed = true;
      await page.click('button[aria-label="Open Notes"]');
      await page.waitForSelector('input[aria-label="Note title"]', { timeout: 5000 });
      await page.fill('input[aria-label="Note title"]', 'Tab A Race Edit');
      await Promise.race([writeCtl.engagedP, new Promise((r) => setTimeout(r, 15000))]);
      assert.equal(writeCtl.engaged, true, 'Ca 10 write hold did not engage');

      // Prove attempt 1 of Tab A's edit flow already read base revision 1 BEFORE hold
      const readsBeforeB = flowEvents.filter((e) => e.ev === 'read-rev' && e.noteId === id && e.flow === 'persist');
      assert.ok(readsBeforeB.some((r) => r.readRev === 1), `Ca 10 invalid order: A did not read rev 1 before hold (${JSON.stringify(flowEvents.filter((e) => e.ev === 'read-rev' && e.noteId === id))})`);

      // Device B commits rev 2 via REST while A's commit is held
      await patchDoc(`users/${u.uid}/notes/${id}`, {
        id: S(id), ownerUid: S(u.uid), title: S('Device B Interleaved v2'), content: S('<p>Device B won</p>'),
        tags: { arrayValue: { values: [S('r')] } }, source: { nullValue: null },
        createdAt: { integerValue: String(now - 90_000) }, updatedAt: { integerValue: String(now - 10_000) },
        revision: { integerValue: '2' }, imageIds: { arrayValue: {} },
      });
      const afterB = (await listNotes(u.uid)).find((d) => d.docId === id);
      assert.equal(afterB?.revision, 2, 'Device B commit did not persist rev 2');

      // Release A's commit hold and wait for A's transaction retry & settle BEFORE any resend
      writeCtl.release();
      await quiet(st, 2500, 30000);
      await page.waitForTimeout(1500);

      const docsBeforeResend = await listNotes(u.uid);
      const origBeforeResend = docsBeforeResend.find((d) => d.docId === id);
      const copiesBeforeResend = docsBeforeResend.filter((d) => d.conflictOf === id);
      assert.equal(origBeforeResend.revision, 2, `Device B rev 2 overwritten before resend to ${origBeforeResend.revision}`);
      assert.equal(origBeforeResend.title, 'Device B Interleaved v2');
      assert.equal(copiesBeforeResend.length, 1, `A's first sync must recover from interleaved write and create 1 conflict copy before resend (got ${copiesBeforeResend.length})`);
      assert.ok(copiesBeforeResend[0].title.startsWith('Tab A Race Edit'));
      assert.equal(copiesBeforeResend[0].content, '<p>Base v1</p>', `expected conflict copy content before resend to match Tab A edit (got ${JSON.stringify(copiesBeforeResend[0].content)})`);
      assert.notEqual(copiesBeforeResend[0].content, '<p>Device B won</p>', 'conflict copy content before resend must differ from Device B');

      // Re-send exact same edit A once more to check I5 (idempotent conflict copy)
      await page.evaluate(async ({ uid, id, now }) => {
        const { db } = await import('/src/config/firebase.js');
        const { syncNoteToFirestore } = await import('/src/utils/notesStorage.js');
        await syncNoteToFirestore(db, uid, { id, title: 'Tab A Race Edit', content: '<p>Base v1</p>', tags: ['r'], source: null, createdAt: now - 90_000, updatedAt: now + 500, revision: 1, imageIds: [] });
      }, { uid: u.uid, id, now });
      await quiet(st, 2000, 30000);
      await page.evaluate(() => globalThis.__zcFlushNotesSyncs?.());
      await quiet(st, 2000, 30000);
      const docs = await listNotes(u.uid);
      await context.close();

      const origDoc = docs.find((d) => d.docId === id);
      const copies = docs.filter((d) => d.conflictOf === id);
      const allReads = flowEvents.filter((e) => e.ev === 'read-rev' && e.noteId === id).map((e) => e.readRev);
      const raceCommits = st.commits.map((c) => ({ status: c.status, code: c.code }));
      console.log(`Ca 10 trace: reads=${JSON.stringify(allReads)} raceCommits=${JSON.stringify(raceCommits)} remoteRev=${origDoc?.revision} copies=${copies.length}`);

      assert.equal(origDoc.revision, 2, `Device B rev 2 overwritten to ${origDoc.revision}`);
      assert.equal(origDoc.title, 'Device B Interleaved v2');
      assert.equal(origDoc.content, '<p>Device B won</p>');
      assert.equal(copies.length, 1, `expected 1 conflict copy (including after resend), got ${copies.length}`);
      assert.ok(copies[0].title.startsWith('Tab A Race Edit'));
      assert.equal(copies[0].content, '<p>Base v1</p>', `expected conflict copy content after resend to match Tab A edit (got ${JSON.stringify(copies[0].content)})`);
      assert.notEqual(copies[0].content, '<p>Device B won</p>', 'conflict copy content after resend must differ from Device B');
      assert.ok(allReads.includes(1) && allReads.includes(2), `expected retry read of rev 2 after rev 1 (${JSON.stringify(allReads)})`);
    });
  } finally {
    if (browser) await browser.close().catch(() => {});
    for (const p of [vite, emu]) if (p && p.exitCode === null) p.kill('SIGTERM');
    const t0 = Date.now();
    while (Date.now() - t0 < 20000 && Object.values(PORTS).some(portBusy)) await new Promise((r) => setTimeout(r, 500));
    rmSync(tmpDir, { recursive: true, force: true });
  }
  for (const r of results) console.log(r);
  const failed = results.filter((r) => !r.endsWith('PASS'));
  console.log(failed.length ? 'NOTES_MIGRATION_CONCURRENCY_E2E: FAIL' : 'NOTES_MIGRATION_CONCURRENCY_E2E: PASS');
  if (failed.length) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
