import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOLE_ADMIN_UID } from '../../src/utils/accessPolicy.js';
import { createFirestoreMetadata } from '../../workers/images/src/metadata.js';
const { createImageWorker } = await import('../../workers/images/src/index.js');

const VALID_PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

function encodeMeta(obj) {
  return btoa(JSON.stringify(obj)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function makeAuthHarness({ docsData = {}, accountsByUid = {} } = {}) {
  const fetcher = async (url, options) => {
    if (url.includes('accounts:lookup')) {
      const uid = JSON.parse(options.body).localId[0];
      const acc = accountsByUid[uid];
      return Response.json({ users: acc ? [acc] : [] });
    }
    if (url.includes('/documents/database_lectures/')) {
      const id = url.split('/documents/database_lectures/')[1];
      const doc = docsData[id];
      if (!doc) return new Response(null, { status: 404 });
      return Response.json({
        name: `projects/demo-zerocoder-r2/databases/(default)/documents/database_lectures/${id}`,
        fields: Object.fromEntries(Object.entries(doc).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'boolean' ? { booleanValue: v } : v === null ? { nullValue: null } : Array.isArray(v) ? { arrayValue: { values: v.map((x) => ({ stringValue: x })) } } : { stringValue: String(v) }])),
      });
    }
    if (url.includes('/documents/user_access/')) {
      const uid = url.split('/documents/user_access/')[1];
      if (uid === 'member-uid') return Response.json({ fields: { code: { stringValue: 'Blue' } } });
      return new Response(null, { status: 404 });
    }
    return new Response(null, { status: 404 });
  };

  const repo = createFirestoreMetadata({ FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }, fetcher);
  const bucket = {
    get: async (key) => key === 'pdfs/draft.pdf' ? { size: VALID_PDF.byteLength, customMetadata: {}, body: new Blob([VALID_PDF]).stream() } : null,
  };

  const worker = createImageWorker({
    verifyToken: async (token) => {
      if (token === 'expired') throw new Error('expired');
      if (token === 'revoked') return { sub: 'member-uid', admin: false, auth_time: 50 };
      if (token === 'disabled') return { sub: 'disabled-uid', admin: false, auth_time: 200 };
      if (token === 'admin-no-claim') return { sub: SOLE_ADMIN_UID, admin: false, auth_time: 200 };
      if (token === 'admin-stale-claim') return { sub: SOLE_ADMIN_UID, admin: true, auth_time: 200 };
      if (token === 'spoof-admin') return { sub: 'member-uid', admin: true, role: 'Admin', isAdmin: true, auth_time: 200 };
      if (token === 'stale-access-code') return { sub: 'stale-uid', admin: false, accessCode: 'Blue', auth_time: 200 };
      if (token === 'member') return { sub: 'member-uid', admin: false, auth_time: 200 };
      if (token === 'admin') return { sub: SOLE_ADMIN_UID, admin: true, auth_time: 200 };
      throw new Error('bad');
    },
    makeRepository: () => repo,
  });

  const env = { IMAGES_ENABLED: 'true', FIREBASE_PROJECT_ID: 'demo-zerocoder-r2', ALLOWED_ORIGINS: 'http://localhost:5173', PRIVATE_R2: bucket };
  const call = (path, opts = {}) => worker.fetch(new Request(`https://worker.example/v1/pdfs${path}`, { ...opts, headers: { Origin: 'http://localhost:5173', ...opts.headers } }), env);
  return { call };
}

test('TC-06, TC-07, TC-08, TC-23, TC-24, TC-25: enforces token validity, disabled, revocation, sole admin UID + live claim', async () => {
  const sha = await sha256Hex(VALID_PDF);
  const { call } = makeAuthHarness({
    accountsByUid: {
      'member-uid': { localId: 'member-uid', validSince: '100', disabled: false, customAttributes: '{}' },
      'disabled-uid': { localId: 'disabled-uid', validSince: '0', disabled: true, customAttributes: '{}' },
      [SOLE_ADMIN_UID]: { localId: SOLE_ADMIN_UID, validSince: '0', disabled: false, customAttributes: '{}' }, // runtime claim NOT set!
    },
  });

  // TC-07: missing token -> 401
  assert.equal((await call('/any')).status, 401);
  // TC-23: expired & revoked -> 401
  assert.equal((await call('/any', { headers: { Authorization: 'Bearer expired' } })).status, 401);
  assert.equal((await call('/any', { headers: { Authorization: 'Bearer revoked' } })).status, 401);
  // TC-24: disabled -> 401
  assert.equal((await call('/any', { headers: { Authorization: 'Bearer disabled' } })).status, 401);
  // TC-06 & TC-08: member & spoofed admin -> 403 on POST
  const postOpts = { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'X-PDF-SHA256': sha, 'X-PDF-Metadata': encodeMeta({ lectureId: 'lec-1', title: 'T', term: 'mid-term' }), 'X-Mock-Role': 'Admin' }, body: VALID_PDF };
  assert.equal((await call('', { ...postOpts, headers: { ...postOpts.headers, Authorization: 'Bearer member' } })).status, 403);
  assert.equal((await call('', { ...postOpts, headers: { ...postOpts.headers, Authorization: 'Bearer spoof-admin' } })).status, 403);
  // TC-25: sole admin UID without live customAttributes.admin === true -> 403
  assert.equal((await call('', { ...postOpts, headers: { ...postOpts.headers, Authorization: 'Bearer admin-no-claim' } })).status, 403);
  assert.equal((await call('', { ...postOpts, headers: { ...postOpts.headers, Authorization: 'Bearer admin-stale-claim' } })).status, 403);
});

