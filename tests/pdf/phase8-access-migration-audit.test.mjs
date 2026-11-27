import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  SOLE_ADMIN_UID,
  SOLE_ADMIN_EMAIL,
  resolveAccess,
  isTrustedSoleAdmin,
} from '../../src/utils/accessPolicy.js';
import {
  resolveAuthorizedEmailEvidence,
  planUserAccessRepair,
  applyUserAccessRepairPlan,
  maskUid,
  maskEmail,
} from '../../src/utils/migration/accessMigration.js';

const ROOT = process.cwd();

test('Repro & fix: pre-migration Blue user with emailVerified=false becomes Gray without user_access/{uid}, and stays Blue after repair', () => {
  const emailGrant = { code: 'Blue', addedBy: 'Admin' };

  // Repro before repair: Email/Password account (email_verified=false) without user_access/{uid}
  // falls back to bypass=true -> downgraded to Gray!
  const beforeRepair = resolveAccess(
    { sub: 'u-legacy-blue', email_verified: false, admin: false },
    null,
    emailGrant,
    true
  );
  assert.deepEqual(beforeRepair, { role: 'User', colorCode: 'Gray' });

  // After user_access/{uid} repair: authoritative uidGrant restores Blue regardless of email_verified or bypass.
  const afterRepair = resolveAccess(
    { sub: 'u-legacy-blue', email_verified: false, admin: false },
    { code: 'Blue' },
    emailGrant,
    true
  );
  assert.deepEqual(afterRepair, { role: 'User', colorCode: 'Blue' });

  // Legacy accessCode field in user_access/{uid} also resolves to Blue, and non-admin 'Green' never escalates.
  assert.deepEqual(
    resolveAccess({ sub: 'u-legacy-field', admin: false }, { accessCode: 'Blue' }, null, false),
    { role: 'User', colorCode: 'Blue' }
  );
  // Non-admin Green or rogue admin claim is rejected fail-closed as INVALID_GRANT
  assert.deepEqual(
    resolveAccess({ sub: 'u-non-admin', admin: true }, { code: 'Green' }, null, false),
    { role: 'Unauthorized', colorCode: 'Red', invalidGrant: true, authorizationStatus: 'INVALID_GRANT' }
  );
  assert.deepEqual(
    resolveAccess({ sub: 'u-non-admin', admin: false }, { code: 'Green' }, null, false),
    { role: 'Unauthorized', colorCode: 'Red', invalidGrant: true, authorizationStatus: 'INVALID_GRANT' }
  );
});

test('Access matrix invariants: Gray stays Gray, Red stays Red, and only SOLE_ADMIN_UID gets Green/Admin', () => {
  // Gray stays Gray
  assert.deepEqual(
    resolveAccess({ sub: 'u-gray', email_verified: false }, { code: 'Gray' }, null, false),
    { role: 'User', colorCode: 'Gray' }
  );
  // New ungranted user with bypass ON gets Gray
  assert.deepEqual(
    resolveAccess({ sub: 'u-new', email_verified: false }, null, null, true),
    { role: 'User', colorCode: 'Gray' }
  );
  // Red revocation overrides emailGrant and bypass
  assert.deepEqual(
    resolveAccess({ sub: 'u-red', email_verified: true }, { code: 'Red' }, { code: 'Blue' }, true),
    { role: 'Unauthorized', colorCode: 'Red' }
  );
  // Only SOLE_ADMIN_UID with admin=true claim gets Green/Admin
  assert.deepEqual(
    resolveAccess({ sub: SOLE_ADMIN_UID, email: SOLE_ADMIN_EMAIL, admin: true }, { code: 'Red' }, null, false),
    { role: 'Admin', colorCode: 'Green', adminClaimVerified: true, authorizationStatus: 'AUTHORIZED' }
  );
  assert.equal(isTrustedSoleAdmin({ uid: SOLE_ADMIN_UID, email: SOLE_ADMIN_EMAIL }, { admin: true }), true);
  assert.equal(isTrustedSoleAdmin({ uid: 'other-uid', email: SOLE_ADMIN_EMAIL }, { admin: true }), false);
});

