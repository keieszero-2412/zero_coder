import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { SOLE_ADMIN_UID, resolveAccess, basicAccessEnabled } from '../../src/utils/accessPolicy.js';

const ROOT = process.cwd();
let viteServer;

async function loadAuthModule() {
  if (!viteServer) {
    viteServer = await createServer({
      root: ROOT,
      server: { middlewareMode: true },
      appType: 'custom',
      logLevel: 'silent',
    });
  }
  return viteServer.ssrLoadModule('/src/context/AuthContext.jsx');
}

test.after(async () => {
  if (viteServer) await viteServer.close();
});

// Reference sequential logic matching pre-G3 AuthContext.jsx
async function referenceSequentialResolve({ user, readDoc, isStale }) {
  if (!user) return null;
  let tokenResult = typeof user.getIdTokenResult === 'function'
    ? await user.getIdTokenResult().catch(() => ({ claims: {} }))
    : { claims: {} };
  if (user.uid === SOLE_ADMIN_UID && !tokenResult?.claims?.admin && typeof user.getIdTokenResult === 'function') {
    tokenResult = await user.getIdTokenResult(true).catch(() => tokenResult);
  }
  if (isStale()) return null;
  const tokenClaims = tokenResult?.claims || {};
  const isAdmin = user.uid === SOLE_ADMIN_UID && tokenClaims.admin === true;

  try {
    const [userDoc, userAccessDoc] = await Promise.all([
      readDoc(`users/${user.uid}`),
      readDoc(`user_access/${user.uid}`),
    ]);
    if (isStale()) return null;
    const userData = userDoc.exists() ? userDoc.data() : null;
    const accessData = userAccessDoc?.exists() ? userAccessDoc.data() : null;

    const emailLower = (user.email || '').trim().toLowerCase();
    let emailGrant = null;
    let bypass = false;
    if (!accessData && user.emailVerified === true && emailLower) {
      try {
        const snap = await readDoc(`authorized_emails/${emailLower}`);
        if (snap.exists()) emailGrant = snap.data();
      } catch (e) {
        if (e?.code !== 'permission-denied') {
          // match console.error branch without crashing
        }
      }
    }
    if (!accessData && !(user.emailVerified === true && emailGrant)) {
      try {
        const [settingsSnap, bypassSnap] = await Promise.all([
          readDoc('settings/auth').catch(() => null),
          readDoc('authorized_emails/bypass@zerocoder.admin').catch(() => null),
        ]);
        const canonical = settingsSnap?.exists() ? settingsSnap.data() : null;
        const legacy = bypassSnap?.exists() ? bypassSnap.data() : null;
        bypass = basicAccessEnabled(canonical, legacy);
      } catch {}
    }
    if (isStale()) return null;

    const determined = resolveAccess(
      { ...tokenClaims, admin: false, email_verified: Boolean(user.emailVerified) },
      accessData,
      emailGrant,
      bypass
    );

    if (user.uid === SOLE_ADMIN_UID) {
      return {
        uid: user.uid,
        email: user.email,
        emailVerified: Boolean(user.emailVerified),
        username: userData?.username || user.email?.split('@')[0] || 'Zero',
        role: isAdmin ? 'Admin' : 'User',
        colorCode: 'Green',
        adminClaimVerified: isAdmin,
        authorizationStatus: isAdmin ? 'AUTHORIZED' : 'ADMIN_CLAIM_MISSING',
      };
    }
    if (userDoc.exists()) {
      return {
        uid: user.uid,
        email: user.email,
        emailVerified: Boolean(user.emailVerified),
        username: userData.username,
        role: determined.role,
        colorCode: determined.colorCode,
        ...(determined.invalidGrant ? { invalidGrant: true, authorizationStatus: 'INVALID_GRANT' } : {}),
      };
    }
    const defaultUsername = (user.email?.split('@')[0] || 'User').slice(0, 80);
    return {
      uid: user.uid,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      username: defaultUsername,
      role: determined.role,
      colorCode: determined.colorCode,
    };
  } catch {
    if (isStale()) return null;
    if (user.uid === SOLE_ADMIN_UID) {
      const isClaimAdmin = tokenResult?.claims?.admin === true;
      return {
        uid: user.uid,
        email: user.email,
        emailVerified: Boolean(user.emailVerified),
        username: user.email?.split('@')[0] || 'Zero',
        role: isClaimAdmin ? 'Admin' : 'User',
        colorCode: 'Green',
        adminClaimVerified: isClaimAdmin,
        authorizationStatus: isClaimAdmin ? 'AUTHORIZED' : 'ADMIN_CLAIM_MISSING',
      };
    }
    return {
      uid: user.uid,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      username: user.email?.split('@')[0] || 'User',
      role: 'Unavailable',
      colorCode: null,
      authorizationStatus: 'AUTHORIZATION_UNAVAILABLE',
    };
  }
}

