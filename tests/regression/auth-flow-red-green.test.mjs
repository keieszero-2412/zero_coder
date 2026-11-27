import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Auth.jsx & AuthContext.jsx pre-auth verification flow: Worker /v1/auth/email-status banner, verified subtitles, no Username for Blue/Green/unverified, and login-only branch', () => {
  const authSource = fs.readFileSync('src/pages/Auth.jsx', 'utf8');
  const authCtxSource = fs.readFileSync('src/context/AuthContext.jsx', 'utf8');

  // 1. Worker pre-auth endpoint integration & fail-closed unverified fallback in AuthContext.jsx
  assert.match(authCtxSource, /\/v1\/auth\/email-status/);
  assert.match(
    authCtxSource,
    /if\s*\(\s*!auth\.currentUser\s*&&\s*userLookupDenied\s*&&\s*roleData\.colorCode\s*===\s*'Red'\s*\)\s*\{[\s\S]*?role:\s*'Unverified',[\s\S]*?colorCode:\s*null,[\s\S]*?accountExists:\s*null,[\s\S]*?accessVerified:\s*false,[\s\S]*?preAuthLookupRestricted:\s*true/
  );
  assert.doesNotMatch(authCtxSource, /preAuthLookupRestricted:\s*true[\s\S]{0,80}colorCode:\s*'Gray'/);
  // Configured Worker failures are classified explicitly and never silently fall through to denied Firestore reads
  assert.doesNotMatch(authCtxSource, /Fall through to client lookup/);
  for (const state of ['VERIFICATION_UNAVAILABLE', 'INVALID_RESPONSE', 'VERIFIED_GREEN', 'VERIFIED_BLUE', 'VERIFIED_GRAY', 'VERIFIED_RED']) {
    assert.match(authCtxSource, new RegExp(state));
  }
  assert.match(authCtxSource, /INVALID_REQUEST/);
  assert.match(authCtxSource, /SECURITY_REJECTED/);
  assert.match(authCtxSource, /origin_cors/);
  assert.match(authSource, /invalid request/i);
  assert.match(authSource, /security or origin/i);
  assert.match(authSource, /Worker unreachable/i);
  assert.match(authSource, /CORS\/Origin mismatch/i);
  assert.doesNotMatch(authCtxSource, /NO_GRANT/);
  assert.doesNotMatch(authSource, /NO_GRANT|Access Code: None/);
  assert.match(authCtxSource, /projectId:\s*auth\.app\?\.options\?\.projectId/);
  assert.match(authCtxSource, /turnstileToken/);
  const envGuardSource = fs.readFileSync('src/config/envGuard.js', 'utf8');
  assert.match(authCtxSource, /envConfig\.localPreauthUrl/);
  assert.match(envGuardSource, /VITE_LOCAL_PREAUTH_URL/);
  assert.match(authSource, /VITE_TURNSTILE_SITE_KEY/);
  assert.match(authSource, /This does not mean the email lacks access\./);
  assert.match(authSource, /if \(!emailStatus \|\| emailStatus\.colorCode === 'Red'\)/);

  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.equal(pkg.scripts?.['dev:local-auth'], 'node tools/dev-local-auth.mjs');
  const localWrangler = fs.readFileSync('workers/images/wrangler.local.jsonc', 'utf8');
  assert.match(localWrangler, /"FIREBASE_PROJECT_ID":\s*"demo-zerocoder-r2"/);
  assert.match(localWrangler, /"TURNSTILE_SECRET_KEY":\s*"1x0000000000000000000000000000000AA"/);

  // 2. Explicit verification & race-guard flags in Auth.jsx
  assert.match(authSource, /const isAccessVerified = emailStatus\?\.accessVerified === true && !emailStatus\?\.preAuthLookupRestricted;/);
  assert.match(authSource, /const isBlueOrAdminStatus = isAccessVerified && \(emailStatus\?\.colorCode === 'Blue' \|\| emailStatus\?\.colorCode === 'Green'\);/);
  assert.match(authSource, /const isVerifiedNewGrayAccount = isAccessVerified && emailStatus\?\.colorCode === 'Gray'/);
  assert.match(authSource, /lookupSeqRef/);

  // 3. Banner displays actual verified Access Code & subtitles (and Unverified when verification fails)
  assert.match(authSource, /Access Code: \$\{emailStatus\.colorCode\}/);
  assert.match(authSource, /Access Code: Unverified/);
  assert.match(authSource, /BlueCode verified — Enter your password to sign in/);
  assert.match(authSource, /Admin verified — Enter your password to sign in/);
  assert.match(authSource, /GrayCode verified — Enter your password to continue/);
  assert.match(authSource, /Access status could not be verified — Enter your password to sign in/);
  assert.doesNotMatch(authSource, /Password Authentication/);
  assert.doesNotMatch(authSource, /Username \(new accounts only\)/);
  assert.doesNotMatch(authSource, /Enter password to sign in or create account/);

  // 4. Username input must ONLY render for verified new GrayCode accounts (never for BlueCode, GreenCode, or Unverified)
  assert.match(authSource, /\{isVerifiedNewGrayAccount && \(/);
  assert.doesNotMatch(authSource, /!emailStatus\.accountExists/);

  // 5. handleAuthSubmit must block RedCode/NO_GRANT and call login() for everything except isVerifiedNewGrayAccount
  assert.match(authSource, /if\s*\(\s*!isVerifiedNewGrayAccount\s*\)\s*\{\s*[\s\S]*await login\(/);

  // 6. Switching email must clear prefetchedStatus and emailStatus
  assert.match(authSource, /setPrefetchedStatus\(null\)/);
  assert.match(authSource, /setEmailStatus\(null\)/);

  // 7. Local emulator uses deterministic local Turnstile stub (never Cloudflare CDN) & stale lookup never resets newer Turnstile token
  assert.match(authSource, /__isLocalStub:\s*true/);
  assert.match(authSource, /if\s*\(reqSeq\s*!==\s*lookupSeqRef\.current\)\s*return;[\s\S]{0,120}setTurnstileToken\(''\)/);

  // 8. AuthContext invalidates syncSeqRef across login, register, and logout
  assert.match(authCtxSource, /const\s+register\s*=[\s\S]*?syncSeqRef\.current\s*\+=\s*1/);
  assert.match(authCtxSource, /const\s+login\s*=[\s\S]*?syncSeqRef\.current\s*\+=\s*1/);
  assert.match(authCtxSource, /const\s+logout\s*=[\s\S]*?syncSeqRef\.current\s*\+=\s*1/);
});