test('planUserAccessRepair restores substantiated Blue accounts safely, preserves Gray/Red, rejects unverified client profile claims, and is idempotent', async () => {
  const authAccounts = [
    { uid: SOLE_ADMIN_UID, email: SOLE_ADMIN_EMAIL },
    { uid: 'u-blue-explicit', email: 'Alice@FTU.edu.vn' },
    { uid: 'u-blue-legacy-nocode', email: 'bob@gmail.com' },
    { uid: 'u-blue-downgraded-to-gray', email: 'charlie@gmail.com' },
    { uid: 'u-gray-legit', email: 'grayuser@gmail.com' },
    { uid: 'u-red-revoked', email: 'revoked@gmail.com' },
    { uid: 'u-client-spoof', email: 'spoof@gmail.com' },
    { uid: 'u-newer-explicit-gray', email: 'downgraded-by-admin@gmail.com' },
  ];

  const usersByUid = {
    'u-client-spoof': { email: 'spoof@gmail.com', colorCode: 'Blue', role: 'Admin' },
  };

  const existingUserAccessByUid = {
    'u-blue-downgraded-to-gray': {
      uid: 'u-blue-downgraded-to-gray',
      code: 'Gray',
      migratedFrom: 'phase6_production_alignment',
      updatedAt: 1700000000000,
    },
    'u-gray-legit': {
      uid: 'u-gray-legit',
      code: 'Gray',
      migratedFrom: 'phase6_production_alignment',
      updatedAt: 1700000000000,
    },
    'u-red-revoked': {
      uid: 'u-red-revoked',
      code: 'Red',
      updatedAt: 1700000000000,
    },
    'u-newer-explicit-gray': {
      uid: 'u-newer-explicit-gray',
      code: 'Gray',
      updatedBy: 'Admin (Code Change/Grant)',
      updatedAt: 2000000000000,
    },
  };

  const authorizedEmailsById = {
    'bypass@zerocoder.admin': { bypassBlueCode: true },
    'alice@ftu.edu.vn': { code: 'Blue', addedBy: 'Admin (Request Approval)', addedAt: '2026-09-28T18:50:28.433Z' },
    'BOB@GMAIL.COM': { addedBy: 'Admin', addedAt: '2026-09-27T18:00:47.789Z' },
    'charlie@gmail.com': { addedBy: 'Admin', addedAt: '2026-09-28T17:09:58.336Z' },
    'grayuser@gmail.com': { code: 'Gray', addedBy: 'Admin (Code Change/Grant)', addedAt: '2026-09-29T06:11:21.057Z' },
    'revoked@gmail.com': { code: 'Blue', addedBy: 'Admin', addedAt: '2026-09-27T18:00:47.789Z' },
    'downgraded-by-admin@gmail.com': { code: 'Blue', addedBy: 'Admin', addedAt: '2026-09-27T18:00:47.789Z' },
  };

  const plan = planUserAccessRepair({
    authAccounts,
    usersByUid,
    existingUserAccessByUid,
    authorizedEmailsById,
    now: 1800000000000,
  });

  // Only the 3 substantiated Blue accounts needing repair are planned.
  assert.equal(plan.summary.plannedWrites, 3);
  assert.equal(plan.summary.restoredBlueCount, 3);
  assert.deepEqual(
    plan.operations.map((op) => [op.uid, op.previousCode, op.nextCode]),
    [
      ['u-blue-explicit', null, 'Blue'],
      ['u-blue-legacy-nocode', null, 'Blue'],
      ['u-blue-downgraded-to-gray', 'Gray', 'Blue'],
    ]
  );

  // Rollback plan captures exact prior state.
  assert.deepEqual(
    plan.rollbackPlan.map((r) => [r.uid, r.action]),
    [
      ['u-blue-explicit', 'delete_created_doc'],
      ['u-blue-legacy-nocode', 'delete_created_doc'],
      ['u-blue-downgraded-to-gray', 'restore_previous_doc'],
    ]
  );

  // Apply via mock store and verify idempotency on second pass.
  const store = { ...existingUserAccessByUid };
  const applyResult = await applyUserAccessRepairPlan(
    {
      setUserAccess: async (uid, doc) => {
        store[uid] = doc;
      },
    },
    plan
  );
  assert.equal(applyResult.appliedCount, 3);
  assert.equal(store['u-blue-explicit'].code, 'Blue');
  assert.equal(store['u-blue-legacy-nocode'].code, 'Blue');
  assert.equal(store['u-blue-downgraded-to-gray'].code, 'Blue');
  assert.equal(store['u-gray-legit'].code, 'Gray');
  assert.equal(store['u-red-revoked'].code, 'Red');
  assert.equal(store['u-newer-explicit-gray'].code, 'Gray');
  assert.equal(store['u-client-spoof'], undefined);
  assert.equal(store[SOLE_ADMIN_UID], undefined);

  const secondPlan = planUserAccessRepair({
    authAccounts,
    usersByUid,
    existingUserAccessByUid: store,
    authorizedEmailsById,
    now: 1800000000000,
  });
  assert.equal(secondPlan.summary.plannedWrites, 0);
  assert.equal(resolveAuthorizedEmailEvidence('bypass@zerocoder.admin', { bypassBlueCode: true }), null);
});