function makeSnap(data) {
  return {
    exists: () => data !== null && data !== undefined,
    data: () => data,
  };
}

test('G3 Auth 1-3: permission truth table, error modes, and parallel order permutations match reference', async () => {
  const { resolveSyncedUserParallel } = await loadAuthModule();
  assert.equal(typeof resolveSyncedUserParallel, 'function', 'AuthContext.jsx must export resolveSyncedUserParallel');

  const combinations = [];
  for (const hasUserDoc of [true, false]) {
    for (const access of [null, { code: 'Blue' }, { code: 'Gray' }, { code: 'Red' }, { code: 'BadCode' }]) {
      for (const emailGrant of [null, { code: 'Blue' }]) {
        for (const emailVerified of [true, false]) {
          for (const bypass of [false, true]) {
            combinations.push({ hasUserDoc, access, emailGrant, emailVerified, bypass });
          }
        }
      }
    }
  }

  for (const combo of combinations) {
    const uid = 'uid-test-member';
    const email = 'member@example.com';
    const docsMap = new Map([
      [`users/${uid}`, makeSnap(combo.hasUserDoc ? { username: 'member' } : null)],
      [`user_access/${uid}`, makeSnap(combo.access)],
      [`authorized_emails/${email}`, makeSnap(combo.emailGrant)],
      ['settings/auth', makeSnap({ schemaVersion: 2, bypassGrayCode: combo.bypass })],
      ['authorized_emails/bypass@zerocoder.admin', makeSnap(null)],
    ]);
    const user = { uid, email, emailVerified: combo.emailVerified, getIdTokenResult: async () => ({ claims: {} }) };

    const expected = await referenceSequentialResolve({
      user,
      readDoc: async (p) => docsMap.get(p) || makeSnap(null),
      isStale: () => false,
    });

    // Test multiple async resolution delay patterns (forward & reversed arrival order)
    for (const delays of [
      { [`users/${uid}`]: 1, [`user_access/${uid}`]: 2, [`authorized_emails/${email}`]: 3, 'settings/auth': 4 },
      { [`users/${uid}`]: 12, [`user_access/${uid}`]: 8, [`authorized_emails/${email}`]: 3, 'settings/auth': 1 },
      { [`users/${uid}`]: 2, [`user_access/${uid}`]: 14, [`authorized_emails/${email}`]: 1, 'settings/auth': 7 },
    ]) {
      const actual = await resolveSyncedUserParallel({
        user,
        readDoc: async (p) => {
          const ms = delays[p] || 0;
          if (ms) await new Promise((r) => setTimeout(r, ms));
          return docsMap.get(p) || makeSnap(null);
        },
        healUserDoc: async () => {},
        isStale: () => false,
      });
      assert.deepEqual(actual, expected, `Mismatch for combo ${JSON.stringify(combo)}`);
    }
  }

  // Verify parallel initiation: authorized_emails/settings start BEFORE user_access resolves
  const events = [];
  let releaseAccess;
  const accessGate = new Promise((r) => { releaseAccess = r; });
  const p = resolveSyncedUserParallel({
    user: { uid: 'u-par', email: 'u@example.com', emailVerified: true, getIdTokenResult: async () => ({ claims: {} }) },
    readDoc: async (pathKey) => {
      events.push(`start:${pathKey}`);
      if (pathKey === 'user_access/u-par') await accessGate;
      return makeSnap(null);
    },
    healUserDoc: async () => {},
    isStale: () => false,
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(events.includes('start:authorized_emails/u@example.com'), 'authorized_emails must start in parallel');
  assert.ok(events.includes('start:settings/auth'), 'settings/auth must start in parallel');
  releaseAccess();
  await p;

  // Error modes: permission-denied, unavailable, generic on each doc
  for (const errCode of ['permission-denied', 'unavailable', 'internal']) {
    for (const failPath of [`user_access/u-err`, `users/u-err`, `authorized_emails/u@err.com`, `settings/auth`]) {
      const user = { uid: 'u-err', email: 'u@err.com', emailVerified: true, getIdTokenResult: async () => ({ claims: {} }) };
      const reader = async (pKey) => {
        if (pKey === failPath) throw Object.assign(new Error(errCode), { code: errCode });
        return makeSnap(pKey === 'users/u-err' ? { username: 'uerr' } : null);
      };
      const expected = await referenceSequentialResolve({ user, readDoc: reader, isStale: () => false });
      const actual = await resolveSyncedUserParallel({ user, readDoc: reader, healUserDoc: async () => {}, isStale: () => false });
      assert.deepEqual(actual, expected, `Error mismatch for ${errCode} on ${failPath}`);
    }
  }
});

test('G3 Auth 4-6: mid-flight UID switch, sign-out, and render state trace match invariants', async () => {
  const { resolveSyncedUserParallel } = await loadAuthModule();

  // Case 4 & 6: UID A pending -> UID B signs in -> A's stale settlement does not overwrite B
  let liveUid = 'uid-A';
  let seq = 1;
  const trace = [{ loading: true, uid: null, role: null, colorCode: null }];
  let currentUser = null;

  let releaseA;
  const gateA = new Promise((r) => { releaseA = r; });
  const runSync = async (u) => {
    const mySeq = ++seq;
    const isStale = () => mySeq !== seq || (u && liveUid !== u.uid);
    const next = await resolveSyncedUserParallel({
      user: u,
      readDoc: async (pKey) => {
        if (pKey.includes('uid-A')) {
          await gateA;
          return makeSnap(pKey.startsWith('user_access/') ? { code: 'Blue' } : { username: 'userA' });
        }
        return makeSnap(pKey.startsWith('user_access/') ? { code: 'Gray' } : { username: 'userB' });
      },
      healUserDoc: async () => {},
      isStale,
    });
    if (isStale()) return null;
    currentUser = next;
    trace.push({ loading: false, uid: next?.uid || null, role: next?.role || null, colorCode: next?.colorCode || null });
    return next;
  };

  const pA = runSync({ uid: 'uid-A', email: 'a@example.com', emailVerified: true, getIdTokenResult: async () => ({ claims: {} }) });
  liveUid = 'uid-B';
  const pB = runSync({ uid: 'uid-B', email: 'b@example.com', emailVerified: true, getIdTokenResult: async () => ({ claims: {} }) });
  await pB;
  releaseA();
  await pA;

  assert.equal(currentUser.uid, 'uid-B');
  assert.equal(currentUser.colorCode, 'Gray');
  assert.deepEqual(trace, [
    { loading: true, uid: null, role: null, colorCode: null },
    { loading: false, uid: 'uid-B', role: 'User', colorCode: 'Gray' },
  ]);

  // Case 5: Sign out mid-flight keeps currentUser null
  liveUid = null;
  let seq2 = 1;
  const pOut = resolveSyncedUserParallel({
    user: { uid: 'uid-C', email: 'c@example.com', emailVerified: true, getIdTokenResult: async () => ({ claims: {} }) },
    readDoc: async () => {
      await new Promise((r) => setTimeout(r, 10));
      seq2 += 1; // signed out before reads complete
      return makeSnap({ code: 'Blue' });
    },
    healUserDoc: async () => {},
    isStale: () => seq2 !== 1 || liveUid !== 'uid-C',
  });
  assert.equal(await pOut, null);
});
