// Membership colors never establish administrator identity. Profile fields are not inputs.
export const SOLE_ADMIN_UID = 'y2umaD5NGygETtZEnuuUzus6j4i2';
export const SOLE_ADMIN_EMAIL = 'keieszero2412@gmail.com';

export function isTrustedSoleAdmin(user, claims = {}) {
  return Boolean(user && user.uid === SOLE_ADMIN_UID && claims?.admin === true);
}

const VALID_CODES = new Set(['Green', 'Blue', 'Gray', 'Red']);

function normalizeCode(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return VALID_CODES.has(trimmed) ? trimmed : null;
}

export function readGrantCode(grant, defaultIfEmpty = null) {
  if (!grant || typeof grant !== 'object') {
    return { invalidGrant: false, code: null };
  }
  const hasCode = typeof grant.code === 'string' && grant.code.trim().length > 0;
  const hasAccessCode = typeof grant.accessCode === 'string' && grant.accessCode.trim().length > 0;
  const code = hasCode ? normalizeCode(grant.code) : null;
  const accessCode = hasAccessCode ? normalizeCode(grant.accessCode) : null;

  if ((hasCode && !code) || (hasAccessCode && !accessCode)) {
    return { invalidGrant: true, code: null, reason: 'unknown_code_value' };
  }
  if (code && accessCode && code !== accessCode) {
    return { invalidGrant: true, code: null, reason: 'code_accesscode_conflict' };
  }
  return { invalidGrant: false, code: code || accessCode || defaultIfEmpty };
}

const INVALID_GRANT_RESULT = {
  role: 'Unauthorized',
  colorCode: 'Red',
  invalidGrant: true,
  authorizationStatus: 'INVALID_GRANT'
};

export function resolveAccess(claims = {}, uidGrant = null, emailGrant = null, bypass = false) {
  const actorUid = claims?.sub || claims?.uid;
  if (actorUid === SOLE_ADMIN_UID) {
    if (claims?.admin === true) {
      return { role: 'Admin', colorCode: 'Green', adminClaimVerified: true, authorizationStatus: 'AUTHORIZED' };
    }
    return { role: 'User', colorCode: 'Green', adminClaimVerified: false, authorizationStatus: 'ADMIN_CLAIM_MISSING' };
  }

  if (claims?.admin === true || normalizeCode(claims?.accessCode) === 'Green') {
    return { ...INVALID_GRANT_RESULT };
  }

  const uidParsed = readGrantCode(uidGrant, 'Red');
  if (uidParsed.invalidGrant || uidParsed.code === 'Green') {
    return { ...INVALID_GRANT_RESULT };
  }

  const emailParsed = claims?.email_verified === true
    ? readGrantCode(emailGrant, 'Blue')
    : { invalidGrant: false, code: null };
  if (emailParsed.invalidGrant || emailParsed.code === 'Green') {
    return { ...INVALID_GRANT_RESULT };
  }

  const normalizedClaimCode = normalizeCode(claims?.accessCode);
  const code = uidParsed.code || normalizedClaimCode || emailParsed.code;
  if (code === 'Blue' || code === 'Gray') return { role: 'User', colorCode: code };
  if (!code && bypass === true) return { role: 'User', colorCode: 'Gray' };
  return { role: 'Unauthorized', colorCode: 'Red' };
}
export function evaluateAccessPolicy({ claims = {}, userAccess = null, authorizedEmail = null, bypass = false } = {}) {
  return resolveAccess(claims, userAccess, authorizedEmail, bypass);
}
function readBypassFlag(doc) {
  if (!doc || typeof doc !== 'object') return false;
  return doc.bypassGrayCode === true;
}

export const basicAccessEnabled = (canonical, legacy) => (
  canonical?.schemaVersion === 2 ? readBypassFlag(canonical) : readBypassFlag(legacy)
);