test('AuthContext, AdminPanel, firestore.rules, and Worker enforce case-insensitive UID mapping and zero client privilege escalation', async () => {
  const [adminSrc, authCtxSrc, rulesSrc, workerMetaSrc] = await Promise.all([
    fs.readFile(path.join(ROOT, 'src/components/AdminPanel.jsx'), 'utf8'),
    fs.readFile(path.join(ROOT, 'src/context/AuthContext.jsx'), 'utf8'),
    fs.readFile(path.join(ROOT, 'firestore.rules'), 'utf8'),
    fs.readFile(path.join(ROOT, 'workers/images/src/metadata.js'), 'utf8'),
  ]);

  // AdminPanel queries both trimmed raw email and lowercased email when syncing user_access/{uid}
  assert.match(adminSrc, /emailCandidates\s*=\s*\[\.\.\.new Set\(\[rawEmail,\s*emailLower\]\.filter\(Boolean\)\)\]/);
  assert.match(adminSrc, /emailCandidates\s*=\s*\[\.\.\.new Set\(\[String\(email \|\| ''\)\.trim\(\),\s*normalizedEmail\]\.filter\(Boolean\)\)\]/);

  // AuthContext trims + lowercases email and passes admin: false into resolveAccess for non-Sole-Admin evaluation
  assert.match(authCtxSrc, /const emailLower = \(email \|\| ''\)\.trim\(\)\.toLowerCase\(\);/);
  assert.match(authCtxSrc, /\{\s*\.\.\.tokenClaims,\s*admin:\s*false,\s*email_verified:\s*Boolean\(emailVerified\)\s*\}/);

  // Rules & Worker pin SOLE_ADMIN_UID and forbid client writes to user_access / authorized_emails / settings
  assert.match(rulesSrc, /request\.auth\.uid == 'y2umaD5NGygETtZEnuuUzus6j4i2' && request\.auth\.token\.get\('admin', false\) == true/);
  assert.match(rulesSrc, /match \/user_access\/\{uid\} \{ allow get: if owner\(uid\) \|\| admin\(\); allow list, write: if admin\(\); \}/);
  assert.match(workerMetaSrc, /claims\.sub===SOLE_ADMIN_UID&&claims\.admin===true&&custom\.admin===true/);
});