test('TC-27 & TC-28: draft access blocked and ID enumeration returns identical 404 for non-existent vs draft', async () => {
  const { call } = makeAuthHarness({
    docsData: {
      'draft-lec': { lectureId: 'draft-lec', status: 'draft', r2Key: 'pdfs/draft.pdf', byteSize: VALID_PDF.byteLength, sha256: await sha256Hex(VALID_PDF) },
      'deleting-lec': { lectureId: 'deleting-lec', status: 'deleting', r2Key: 'pdfs/draft.pdf', byteSize: VALID_PDF.byteLength, sha256: await sha256Hex(VALID_PDF) },
    },
    accountsByUid: {
      'member-uid': { localId: 'member-uid', validSince: '0', disabled: false, customAttributes: '{}' },
      [SOLE_ADMIN_UID]: { localId: SOLE_ADMIN_UID, validSince: '0', disabled: false, customAttributes: '{"admin":true}' },
    },
  });

  const missingRes = await call('/does-not-exist', { headers: { Authorization: 'Bearer member' } });
  const draftRes = await call('/draft-lec', { headers: { Authorization: 'Bearer member' } });
  const deletingRes = await call('/deleting-lec', { headers: { Authorization: 'Bearer member' } });

  assert.equal(missingRes.status, 404);
  assert.equal(draftRes.status, 404);
  assert.equal(deletingRes.status, 404);
  assert.deepEqual(await missingRes.json(), await draftRes.json());

  // Sole Admin CAN read draft, CANNOT read deleting
  const adminDraft = await call('/draft-lec', { headers: { Authorization: 'Bearer admin' } });
  assert.equal(adminDraft.status, 200);
  const adminDeleting = await call('/deleting-lec', { headers: { Authorization: 'Bearer admin' } });
  assert.equal(adminDeleting.status, 404);
});


test('HTTP security headers, OPTIONS preflight, disallowed Origin, invalid method, and archived enumeration protection', async () => {
  const { call } = makeAuthHarness({
    docsData: {
      'arch-lec': { lectureId: 'arch-lec', status: 'archived', r2Key: 'pdfs/draft.pdf', byteSize: VALID_PDF.byteLength, sha256: await sha256Hex(VALID_PDF) },
      'pub-lec': { lectureId: 'pub-lec', status: 'published', r2Key: 'pdfs/draft.pdf', byteSize: VALID_PDF.byteLength, sha256: await sha256Hex(VALID_PDF) },
    },
    accountsByUid: {
      'member-uid': { localId: 'member-uid', validSince: '0', disabled: false, customAttributes: '{}' },
    },
  });

  // Disallowed Origin -> 403
  assert.equal((await call('/pub-lec', { headers: { Origin: 'https://evil.example', Authorization: 'Bearer member' } })).status, 403);
  // OPTIONS preflight -> 204
  const pre = await call('/pub-lec', { method: 'OPTIONS' });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods') || '', /POST/);
  // Invalid method on /v1/pdfs -> 405
  assert.equal((await call('', { method: 'PATCH', headers: { Authorization: 'Bearer member' } })).status, 405);
  // Archived lecture returns identical 404 for member
  assert.equal((await call('/arch-lec', { headers: { Authorization: 'Bearer member' } })).status, 404);
  // Published lecture returns full security headers
  const pub = await call('/pub-lec', { headers: { Authorization: 'Bearer member' } });
  assert.equal(pub.status, 200);
  assert.equal(pub.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(pub.headers.get('cache-control'), 'private, no-store');
  assert.equal(pub.headers.get('content-security-policy'), "default-src 'none'; sandbox");

  // Stale accessCode in JWT is ignored when live accounts:lookup customAttributes has no accessCode
  const { call: callStale } = makeAuthHarness({
    docsData: { 'pub-lec': { lectureId: 'pub-lec', status: 'published', r2Key: 'pdfs/draft.pdf', byteSize: VALID_PDF.byteLength, sha256: await sha256Hex(VALID_PDF) } },
    accountsByUid: { 'stale-uid': { localId: 'stale-uid', validSince: '0', disabled: false, customAttributes: '{}' } },
  });
  assert.equal((await callStale('/pub-lec', { headers: { Authorization: 'Bearer stale-access-code' } })).status, 403);
});
