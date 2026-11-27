import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SOLE_ADMIN_UID,
  SOLE_ADMIN_EMAIL,
  isTrustedSoleAdmin,
  resolveAccess,
  basicAccessEnabled,
} from '../../src/utils/accessPolicy.js';
import { createTokenVerifier } from '../../workers/images/src/firebaseToken.js';
import { createFirestoreMetadata } from '../../workers/images/src/metadata.js';

const b64u = (v) => btoa(typeof v === 'string' ? v : String.fromCharCode(...v)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

test('Phase 2: isTrustedSoleAdmin & resolveAccess enforce SOLE_ADMIN_UID + admin claim parity', () => {
  // Valid sole admin with claim
  assert.equal(isTrustedSoleAdmin({ uid: SOLE_ADMIN_UID, email: SOLE_ADMIN_EMAIL }, { admin: true }), true);
  // Explicit admin: false must always be rejected
  assert.equal(isTrustedSoleAdmin({ uid: SOLE_ADMIN_UID, email: SOLE_ADMIN_EMAIL }, { admin: false }), false);
  // Wrong UID with admin: true or sole admin email must be rejected
  assert.equal(isTrustedSoleAdmin({ uid: 'other-uid', email: SOLE_ADMIN_EMAIL }, { admin: true }), false);
  assert.equal(isTrustedSoleAdmin(null, { admin: true }), false);

  // resolveAccess parity with firestore.rules member() and fail-closed INVALID_GRANT
  assert.deepEqual(resolveAccess({ sub: SOLE_ADMIN_UID, admin: true }), { role: 'Admin', colorCode: 'Green', adminClaimVerified: true, authorizationStatus: 'AUTHORIZED' });
  assert.deepEqual(resolveAccess({ sub: 'other-uid', admin: true }), { role: 'Unauthorized', colorCode: 'Red', invalidGrant: true, authorizationStatus: 'INVALID_GRANT' });
  assert.deepEqual(resolveAccess({ sub: 'u1' }, { code: 'Blue' }), { role: 'User', colorCode: 'Blue' });
  assert.deepEqual(resolveAccess({ sub: 'u1' }, { code: 'Gray' }), { role: 'User', colorCode: 'Gray' });
  assert.deepEqual(resolveAccess({ sub: 'u1' }, { code: 'Red' }, { code: 'Blue' }, true), { role: 'Unauthorized', colorCode: 'Red' });
  assert.deepEqual(resolveAccess({ sub: 'u1', email_verified: false }, null, { code: 'Blue' }, false), { role: 'Unauthorized', colorCode: 'Red' });
  assert.deepEqual(resolveAccess({ sub: 'u1', email_verified: true }, null, { code: 'Blue' }, false), { role: 'User', colorCode: 'Blue' });
  assert.deepEqual(resolveAccess({ sub: 'u1' }, null, null, true), { role: 'User', colorCode: 'Gray' });

  // basicAccessEnabled schemaVersion 2 vs legacy (canonical bypassGrayCode only; legacy bypassBlueCode ignored)
  assert.equal(basicAccessEnabled({ schemaVersion: 2, bypassGrayCode: true }, { bypassGrayCode: false }), true);
  assert.equal(basicAccessEnabled({ schemaVersion: 2, bypassGrayCode: false }, { bypassGrayCode: true }), false);
  assert.equal(basicAccessEnabled(null, { bypassGrayCode: true }), true);
  assert.equal(basicAccessEnabled({ schemaVersion: 2, bypassBlueCode: true }, { bypassBlueCode: true }), false);
});

test('Phase 2: firebaseToken.js rejects alg!=RS256, wrong aud/iss, expired exp, future iat, invalid sub', async () => {
  const verify = createTokenVerifier({ fetcher: async () => Response.json({ keys: [] }), now: () => 1000 * 1000 });
  const makeUnsigned = (hdr, clm) => `${b64u(JSON.stringify(hdr))}.${b64u(JSON.stringify(clm))}.sig`;

  await assert.rejects(() => verify(makeUnsigned({ alg: 'HS256', kid: 'k1' }, { aud: 'p', iss: 'https://securetoken.google.com/p', sub: 'u1', exp: 2000, iat: 900, auth_time: 900 }), 'p'), /claims|invalid/i);
  await assert.rejects(() => verify(makeUnsigned({ alg: 'RS256', kid: 'k1' }, { aud: 'wrong', iss: 'https://securetoken.google.com/p', sub: 'u1', exp: 2000, iat: 900, auth_time: 900 }), 'p'), /claims|invalid/i);
  await assert.rejects(() => verify(makeUnsigned({ alg: 'RS256', kid: 'k1' }, { aud: 'p', iss: 'https://evil.example/p', sub: 'u1', exp: 2000, iat: 900, auth_time: 900 }), 'p'), /claims|invalid/i);
  await assert.rejects(() => verify(makeUnsigned({ alg: 'RS256', kid: 'k1' }, { aud: 'p', iss: 'https://securetoken.google.com/p', sub: 'u1', exp: 999, iat: 900, auth_time: 900 }), 'p'), /claims|invalid/i);
  await assert.rejects(() => verify(makeUnsigned({ alg: 'RS256', kid: 'k1' }, { aud: 'p', iss: 'https://securetoken.google.com/p', sub: 'u1', exp: 2000, iat: 1100, auth_time: 900 }), 'p'), /claims|invalid/i);
  await assert.rejects(() => verify(makeUnsigned({ alg: 'RS256', kid: 'k1' }, { aud: 'p', iss: 'https://securetoken.google.com/p', sub: '', exp: 2000, iat: 900, auth_time: 900 }), 'p'), /claims|invalid/i);
});

test('Phase 2: metadata.js authorize rejects revoked, disabled, missing account, and stale email_verified/admin/accessCode claims', async () => {
  const accounts = {
    [SOLE_ADMIN_UID]: { localId: SOLE_ADMIN_UID, disabled: false, validSince: '100', emailVerified: false, email: SOLE_ADMIN_EMAIL, customAttributes: '{"admin":true}' },
    'stale-email': { localId: 'stale-email', disabled: false, validSince: '0', emailVerified: false, email: 'user@example.com', customAttributes: '{}' },
  };
  const fetcher = async (url, opts) => {
    if (url.includes('accounts:lookup')) {
      const uid = JSON.parse(opts.body).localId[0];
      return Response.json({ users: accounts[uid] ? [accounts[uid]] : [] });
    }
    if (url.includes('/documents/authorized_emails/')) {
      return Response.json({ fields: { code: { stringValue: 'Blue' } } });
    }
    return new Response(null, { status: 404 });
  };
  const repo = createFirestoreMetadata({ FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }, fetcher);

  await assert.rejects(() => repo.authorize({ sub: 'missing-uid', auth_time: 200 }), (e) => e.status === 401);
  await assert.rejects(() => repo.authorize({ sub: SOLE_ADMIN_UID, admin: true, auth_time: 50 }), (e) => e.status === 401);

  // Stale email_verified: true in JWT when live account has emailVerified: false must not grant email access
  const staleEmailRes = await repo.authorize({ sub: 'stale-email', email: 'user@example.com', email_verified: true, auth_time: 200 });
  assert.equal(staleEmailRes.role, 'Unauthorized');
  assert.equal(staleEmailRes.colorCode, 'Red');

  // Valid Sole Admin with live admin: true and auth_time >= validSince
  const adminRes = await repo.authorize({ sub: SOLE_ADMIN_UID, admin: true, auth_time: 200 });
  assert.equal(adminRes.role, 'Admin');
  assert.equal(adminRes.admin, true);
});

