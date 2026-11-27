import { SOLE_ADMIN_UID } from '../accessPolicy.js';

const BYPASS_SENTINEL_ID = 'bypass@zerocoder.admin';

function toEpochMs(value) {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value?.toMillis === 'function') return value.toMillis();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function maskUid(uid) {
  const s = String(uid || '').trim();
  if (s.length <= 8) return s ? `${s.slice(0, 2)}***` : '***';
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

export function maskEmail(email) {
  const normalized = normalizeEmail(email);
  const at = normalized.indexOf('@');
  if (at <= 0) return '***';
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

/**
 * Extracts authoritative Blue/Gray/Red evidence from an `authorized_emails` document.
 * Legacy admin-added entries without a `code` field defaulted to `'Blue'`.
 * Never returns `'Green'` or `'Admin'`.
 */
export function resolveAuthorizedEmailEvidence(docId, data, { origin = 'current' } = {}) {
  const normalizedId = normalizeEmail(docId);
  if (!normalizedId || normalizedId === BYPASS_SENTINEL_ID || !data || typeof data !== 'object') {
    return null;
  }
  const sourcePrefix = origin === 'historical' ? 'historical_authorized_emails' : 'authorized_emails';
  const rawCode = data.code;
  if (rawCode === 'Red') return { code: 'Red', source: `${sourcePrefix}_explicit`, explicit: true };
  if (rawCode === 'Gray') return { code: 'Gray', source: `${sourcePrefix}_explicit`, explicit: true };
  if (rawCode === 'Blue' || rawCode === 'Green') {
    return { code: 'Blue', source: `${sourcePrefix}_explicit`, explicit: true };
  }
  // Legacy schema: Admin-added entries without `code` defaulted to Blue.
  if (typeof data.addedBy === 'string' && data.addedBy.startsWith('Admin')) {
    return { code: 'Blue', source: `${sourcePrefix}_legacy_admin_default`, explicit: false };
  }
  return null;
}

function buildEmailIndex(recordsById = {}, origin = 'current') {
  const index = new Map();
  for (const [docId, data] of Object.entries(recordsById || {})) {
    const emailLower = normalizeEmail(docId);
    const evidence = resolveAuthorizedEmailEvidence(docId, data, { origin });
    if (!emailLower || !evidence) continue;
    const addedAtMs = Math.max(toEpochMs(data?.updatedAt), toEpochMs(data?.addedAt));
    const entry = {
      ...evidence,
      addedAtMs,
      addedBy: typeof data?.addedBy === 'string' ? data.addedBy : '',
      rawId: docId,
    };
    const prev = index.get(emailLower);
    if (!prev) {
      index.set(emailLower, entry);
      continue;
    }
    if (addedAtMs > prev.addedAtMs) {
      index.set(emailLower, entry);
    } else if (addedAtMs === prev.addedAtMs && prev.code !== entry.code) {
      index.set(emailLower, {
        code: 'AMBIGUOUS',
        source: `${origin}_duplicate_email_conflict`,
        explicit: false,
        addedAtMs,
        addedBy: '',
        rawId: `${prev.rawId},${docId}`,
      });
    }
  }
  return index;
}

/**
 * Reconciles current vs historical `authorized_emails` evidence.
 * If historical backup shows legacy Admin-added Blue (no `code` field) and current
 * entry has the exact same `addedAt` / `addedBy` (indicating remediation overwrote `code` to Gray
 * without a newer Admin decision), historical Blue evidence is preserved.
 */
function resolveCombinedEmailEvidence(emailLower, currentIndex, historicalIndex) {
  const curr = currentIndex.get(emailLower) || null;
  const hist = historicalIndex.get(emailLower) || null;

  if (curr?.code === 'AMBIGUOUS' || hist?.code === 'AMBIGUOUS') {
    return { code: 'AMBIGUOUS', source: 'duplicate_authorized_email_conflict', addedAtMs: 0 };
  }
  if (!curr && !hist) return null;
  if (!curr) return hist;
  if (!hist) return curr;

  if (curr.code === hist.code) return curr;

  // Historical was legacy Admin-added Blue (no `code`), current was set to Gray at the exact same addedAt/addedBy
  if (
    hist.code === 'Blue' &&
    !hist.explicit &&
    curr.code === 'Gray' &&
    curr.addedAtMs === hist.addedAtMs &&
    curr.addedBy === hist.addedBy
  ) {
    return {
      code: 'Blue',
      source: 'historical_authorized_emails_pre_remediation',
      explicit: false,
      addedAtMs: hist.addedAtMs,
    };
  }

  // Newer explicit current entry wins over older historical entry.
  if (curr.addedAtMs > hist.addedAtMs) return curr;
  if (hist.addedAtMs > curr.addedAtMs) return hist;

  // Same timestamp, conflicting explicit codes -> ambiguous.
  return { code: 'AMBIGUOUS', source: 'current_vs_historical_conflict', addedAtMs: curr.addedAtMs };
}

/**
 * Builds a deterministic, idempotent, rollback-capable repair plan for `user_access/{uid}`.
 *
 * Classifications returned for every account:
 * - `SOLE_ADMIN`
 * - `CONFIRMED_BLUE`
 * - `CONFIRMED_GRAY`
 * - `CONFIRMED_RED`
 * - `AMBIGUOUS`
 */
export function planUserAccessRepair({
  authAccounts = [],
  usersByUid = {},
  existingUserAccessByUid = {},
  authorizedEmailsById = {},
  historicalAuthorizedEmailsById = {},
  now = Date.now(),
} = {}) {
  const currentIndex = buildEmailIndex(authorizedEmailsById, 'current');
  const historicalIndex = buildEmailIndex(historicalAuthorizedEmailsById, 'historical');

  const allEmails = new Set([...currentIndex.keys(), ...historicalIndex.keys()]);
  const combinedEmailIndex = new Map();
  for (const emailLower of allEmails) {
    const resolved = resolveCombinedEmailEvidence(emailLower, currentIndex, historicalIndex);
    if (resolved) combinedEmailIndex.set(emailLower, resolved);
  }

  // Detect duplicate normalized emails across distinct Auth UIDs.
  const uidsByEmail = new Map();
  for (const account of authAccounts) {
    const uid = String(account?.uid || '').trim();
    const emailLower = normalizeEmail(account?.email || usersByUid?.[uid]?.email);
    if (!uid || !emailLower) continue;
    const set = uidsByEmail.get(emailLower) || new Set();
    set.add(uid);
    uidsByEmail.set(emailLower, set);
  }

  const classifications = [];
  const operations = [];
  const skipped = [];
  const rollbackPlan = [];
  const matchedEmails = new Set();

  for (const account of authAccounts) {
    const uid = String(account?.uid || '').trim();
    if (!uid) continue;

    if (uid === SOLE_ADMIN_UID) {
      classifications.push({
        uid,
        email: normalizeEmail(account?.email),
        classification: 'SOLE_ADMIN',
        reason: 'sole_admin_immutable',
      });
      skipped.push({ uid, reason: 'sole_admin_immutable' });
      continue;
    }

    const authEmailLower = normalizeEmail(account?.email);
    const profileEmailLower = normalizeEmail(usersByUid?.[uid]?.email);
    if (authEmailLower && profileEmailLower && authEmailLower !== profileEmailLower) {
      classifications.push({
        uid,
        email: authEmailLower,
        classification: 'AMBIGUOUS',
        reason: `auth_vs_profile_email_mismatch (${authEmailLower} != ${profileEmailLower})`,
      });
      skipped.push({ uid, email: authEmailLower, reason: 'auth_vs_profile_email_mismatch' });
      continue;
    }

    const emailLower = authEmailLower || profileEmailLower;
    if (!emailLower) {
      classifications.push({ uid, email: '', classification: 'AMBIGUOUS', reason: 'missing_email' });
      skipped.push({ uid, reason: 'missing_email' });
      continue;
    }

    matchedEmails.add(emailLower);

    if ((uidsByEmail.get(emailLower)?.size || 0) > 1) {
      classifications.push({
        uid,
        email: emailLower,
        classification: 'AMBIGUOUS',
        reason: 'duplicate_auth_uid_for_email',
      });
      skipped.push({ uid, email: emailLower, reason: 'duplicate_auth_uid_for_email' });
      continue;
    }

    const existing = existingUserAccessByUid?.[uid] || null;
    const existingEmailLower = normalizeEmail(existing?.email);
    if (existing && existingEmailLower && existingEmailLower !== emailLower) {
      classifications.push({
        uid,
        email: emailLower,
        classification: 'AMBIGUOUS',
        reason: 'user_access_email_mismatch',
      });
      skipped.push({ uid, email: emailLower, reason: 'user_access_email_mismatch' });
      continue;
    }

    const existingCode = existing?.code || existing?.accessCode || null;
    const evidence = combinedEmailIndex.get(emailLower) || null;

    if (existingCode === 'Red' || evidence?.code === 'Red') {
      classifications.push({
        uid,
        email: emailLower,
        classification: 'CONFIRMED_RED',
        reason: existingCode === 'Red' ? 'explicit_revocation_preserved' : 'authorized_email_red',
      });
      skipped.push({ uid, email: emailLower, reason: 'explicit_revocation_preserved' });
      continue;
    }

    if (evidence?.code === 'AMBIGUOUS') {
      classifications.push({
        uid,
        email: emailLower,
        classification: 'AMBIGUOUS',
        reason: evidence.source,
      });
      skipped.push({ uid, email: emailLower, reason: evidence.source });
      continue;
    }

    if (!evidence) {
      const classification = existingCode === 'Gray' ? 'CONFIRMED_GRAY' : 'AMBIGUOUS';
      classifications.push({
        uid,
        email: emailLower,
        classification,
        reason: 'no_authoritative_email_evidence',
      });
      skipped.push({ uid, email: emailLower, reason: 'no_authoritative_email_evidence' });
      continue;
    }

    const existingUpdatedAtMs = toEpochMs(existing?.updatedAt);
    const hasAdminUpdatedBy = typeof existing?.updatedBy === 'string' && existing.updatedBy.startsWith('Admin');
    const isMigrationOnlyRecord =
      !hasAdminUpdatedBy &&
      (existing?.migratedFrom === 'phase6_production_alignment' ||
        existing?.migratedFrom === 'phase8_access_repair');
    const isExplicitNewerGrant =
      Boolean(existing) &&
      !isMigrationOnlyRecord &&
      existingUpdatedAtMs > evidence.addedAtMs;

    if (isExplicitNewerGrant) {
      const classification =
        existingCode === 'Blue' ? 'CONFIRMED_BLUE' : existingCode === 'Gray' ? 'CONFIRMED_GRAY' : 'AMBIGUOUS';
      classifications.push({
        uid,
        email: emailLower,
        classification,
        reason: 'newer_explicit_grant_preserved',
      });
      skipped.push({ uid, email: emailLower, reason: 'newer_explicit_grant_preserved' });
      continue;
    }

    if (evidence.code === 'Gray') {
      classifications.push({
        uid,
        email: emailLower,
        classification: 'CONFIRMED_GRAY',
        reason: evidence.source,
      });
      if (existingCode === 'Gray') {
        skipped.push({ uid, email: emailLower, reason: 'already_in_sync' });
      } else {
        skipped.push({ uid, email: emailLower, reason: 'confirmed_gray_not_promoted' });
      }
      continue;
    }

    // evidence.code === 'Blue'
    classifications.push({
      uid,
      email: emailLower,
      classification: 'CONFIRMED_BLUE',
      reason: evidence.source,
    });

    if (existingCode === 'Blue') {
      skipped.push({ uid, email: emailLower, reason: 'already_in_sync' });
      continue;
    }

    const nextDoc = {
      uid,
      email: emailLower,
      code: 'Blue',
      accessCode: 'Blue',
      approved: true,
      migratedFrom: 'phase8_access_repair',
      evidenceSource: evidence.source,
      updatedAt: now,
    };

    operations.push({
      action: existing ? 'update_user_access' : 'create_user_access',
      uid,
      email: emailLower,
      previousCode: existingCode,
      nextCode: 'Blue',
      evidenceSource: evidence.source,
      document: nextDoc,
    });

    rollbackPlan.push({
      uid,
      action: existing ? 'restore_previous_doc' : 'delete_created_doc',
      previousDocument: existing ? { ...existing } : null,
    });
  }

  const unmappedAuthorizedEmails = [];
  for (const [emailLower, evidence] of combinedEmailIndex.entries()) {
    if (!matchedEmails.has(emailLower)) {
      unmappedAuthorizedEmails.push({
        email: emailLower,
        code: evidence.code,
        source: evidence.source,
        classification: 'AMBIGUOUS',
        reason: 'no_matching_auth_uid',
      });
    }
  }

  return {
    classifications,
    operations,
    skipped,
    unmappedAuthorizedEmails,
    rollbackPlan,
    summary: {
      totalAccounts: authAccounts.length,
      plannedWrites: operations.length,
      restoredBlueCount: operations.filter((op) => op.nextCode === 'Blue').length,
      skippedCount: skipped.length,
      unmappedAuthorizedEmailCount: unmappedAuthorizedEmails.length,
    },
  };
}

/**
 * Applies a previously computed repair plan idempotently via an injected store adapter.
 */
export async function applyUserAccessRepairPlan(adapter, plan) {
  if (!adapter || typeof adapter.setUserAccess !== 'function') {
    throw new Error('applyUserAccessRepairPlan requires an adapter with setUserAccess(uid, doc).');
  }
  const applied = [];
  for (const op of plan?.operations || []) {
    await adapter.setUserAccess(op.uid, op.document);
    applied.push(op.uid);
  }
  return { appliedCount: applied.length, appliedUids: applied };
}
