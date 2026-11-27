import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SOLE_ADMIN_UID,
  SOLE_ADMIN_EMAIL,
  isTrustedSoleAdmin,
  resolveAccess,
  evaluateAccessPolicy,
  basicAccessEnabled
} from '../../src/utils/accessPolicy.js';

test('Mandatory GrayCode bypass & authorization matrix', () => {
  // 1. Bypass ON + ungranted account -> GrayCode (never BlueCode)
  assert.deepEqual(resolveAccess({ admin: false }, null, null, true), { role: 'User', colorCode: 'Gray' });
  assert.deepEqual(evaluateAccessPolicy({ claims: { admin: false }, bypass: true }), { role: 'User', colorCode: 'Gray' });

  // 2. Bypass OFF + ungranted account -> Unauthorized (Red)
  assert.deepEqual(resolveAccess({ admin: false }, null, null, false), { role: 'Unauthorized', colorCode: 'Red' });

  // 3. Bypass ON + BlueCode account -> stays BlueCode
  assert.deepEqual(resolveAccess({ admin: false }, { code: 'Blue' }, null, true), { role: 'User', colorCode: 'Blue' });
  assert.deepEqual(resolveAccess({ admin: false, email_verified: true }, null, { code: 'Blue' }, true), { role: 'User', colorCode: 'Blue' });

  // 4. Bypass OFF + BlueCode account -> stays BlueCode
  assert.deepEqual(resolveAccess({ admin: false }, { code: 'Blue' }, null, false), { role: 'User', colorCode: 'Blue' });

  // 5. GrayCode account never auto-upgrades to BlueCode (even with verified email or bypass ON)
  assert.deepEqual(resolveAccess({ admin: false, email_verified: true }, { code: 'Gray' }, { code: 'Blue' }, true), { role: 'User', colorCode: 'Gray' });
  assert.deepEqual(resolveAccess({ admin: false, email_verified: true }, null, { accessCode: 'Gray' }, true), { role: 'User', colorCode: 'Gray' });

  // 6. Revocation in user_access (Red) overrides email grant & bypass
  assert.deepEqual(resolveAccess({ admin: false, email_verified: true }, { code: 'Red' }, { code: 'Blue' }, true), { role: 'Unauthorized', colorCode: 'Red' });

  // 7. Unverified email cannot use authorized_emails grant without user_access
  assert.deepEqual(resolveAccess({ admin: false, email_verified: false }, null, { code: 'Blue' }, false), { role: 'Unauthorized', colorCode: 'Red' });

  // 8. Legacy accessCode and code fields (with whitespace) & conflict detection
  assert.deepEqual(resolveAccess({ admin: false }, { accessCode: '  Blue  ' }, null, false), { role: 'User', colorCode: 'Blue' });
  const conflictRes = resolveAccess({ admin: false }, { code: 'Red', accessCode: 'Blue' }, null, true);
  assert.equal(conflictRes.role, 'Unauthorized');
  assert.equal(conflictRes.colorCode, 'Red');
  assert.equal(conflictRes.invalidGrant, true);
  assert.equal(conflictRes.authorizationStatus, 'INVALID_GRANT');

  // 9. Green / admin:true on non-Sole-Admin UID is INVALID_GRANT (never normalized to Blue)
  const nonAdminGreenUid = resolveAccess({ sub: 'other-uid', admin: false }, { code: 'Green' }, null, false);
  assert.equal(nonAdminGreenUid.role, 'Unauthorized');
  assert.equal(nonAdminGreenUid.colorCode, 'Red');
  assert.equal(nonAdminGreenUid.invalidGrant, true);
  assert.equal(nonAdminGreenUid.authorizationStatus, 'INVALID_GRANT');

  const nonAdminGreenEmail = resolveAccess({ sub: 'other-uid', admin: false, email_verified: true }, null, { code: 'Green' }, false);
  assert.equal(nonAdminGreenEmail.role, 'Unauthorized');
  assert.equal(nonAdminGreenEmail.invalidGrant, true);
  assert.equal(nonAdminGreenEmail.authorizationStatus, 'INVALID_GRANT');

  const nonAdminGreenClaim = resolveAccess({ sub: 'other-uid', admin: false, accessCode: 'Green' }, null, null, false);
  assert.equal(nonAdminGreenClaim.role, 'Unauthorized');
  assert.equal(nonAdminGreenClaim.invalidGrant, true);
  assert.equal(nonAdminGreenClaim.authorizationStatus, 'INVALID_GRANT');

  const nonAdminClaim = resolveAccess({ sub: 'other-uid', admin: true }, null, null, false);
  assert.equal(nonAdminClaim.role, 'Unauthorized');
  assert.equal(nonAdminClaim.invalidGrant, true);
  assert.equal(nonAdminClaim.authorizationStatus, 'INVALID_GRANT');

  // 10. Sole Admin pinning & strict claim policy (ADMIN_CLAIM_MISSING when admin:true absent)
  const soleValid = resolveAccess({ sub: SOLE_ADMIN_UID, admin: true }, { code: 'Red' }, null, false);
  assert.equal(soleValid.role, 'Admin');
  assert.equal(soleValid.colorCode, 'Green');
  assert.equal(soleValid.authorizationStatus, 'AUTHORIZED');

  const soleNoClaim = resolveAccess({ sub: SOLE_ADMIN_UID, admin: false }, null, null, false);
  assert.notEqual(soleNoClaim.role, 'Admin');
  assert.equal(soleNoClaim.colorCode, 'Green');
  assert.equal(soleNoClaim.adminClaimVerified, false);
  assert.equal(soleNoClaim.authorizationStatus, 'ADMIN_CLAIM_MISSING');

  assert.equal(isTrustedSoleAdmin({ uid: SOLE_ADMIN_UID, email: SOLE_ADMIN_EMAIL }, { admin: true }), true);
  assert.equal(isTrustedSoleAdmin({ uid: SOLE_ADMIN_UID, email: SOLE_ADMIN_EMAIL }, { admin: false }), false);
  assert.equal(isTrustedSoleAdmin({ uid: 'other-uid', email: SOLE_ADMIN_EMAIL }, { admin: true }), false);
});

