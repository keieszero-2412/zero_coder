import { MAX_ORIGINAL_BYTES, prepareOriginal, verifyOriginal, assertImageContext } from '../../../src/utils/imageOriginal.js';
import { SOLE_ADMIN_UID } from '../../../src/utils/accessPolicy.js';
import { createTokenVerifier } from './firebaseToken.js';
import { createFirestoreMetadata } from './metadata.js';
import { handlePdfRequest } from './pdfs.js';
import { handleSqlDbRequest } from './sqlDbs.js';
import { handleAiChatRequest } from './aiProxy.js';

const failure = (status, message) => Object.assign(new Error(message), { status });
async function boundedBody(request) {
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_ORIGINAL_BYTES)) throw failure(413, 'Original exceeds 10 MiB.');
  const reader = request.body?.getReader();
  if (!reader) throw failure(400, 'Original image is required.');
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > MAX_ORIGINAL_BYTES) { await reader.cancel(); throw failure(413, 'Original exceeds 10 MiB.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (declared && Number(declared) !== size) throw failure(400, 'Original length mismatch.');
  return new Blob(chunks, { type: request.headers.get('content-type') || '' });
}
function secureHeaders(origin) {
  return { ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}), 'Vary':'Origin, Authorization',
    'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; sandbox", 'Referrer-Policy':'no-referrer',
    'Access-Control-Expose-Headers':'X-Image-SHA256, X-PDF-SHA256, X-PDF-Version, X-Operation-Id, X-Sql-Encoding, Content-Disposition, Content-Length, ETag' };
}
export function createImageWorker({ verifyToken = createTokenVerifier(), makeRepository = createFirestoreMetadata, fetcher = fetch } = {}) {
  // Best-effort isolate/IP burst protection. Distributed per-user quotas live in Firestore.
  const bursts = new Map();
  const sqlDbBursts = new Map();
  const authBursts = new Map();
  const aiStateMemory = new Map();
  const spentTurnstileTokens = new Map();
  return { async fetch(request, env) {
    const origin = request.headers.get('origin');
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
    const headers = secureHeaders(origin && allowed.includes(origin) ? origin : null);
    const json = (value, status = 200) => Response.json(value, { status, headers });
    try {
      if (origin && !allowed.includes(origin)) throw failure(403, 'Origin is not allowed.');
      if (env.IMAGES_ENABLED !== 'true' || !env.PRIVATE_R2 || !env.FIREBASE_PROJECT_ID || !allowed.length) throw failure(503, 'Image storage is not configured. Keep the original and retry after activation.');
      if (request.method === 'OPTIONS') return new Response(null, { status:204, headers:{ ...headers, 'Access-Control-Allow-Methods':'GET, HEAD, POST, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers':'Authorization, Content-Type, If-None-Match, X-Image-SHA256, X-PDF-SHA256, X-PDF-Metadata, X-Operation-Id', 'Access-Control-Max-Age':'600' } });
      const url = new URL(request.url);
      if (url.pathname === '/v1/auth/email-status') {
        if (request.method !== 'POST') throw failure(405, 'Method is not supported.');
        const contentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (contentType !== 'application/json') throw failure(400, 'Content-Type must be application/json.');
        const declaredLen = request.headers.get('content-length');
        if (declaredLen && (!/^\d+$/.test(declaredLen) || Number(declaredLen) > 4096)) throw failure(413, 'Request payload is too large.');
        const rawBody = await request.text();
        if (rawBody.length > 4096) throw failure(413, 'Request payload is too large.');
        let payload;
        try {
          payload = JSON.parse(rawBody);
        } catch {
          throw failure(400, 'Invalid JSON body.');
        }
        const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
        const hasControlChar = Array.from(email).some(ch => { const c = ch.charCodeAt(0); return c < 32 || c === 127; });
        if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || hasControlChar || email.includes('/') || email.includes('\\') || email.includes('..')) {
          throw failure(400, 'A valid email address is required.');
        }
        const ip = request.headers.get('cf-connecting-ip') || 'unknown';
        const minute = Math.floor(Date.now() / 60000);
        const maxReqs = Number(env.AUTH_STATUS_RATE_LIMIT || 40);
        const maxDistinct = Number(env.AUTH_STATUS_DISTINCT_EMAIL_LIMIT || 25);
        if (authBursts.size > 1000) {
          for (const [key, value] of authBursts) {
            if (value.minute !== minute) authBursts.delete(key);
          }
        }
        if (authBursts.size > 1000 && !authBursts.has(ip)) throw failure(429, 'Verification service busy. Retry later.');
        const currentBurst = authBursts.get(ip);
        const emailsSet = currentBurst?.minute === minute ? currentBurst.emails : new Set();
        const nextCount = currentBurst?.minute === minute ? currentBurst.count + 1 : 1;
        if (nextCount > maxReqs || (!emailsSet.has(email) && emailsSet.size >= maxDistinct)) {
          throw failure(429, 'Too many verification requests. Retry later.');
        }
        emailsSet.add(email);
        authBursts.set(ip, { minute, count: nextCount, emails: emailsSet });
        if (env.AUTH_RATE_LIMITER && typeof env.AUTH_RATE_LIMITER.limit === 'function') {
          const rl = await env.AUTH_RATE_LIMITER.limit({ key: `ip:${ip}` });
          if (!rl?.success) throw failure(429, 'Too many verification requests. Retry later.');
        }
        if (env.AUTH_PAIR_LIMITER && typeof env.AUTH_PAIR_LIMITER.limit === 'function') {
          const pairRl = await env.AUTH_PAIR_LIMITER.limit({ key: `pair:${ip}:${email}` });
          if (!pairRl?.success) throw failure(429, 'Too many verification requests for this email. Retry later.');
        }
        // A client bound to another Firebase project would read the wrong grants; refuse instead of answering Red.
        if (payload?.projectId !== undefined && payload.projectId !== env.FIREBASE_PROJECT_ID) {
          throw failure(409, 'Firebase project mismatch.');
        }
        if (env.TURNSTILE_SECRET_KEY) {
          const turnstileToken = typeof payload?.turnstileToken === 'string' ? payload.turnstileToken.trim() : '';
          const tokenHasControl = Array.from(turnstileToken).some(ch => { const c = ch.charCodeAt(0); return c < 32 || c === 127; });
          if (!turnstileToken || turnstileToken.length > 2048 || tokenHasControl) {
            throw failure(403, 'Security verification token is required.');
          }
          const isDummyAlwaysPass = env.TURNSTILE_SECRET_KEY === '1x0000000000000000000000000000000AA' && turnstileToken === 'XXXX.DUMMY.TOKEN.XXXX';
          const now = Date.now();
          if (spentTurnstileTokens.size > 1000) {
            for (const [tok, exp] of spentTurnstileTokens) {
              if (exp <= now) spentTurnstileTokens.delete(tok);
            }
          }
          const existingExp = !isDummyAlwaysPass ? spentTurnstileTokens.get(turnstileToken) : null;
          if (existingExp && existingExp > now) {
            throw failure(403, 'Security verification token expired or already used.');
          }
          const siteverifyUrl = env.TURNSTILE_SITEVERIFY_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
          const useLocalTurnstileStub = siteverifyUrl === 'local-stub' || (!env.TURNSTILE_SITEVERIFY_URL && Boolean(env.FIRESTORE_EMULATOR_HOST));
          let verifyData;
          if (useLocalTurnstileStub) {
            if (['TURNSTILE_STUB_TIMEOUT', 'timeout-err', 'TURNSTILE_STUB_503', 'http-500'].includes(turnstileToken)) {
              throw failure(503, 'Security verification service is unavailable.');
            }
            if (['TURNSTILE_STUB_REJECT', 'invalid-tok', 'expired-tok'].includes(turnstileToken)) {
              throw failure(403, 'Security verification failed. Please retry.');
            }
            verifyData = { success: true };
          } else {
            let verifyRes;
            try {
              const form = new URLSearchParams({
                secret: env.TURNSTILE_SECRET_KEY,
                response: turnstileToken,
                ...(ip !== 'unknown' ? { remoteip: ip } : {})
              });
              verifyRes = await fetcher(siteverifyUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: form,
                signal: AbortSignal.timeout(5000)
              });
            } catch {
              throw failure(503, 'Security verification service is unavailable.');
            }
            if (!verifyRes.ok) {
              throw failure(503, 'Security verification service is unavailable.');
            }
            try {
              verifyData = await verifyRes.json();
            } catch {
              throw failure(503, 'Security verification service is unavailable.');
            }
          }
          if (verifyData?.success !== true) {
            throw failure(403, 'Security verification failed. Please retry.');
          }
          if (!isDummyAlwaysPass) {
            spentTurnstileTokens.set(turnstileToken, now + 300000);
          }
        }

        const repository = makeRepository(env);
        if (typeof repository.resolvePreAuthEmail !== 'function') {
          throw failure(503, 'Pre-auth verification is unavailable.');
        }
        const status = await repository.resolvePreAuthEmail(email);
        return json({
          accessCode: status.accessCode,
          allowedToContinue: Boolean(status.allowedToContinue),
          registrationEligible: Boolean(status.registrationEligible),
          verificationStatus: status.verificationStatus
        }, 200);
      }
      const registration = url.pathname === '/v1/auth/complete-registration';
      const isPdfRoute = url.pathname === '/v1/pdfs' || url.pathname.startsWith('/v1/pdfs/');
      const isSqlDbRoute = url.pathname === '/v1/sql-dbs' || url.pathname.startsWith('/v1/sql-dbs/');
      const isAiRoute = url.pathname === '/v1/ai/chat';
      const match = (isPdfRoute || isSqlDbRoute || isAiRoute) ? null : url.pathname.match(/^\/v1\/images\/([a-f0-9]{64})$/);
      if (!registration && !isPdfRoute && !isSqlDbRoute && !isAiRoute && !match) throw failure(400, 'Invalid image identity.');
      if ((isAiRoute || registration) && request.method !== 'POST') throw failure(405, 'Method is not supported.');
      if (!registration && !isPdfRoute && !isSqlDbRoute && !isAiRoute && !['GET','PUT','DELETE'].includes(request.method)) throw failure(405, 'Method is not supported.');
      const ip = request.headers.get('cf-connecting-ip') || 'unknown', minute = Math.floor(Date.now()/60000);
      if (isSqlDbRoute) {
        const sqlBurstKey = `sql-dbs:${ip}`;
        if (sqlDbBursts.size > 1000) for (const [key, value] of sqlDbBursts) if (value.minute !== minute) sqlDbBursts.delete(key);
        if (sqlDbBursts.size > 1000 && !sqlDbBursts.has(sqlBurstKey)) throw failure(429, 'SQL database service busy. Retry later.');
        const sqlBurst = sqlDbBursts.get(sqlBurstKey);
        if (sqlBurst?.minute === minute && sqlBurst.count >= 60) throw failure(429, 'Too many SQL database requests. Retry later.');
        sqlDbBursts.set(sqlBurstKey, { minute, count: sqlBurst?.minute === minute ? sqlBurst.count + 1 : 1 });
      } else if (!isAiRoute) {
        if (bursts.size > 1000) for (const [key, value] of bursts) if (value.minute !== minute) bursts.delete(key);
        if (bursts.size > 1000 && !bursts.has(ip)) throw failure(429, 'Image service busy. Retry later.');
        const burst = bursts.get(ip);
        if (burst?.minute === minute && burst.count >= 60) throw failure(429, 'Too many image requests. Retry later.');
        bursts.set(ip, { minute, count:burst?.minute === minute ? burst.count+1 : 1 });
      }
      const bearer = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/)?.[1];
      if (!bearer) throw failure(401, 'Sign in to use image storage.');
      let claims;
      try { claims = await verifyToken(bearer, env.FIREBASE_PROJECT_ID, env); } catch { throw failure(401, 'Firebase session is invalid or expired.'); }
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(claims.sub || '')) throw failure(400, 'Unsupported account identity.');
      const repository = makeRepository(env);
      if (registration) return json(await repository.completeRegistration(claims));
      const identity = await repository.authorize(claims);
      if (identity.role === 'Admin' && claims.sub !== SOLE_ADMIN_UID) throw failure(403, 'Administrator access is restricted to the sole project owner.');
      if (!['Admin','User'].includes(identity.role)) throw failure(403, 'Workspace access is required.');
      if (isAiRoute) return await handleAiChatRequest({ request, env, headers, json, claims, fetcher, isolateMemory: aiStateMemory });
      if (isPdfRoute) return await handlePdfRequest({ request, url, env, headers, json, claims, identity, repository });
      if (isSqlDbRoute) return await handleSqlDbRequest({ request, url, env, headers, json });
      const owner = url.searchParams.get('owner') || claims.sub, id = match[1];
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(owner)) throw failure(400, 'Invalid owner.');
      if (owner !== claims.sub && identity.role !== 'Admin') throw failure(403, 'Original belongs to another account.');
      if (request.method === 'PUT') {
        if (owner !== claims.sub) throw failure(403, 'Upload originals from their owning account.');
        const context = { ownerUid:claims.sub, feature:url.searchParams.get('feature'), parentId:url.searchParams.get('parentId') };
        try { assertImageContext(context); } catch { throw failure(400, 'Invalid image relationship.'); }
        const blob = await boundedBody(request); let original;
        try { original = await prepareOriginal(blob, context); } catch (error) { throw failure(400,error.message); }
        if (original.id !== id || original.sha256 !== request.headers.get('x-image-sha256')) throw failure(400, 'Original image identity/hash mismatch.');
        original.filename = Array.from(String(url.searchParams.get('filename') || original.filename))
          .filter(ch => { const c = ch.charCodeAt(0); return c >= 32 && c !== 127; })
          .join('').slice(0, 160);
        const { blob: omitted, ...metadata } = original; void omitted;
        await repository.reserve(metadata);
        const bucket = env.PRIVATE_R2, previous = await bucket.head(original.objectKey);
        if (!previous || !previous.customMetadata?.sha256) await bucket.put(original.objectKey,new Uint8Array(await blob.arrayBuffer()),{
          ...(previous ? {} : { onlyIf:new Headers({ 'If-None-Match':'*' }) }), httpMetadata:{contentType:original.contentType},
          customMetadata:{ ownerUid:original.ownerUid,assetId:id,sha256:original.sha256 }
        });
        const uploaded = await bucket.get(original.objectKey);
        if (!uploaded || uploaded.size !== original.size || uploaded.customMetadata?.sha256 !== original.sha256 || uploaded.customMetadata?.ownerUid !== original.ownerUid) throw failure(409, 'Stored original identity mismatch. Source retained for recovery.');
        await verifyOriginal(new Blob([await uploaded.arrayBuffer()]), original);
        await repository.ready(metadata);
        return json({ ...metadata, state:'ready' },201);
      }
      const metadata = await repository.get(owner,id);
      if (!metadata) throw failure(404, 'Original image is unavailable.');
      const expectedKey = `images/v1/${owner}/${metadata.feature}/${id}.${metadata.extension}`;
      if (metadata.ownerUid !== owner || metadata.id !== id || metadata.objectKey !== expectedKey || metadata.size > MAX_ORIGINAL_BYTES) throw failure(409, 'Image metadata requires recovery.');
      if (owner !== claims.sub && !(identity.role === 'Admin' && metadata.feature === 'feedback')) throw failure(403, 'Original belongs to another account.');
      if (request.method === 'DELETE') {
        if (owner !== claims.sub) throw failure(403, 'Only the owner may request image deletion.');
        const result = await repository.cleanup(owner,id,async record => {
          const object = await env.PRIVATE_R2.get(record.objectKey);
          if (object) await verifyOriginal(new Blob([await object.arrayBuffer()]), record);
          await env.PRIVATE_R2.delete(record.objectKey);
        });
        return json(result,result.state === 'detached' ? 202 : 200);
      }
      if (metadata.state !== 'ready') throw failure(409, 'Original is pending, detached or deleted. Retry or recover it from the owning account.');
      if (url.searchParams.get('metadata') === '1') return json(metadata);
      const object = await env.PRIVATE_R2.get(metadata.objectKey);
      if (!object || object.size !== metadata.size || (object.customMetadata?.sha256 && object.customMetadata.sha256 !== metadata.sha256)) throw failure(409, 'Original requires integrity recovery.');
      let responseBody = object.body;
      if (!object.customMetadata?.sha256) {
        const rawBytes = new Uint8Array(await object.arrayBuffer());
        try { await verifyOriginal(new Blob([rawBytes], { type: metadata.contentType }), metadata); } catch { throw failure(409, 'Original requires integrity recovery.'); }
        await env.PRIVATE_R2.put(metadata.objectKey, rawBytes, {
          httpMetadata: { contentType: metadata.contentType },
          customMetadata: { ownerUid: metadata.ownerUid, assetId: metadata.id, sha256: metadata.sha256 }
        });
        responseBody = rawBytes;
      }
      return new Response(responseBody,{headers:{...headers,'Content-Type':metadata.contentType,'Content-Length':String(metadata.size),'X-Image-SHA256':metadata.sha256,
        'Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(metadata.filename || `original.${metadata.extension}`)}`}});
    } catch (error) {
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 503;
      return json({
        error: status === 503 ? 'Image service unavailable. Original retained by the caller; retry later.' : error.message,
        ...(status !== 503 && error.code ? { code: error.code } : {}),
        ...(status === 409 && error.currentUpdateTime ? { currentUpdateTime: error.currentUpdateTime } : {}),
      }, status);
    }
  } };
}
export default createImageWorker();