test('planUserAccessRepair reconciles historical pre-remediation backup, flags ambiguous duplicates/mismatches, and never auto-links mismatched prefixes', () => {
  const plan = planUserAccessRepair({
    authAccounts: [
      { uid: 'u-hello', email: '  Hello@Gmail.com  ' },
      { uid: 'u-later-downgrade', email: 'later@gmail.com' },
      { uid: 'u-k62', email: 'k62.2314410067@ftu.edu.vn' },
      { uid: 'u-dup-1', email: 'dup@gmail.com' },
      { uid: 'u-dup-2', email: 'DUP@GMAIL.COM' },
      { uid: 'u-mismatch', email: 'auth@gmail.com' },
      { uid: 'u-email-conflict', email: 'conflict@gmail.com' },
    ],
    usersByUid: {
      'u-mismatch': { email: 'different@gmail.com' },
    },
    existingUserAccessByUid: {
      'u-hello': {
        uid: 'u-hello',
        code: 'Gray',
        migratedFrom: 'phase6_production_alignment',
        updatedAt: 1794655723235,
      },
      'u-later-downgrade': {
        uid: 'u-later-downgrade',
        code: 'Gray',
        migratedFrom: 'phase6_production_alignment',
        updatedAt: 1794655723235,
      },
    },
    authorizedEmailsById: {
      // Overwritten at same addedAt/addedBy as historical backup -> should restore Blue
      'hello@gmail.com': { code: 'Gray', addedBy: 'Admin', addedAt: '2026-09-28T17:09:58.336Z' },
      // Newer explicit Admin downgrade -> must stay Gray
      'later@gmail.com': { code: 'Gray', addedBy: 'Admin (Code Change/Grant)', addedAt: '2026-10-15T00:00:00.000Z' },
      // Unmapped k63 vs u-k62 -> must stay unmapped AMBIGUOUS
      'k63.2414410067@ftu.edu.vn': { addedBy: 'Admin', addedAt: '2026-09-28T17:09:56.449Z' },
      // Duplicate authorized_emails with conflicting codes at same timestamp -> AMBIGUOUS
      'conflict@gmail.com': { code: 'Blue', addedBy: 'Admin', addedAt: '2026-09-28T17:00:00.000Z' },
      'CONFLICT@GMAIL.COM': { code: 'Gray', addedBy: 'Admin', addedAt: '2026-09-28T17:00:00.000Z' },
      'dup@gmail.com': { code: 'Blue', addedBy: 'Admin', addedAt: '2026-09-28T17:00:00.000Z' },
    },
    historicalAuthorizedEmailsById: {
      'hello@gmail.com': { addedBy: 'Admin', addedAt: '2026-09-28T17:09:58.336Z' },
      'later@gmail.com': { addedBy: 'Admin', addedAt: '2026-09-28T17:09:58.336Z' },
    },
    now: 1800000000000,
  });

  // Only u-hello is planned for Blue restoration
  assert.equal(plan.operations.length, 1);
  assert.equal(plan.operations[0].uid, 'u-hello');
  assert.equal(plan.operations[0].nextCode, 'Blue');
  assert.equal(plan.operations[0].evidenceSource, 'historical_authorized_emails_pre_remediation');

  const byUid = Object.fromEntries(plan.classifications.map((c) => [c.uid, c]));
  assert.equal(byUid['u-hello'].classification, 'CONFIRMED_BLUE');
  assert.equal(byUid['u-later-downgrade'].classification, 'CONFIRMED_GRAY');
  assert.equal(byUid['u-k62'].classification, 'AMBIGUOUS');
  assert.equal(byUid['u-dup-1'].classification, 'AMBIGUOUS');
  assert.equal(byUid['u-dup-2'].classification, 'AMBIGUOUS');
  assert.equal(byUid['u-mismatch'].classification, 'AMBIGUOUS');
  assert.equal(byUid['u-email-conflict'].classification, 'AMBIGUOUS');

  assert.equal(plan.unmappedAuthorizedEmails.length, 1);
  assert.equal(plan.unmappedAuthorizedEmails[0].email, 'k63.2414410067@ftu.edu.vn');
  assert.equal(plan.unmappedAuthorizedEmails[0].classification, 'AMBIGUOUS');
});

test('planUserAccessRepair preserves merged Admin updates over legacy migratedFrom, flags user_access email mismatches, and masks identifiers', () => {
  const plan = planUserAccessRepair({
    authAccounts: [
      { uid: 'u-merged-admin', email: 'merged@gmail.com' },
      { uid: 'u-ua-mismatch', email: 'real@gmail.com' },
    ],
    existingUserAccessByUid: {
      'u-merged-admin': {
        uid: 'u-merged-admin',
        email: 'merged@gmail.com',
        code: 'Gray',
        migratedFrom: 'phase6_production_alignment',
        updatedBy: 'Admin (Code Change/Grant)',
        updatedAt: 2000000000000,
      },
      'u-ua-mismatch': {
        uid: 'u-ua-mismatch',
        email: 'other@gmail.com',
        code: 'Gray',
        updatedAt: 1700000000000,
      },
    },
    authorizedEmailsById: {
      'merged@gmail.com': { code: 'Blue', addedBy: 'Admin', addedAt: '2026-09-28T17:00:00.000Z' },
      'real@gmail.com': { code: 'Blue', addedBy: 'Admin', addedAt: '2026-09-28T17:00:00.000Z' },
    },
    now: 1800000000000,
  });

  assert.equal(plan.operations.length, 0);
  const byUid = Object.fromEntries(plan.classifications.map((c) => [c.uid, c]));
  assert.equal(byUid['u-merged-admin'].classification, 'CONFIRMED_GRAY');
  assert.equal(byUid['u-merged-admin'].reason, 'newer_explicit_grant_preserved');
  assert.equal(byUid['u-ua-mismatch'].classification, 'AMBIGUOUS');
  assert.equal(byUid['u-ua-mismatch'].reason, 'user_access_email_mismatch');

  assert.equal(maskUid('o4tn54hwnjMnj3SoGKX13E9d2zI3'), 'o4tn...2zI3');
  assert.equal(maskEmail('hello@gmail.com'), 'he***@gmail.com');
});