test('basicAccessEnabled: canonical bypassGrayCode only (legacy bypassBlueCode ignored)', () => {
  // Canonical v2 bypassGrayCode wins over legacy bypass@zerocoder.admin
  assert.equal(basicAccessEnabled({ schemaVersion: 2, bypassGrayCode: false }, { bypassGrayCode: true, bypassBlueCode: true }), false);
  assert.equal(basicAccessEnabled({ schemaVersion: 2, bypassGrayCode: true }, { bypassGrayCode: false, bypassBlueCode: false }), true);

  // Within same doc, only bypassGrayCode is honored; legacy bypassBlueCode is ignored (fail-closed)
  assert.equal(basicAccessEnabled({ schemaVersion: 2, bypassGrayCode: false, bypassBlueCode: true }, null), false);
  assert.equal(basicAccessEnabled({ schemaVersion: 2, bypassGrayCode: true, bypassBlueCode: false }, null), true);
  assert.equal(basicAccessEnabled({ schemaVersion: 2, bypassBlueCode: true }, null), false);
  assert.equal(basicAccessEnabled({ schemaVersion: 2, bypassBlueCode: false }, null), false);
  assert.equal(basicAccessEnabled({ schemaVersion: 2 }, { bypassGrayCode: true, bypassBlueCode: true }), false);
  assert.equal(basicAccessEnabled({}, { bypassGrayCode: true }), true);
  assert.equal(basicAccessEnabled(null, { bypassGrayCode: true }), true);
  assert.equal(basicAccessEnabled(null, { bypassBlueCode: true }), false);
  assert.equal(basicAccessEnabled(null, null), false);
});

test('AuthContext, AdminPanel & Worker source invariants: atomic batch toggle, live legacy bypass listener, and unified accessPolicy', () => {
  const authCtx = fs.readFileSync('src/context/AuthContext.jsx', 'utf8');
  const adminPanel = fs.readFileSync('src/components/AdminPanel.jsx', 'utf8');
  const workerMeta = fs.readFileSync('workers/images/src/metadata.js', 'utf8');

  // Race / stale-state guard & logout clear
  assert.match(authCtx, /syncSeqRef/);
  assert.match(authCtx, /isStale/);
  assert.match(authCtx, /setCurrentUser\(null\)/);

  // Real-time revocation listener on user_access/{uid}, settings/auth, and bypass@zerocoder.admin
  assert.match(authCtx, /onSnapshot\s*\(\s*doc\s*\(\s*db\s*,\s*'user_access'\s*,\s*activeUid\s*\)/);
  assert.match(authCtx, /onSnapshot\s*\(\s*doc\s*\(\s*db\s*,\s*'settings'\s*,\s*'auth'\s*\)/);
  assert.match(authCtx, /onSnapshot\s*\(\s*doc\s*\(\s*db\s*,\s*'authorized_emails'\s*,\s*'bypass@zerocoder\.admin'\s*\)/);

  // syncUserState does not silently swallow user_access read failure into null
  assert.doesNotMatch(authCtx, /getDoc\(doc\(db,\s*'user_access',\s*user\.uid\)\)\.catch\(\(\)\s*=>\s*null\)/);

  // Fail-closed in catch block (does not call determineRole with accessData=null when Firestore read fails)
  assert.match(authCtx, /Fail-closed on Firestore access read failure/);

  // AdminPanel uses atomic writeBatch for toggleBypass with canonical bypassGrayCode only (no legacy bypassBlueCode write)
  assert.match(adminPanel, /writeBatch\(db\)/);
  assert.match(adminPanel, /batch\.commit\(\)/);
  assert.match(adminPanel, /bypassGrayCode:\s*nextValue/);
  assert.doesNotMatch(adminPanel, /bypassBlueCode/);
  assert.match(adminPanel, /Bypass Request Access \(GrayCode\)/);
  assert.match(adminPanel, /accessCode:\s*requestedCode/);
  assert.match(adminPanel, /accessCode:\s*changeCodeValue/);

  // Worker API uses shared accessPolicy (resolveAccess + basicAccessEnabled) and never reads users/{uid}.colorCode
  assert.match(workerMeta, /resolveAccess,\s*basicAccessEnabled,\s*SOLE_ADMIN_UID/);
  assert.doesNotMatch(workerMeta, /users\/\$\{claims\.sub\}/);

  // Auth.jsx preserves password-first multi-step login without OTP/verification blocker and displays verified Access Code banner
  const authPage = fs.readFileSync('src/pages/Auth.jsx', 'utf8');
  assert.doesNotMatch(authPage, /Account Verification Required/);
  assert.match(authPage, /Access Code: \$\{emailStatus\.colorCode\}/);
  assert.match(authPage, /BlueCode verified — Enter your password to sign in/);
  assert.match(authPage, /no longer have access to this email/i);
});

