import assert from 'node:assert/strict';
import test from 'node:test';
import { createImageWorker } from '../../workers/images/src/index.js';
import { buildWorkerProvidersFromEnv, createAiStateStore, handleAiChatRequest } from '../../workers/images/src/aiProxy.js';

function createFakeKv() {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, val) {
      map.set(key, String(val));
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function makeEnv(overrides = {}) {
  return {
    ENVIRONMENT: 'local',
    IMAGES_ENABLED: 'true',
    FIREBASE_PROJECT_ID: 'demo-zerocoder-r2',
    ALLOWED_ORIGINS: 'http://localhost:4177',
    PRIVATE_R2: {},
    GROQ_API_KEY: 'test-groq-secret-1,test-groq-secret-2',
    GEMINI_API_KEY: 'test-gemini-secret-1',
    OPENROUTER_API_KEY: 'test-or-secret-1',
    AI_RATE_LIMIT_PER_MIN: '12',
    ...overrides,
  };
}

test('Worker /v1/ai/chat handles OPTIONS preflight, rejects non-POST (405), and blocks unauthenticated callers (401) with 0 upstream calls', async () => {
  let upstreamCalls = 0;
  const worker = createImageWorker({
    verifyToken: async (token) => {
      if (token === 'valid-tok') return { sub: 'user-1', email: 'u1@example.com' };
      throw new Error('bad token');
    },
    makeRepository: () => ({ authorize: async () => ({ role: 'User' }) }),
    fetcher: async () => {
      upstreamCalls += 1;
      return new Response('{}', { status: 200 });
    },
  });

  const env = makeEnv();
  const origin = 'http://localhost:4177';

  const optRes = await worker.fetch(new Request('http://127.0.0.1:18787/v1/ai/chat', {
    method: 'OPTIONS',
    headers: { Origin: origin },
  }), env);
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers.get('access-control-allow-origin'), origin);

  const getRes = await worker.fetch(new Request('http://127.0.0.1:18787/v1/ai/chat', {
    method: 'GET',
    headers: { Origin: origin, Authorization: 'Bearer valid-tok' },
  }), env);
  assert.equal(getRes.status, 405);

  const unauthRes = await worker.fetch(new Request('http://127.0.0.1:18787/v1/ai/chat', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
  }), env);
  assert.equal(unauthRes.status, 401);

  const badTokRes = await worker.fetch(new Request('http://127.0.0.1:18787/v1/ai/chat', {
    method: 'POST',
    headers: { Origin: origin, Authorization: 'Bearer invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
  }), env);
  assert.equal(badTokRes.status, 401);
  assert.equal(upstreamCalls, 0, 'Unauthenticated requests must never call upstream AI providers');
});

test('Worker /v1/ai/chat enforces per-uid rate limit (429 USER_RATE_LIMITED) without blocking other users', async () => {
  const worker = createImageWorker({
    verifyToken: async (token) => ({ sub: token === 'tok-a' ? 'uid-a' : 'uid-b' }),
    makeRepository: () => ({ authorize: async () => ({ role: 'User' }) }),
    fetcher: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });

  const env = makeEnv({ AI_RATE_LIMIT_PER_MIN: '2' });
  const makeReq = (tok) =>
    new Request('http://127.0.0.1:18787/v1/ai/chat', {
      method: 'POST',
      headers: { Origin: 'http://localhost:4177', Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'ping' }], stream: false }),
    });

  assert.equal((await worker.fetch(makeReq('tok-a'), env)).status, 200);
  assert.equal((await worker.fetch(makeReq('tok-a'), env)).status, 200);

  const limitedRes = await worker.fetch(makeReq('tok-a'), env);
  assert.equal(limitedRes.status, 429);
  assert.ok(Number(limitedRes.headers.get('retry-after')) >= 1);
  const limitedJson = await limitedRes.json();
  assert.equal(limitedJson.code, 'USER_RATE_LIMITED');

  // Separate uid-b must still succeed
  const userBRes = await worker.fetch(makeReq('tok-b'), env);
  assert.equal(userBRes.status, 200);
});

test('Worker /v1/ai/chat validates payload size, messages count, stream flag, and clamps max_tokens', async () => {
  let capturedMaxTokens = null;
  const worker = createImageWorker({
    verifyToken: async () => ({ sub: 'uid-val' }),
    makeRepository: () => ({ authorize: async () => ({ role: 'User' }) }),
    fetcher: async (_url, init) => {
      const parsed = JSON.parse(init.body);
      capturedMaxTokens = parsed.max_tokens;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'clamped ok' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  const env = makeEnv();
  const post = (body) =>
    worker.fetch(
      new Request('http://127.0.0.1:18787/v1/ai/chat', {
        method: 'POST',
        headers: { Origin: 'http://localhost:4177', Authorization: 'Bearer ok', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      env
    );

  const streamRes = await post({ messages: [{ role: 'user', content: 'hi' }], stream: true });
  assert.equal(streamRes.status, 400);

  const tooManyMsgs = Array.from({ length: 25 }, () => ({ role: 'user', content: 'x' }));
  assert.equal((await post({ messages: tooManyMsgs })).status, 400);

  const oversized = { messages: [{ role: 'user', content: 'a'.repeat(70000) }] };
  assert.equal((await post(oversized)).status, 413);

  const clampedRes = await post({ messages: [{ role: 'user', content: 'hi' }], max_tokens: 99999 });
  assert.equal(clampedRes.status, 200);
  assert.equal(capturedMaxTokens, 2048);
});

test('Worker /v1/ai/chat persists centralized KV cooldown across independent requests and rotates keySlots + cross-provider Gemini', async () => {
  const fakeKv = createFakeKv();
  let fakeNow = 100000;
  const env = makeEnv({
    AI_STATE_KV: fakeKv,
    GROQ_API_KEY: 'secret-groq-slot0,secret-groq-slot1',
    GEMINI_API_KEY: 'secret-gemini-slot0',
  });

  const calls = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), headers: init.headers, model: body.model });
    // Fail groq slot0 (key1) on qwen with 429, succeed on groq slot1 (key2)
    if (String(url).includes('api.groq.com') && init.headers.Authorization === 'Bearer secret-groq-slot0') {
      return new Response(JSON.stringify({ error: { message: '429' } }), {
        status: 429,
        headers: { 'Retry-After': '1', 'Content-Type': 'application/json' },
      });
    }
    if (String(url).includes('generativelanguage.googleapis.com')) {
      assert.equal(String(url).includes('?key='), false, 'Gemini URL must never contain ?key=');
      assert.equal(init.headers['x-goog-api-key'], 'secret-gemini-slot0');
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini proxy OK' }] } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Groq slot1 OK' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const makeReq = () =>
    new Request('http://127.0.0.1:18787/v1/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'debug sql' }] }),
    });

  // Request 1: slot0 hits 429 -> rotates to same-model slot1
  const store1 = createAiStateStore(env);
  const res1 = await handleAiChatRequest({
    request: makeReq(),
    env,
    headers: {},
    json: (v, s = 200) => Response.json(v, { status: s }),
    claims: { sub: 'uid-1' },
    fetcher,
    now: () => fakeNow,
    stateStore: store1,
  });
  assert.equal(res1.status, 200);
  assert.deepEqual(await res1.json(), { content: 'Groq slot1 OK', provider: 'groq', model: 'qwen/qwen3.8-27b' });
  assert.equal(calls.length, 2);

  // Request 2 (independent store instance, t + 500ms): reads KV cooldown, skips slot0 without hitting network
  calls.length = 0;
  fakeNow += 500;
  const store2 = createAiStateStore(env);
  const res2 = await handleAiChatRequest({
    request: makeReq(),
    env,
    headers: {},
    json: (v, s = 200) => Response.json(v, { status: s }),
    claims: { sub: 'uid-1' },
    fetcher,
    now: () => fakeNow,
    stateStore: store2,
  });
  assert.equal(res2.status, 200);
  assert.equal(calls.length, 1, 'Slot 0 skipped from centralized KV cooldown');
  assert.equal(calls[0].headers.Authorization, 'Bearer secret-groq-slot1');

  // Cross-provider exhaustion of Groq -> Gemini 200
  fakeNow += 2000;
  calls.length = 0;
  const res3 = await handleAiChatRequest({
    request: makeReq(),
    env,
    headers: {},
    json: (v, s = 200) => Response.json(v, { status: s }),
    claims: { sub: 'uid-1' },
    fetcher: async (url, init) => {
      if (String(url).includes('api.groq.com')) {
        return new Response('{}', { status: 429, headers: { 'Retry-After': '1' } });
      }
      return fetcher(url, init);
    },
    now: () => fakeNow,
    stateStore: createAiStateStore(env),
  });
  assert.equal(res3.status, 200);
  assert.deepEqual(await res3.json(), { content: 'Gemini proxy OK', provider: 'gemini', model: 'gemini-3-flash-preview' });
});

test('Worker /v1/ai/chat redacts secrets on total exhaustion and blocks SSRF AI_UPSTREAM_MOCK_ORIGIN in production', async () => {
  const prodProviders = buildWorkerProvidersFromEnv({
    ENVIRONMENT: 'production',
    GROQ_API_KEY: 'secret-prod-key',
    AI_UPSTREAM_MOCK_ORIGIN: 'http://127.0.0.1:18888',
  });
  assert.equal(prodProviders[0].baseUrl, 'https://api.groq.com/openai/v1/chat/completions');

  const nonLoopbackLocal = buildWorkerProvidersFromEnv({
    ENVIRONMENT: 'local',
    GROQ_API_KEY: 'secret-local-key',
    AI_UPSTREAM_MOCK_ORIGIN: 'https://evil.example.com',
  });
  assert.equal(nonLoopbackLocal[0].baseUrl, 'https://api.groq.com/openai/v1/chat/completions');

  const env = makeEnv({ GROQ_API_KEY: 'super-secret-gsk-key-1234', GEMINI_API_KEY: '', OPENROUTER_API_KEY: '' });
  const res = await handleAiChatRequest({
    request: new Request('http://127.0.0.1:18787/v1/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    }),
    env,
    headers: {},
    json: (v, s = 200) => Response.json(v, { status: s }),
    claims: { sub: 'uid-ex' },
    fetcher: async () => new Response('upstream error super-secret-gsk-key-1234', { status: 500 }),
  });
  assert.equal(res.status, 503);
  const bodyText = await res.text();
  assert.equal(bodyText.includes('super-secret-gsk-key-1234'), false, 'Response must never leak secret key');
});

// ---------------------------------------------------------------------------
// Hardening: total deadline, reason-aware cooldown, per-slot in-flight cap.
// ---------------------------------------------------------------------------

const jsonResp = (v, s = 200) => Response.json(v, { status: s });
const chatReq = (content = 'hi') =>
  new Request('http://127.0.0.1:18787/v1/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content }] }),
  });
const okOpenAi = (text = 'OK') =>
  new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });
const okGemini = (text = 'OK') =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const hangUntilAbort = (init) =>
  new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => {
      const e = new Error('aborted');
      e.name = 'AbortError';
      reject(e);
    });
  });
const slotOf = (url, init) => {
  const u = String(url);
  const provider = u.includes('groq') ? 'groq' : u.includes('generativelanguage') ? 'gemini' : 'openrouter';
  const model = init.body ? JSON.parse(init.body).model || 'gemini' : '';
  const key = init.headers.Authorization || init.headers['x-goog-api-key'];
  return `${provider}|${model}|${key}`;
};
function createSlowKv(delayMs) {
  const kv = createFakeKv();
  const wait = () => new Promise((r) => setTimeout(r, delayMs));
  return {
    map: kv.map,
    puts: 0,
    async get(k) { await wait(); return kv.get(k); },
    async put(k, v, o) { this.puts += 1; await wait(); return kv.put(k, v, o); },
    async delete(k) { await wait(); return kv.delete(k); },
  };
}

test('AI proxy returns 503 AI_TIMEOUT_BUDGET within the total budget when every provider hangs', async () => {
  const env = makeEnv();
  const t0 = Date.now();
  const res = await handleAiChatRequest({
    request: chatReq(), env, headers: {}, json: jsonResp, claims: { sub: 'uid-hang' },
    fetcher: (_u, init) => hangUntilAbort(init),
    budgetMs: 700,
  });
  const elapsed = Date.now() - t0;
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, 'AI_TIMEOUT_BUDGET');
  assert.ok(elapsed < 700 + 500, `must finish near the budget, took ${elapsed}ms`);
});

test('AI proxy does not hang on slow KV: KV work is bounded by the same deadline', async () => {
  const env = makeEnv({ AI_STATE_KV: createSlowKv(5000), GEMINI_API_KEY: '', OPENROUTER_API_KEY: '' });
  const t0 = Date.now();
  const res = await handleAiChatRequest({
    request: chatReq(), env, headers: {}, json: jsonResp, claims: { sub: 'uid-slowkv' },
    fetcher: async () => okOpenAi('fast upstream'),
    budgetMs: 800,
  });
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 800 + 500, `slow KV must not block past the budget, took ${elapsed}ms`);
  assert.ok([200, 503].includes(res.status));
});

test('AI proxy error order: auth/server_error cooldowns are 503 AI_UNAVAILABLE, never 429', async () => {
  const env = makeEnv();
  const mem = new Map();
  let calls = 0;
  const fetcher = async () => { calls += 1; return new Response('{}', { status: 401 }); };
  const r1 = await handleAiChatRequest({ request: chatReq(), env, headers: {}, json: jsonResp, claims: { sub: 'u1' }, fetcher, isolateMemory: mem });
  assert.equal(r1.status, 503);
  assert.equal((await r1.json()).code, 'AI_UNAVAILABLE');
  const firstCalls = calls;
  const r2 = await handleAiChatRequest({ request: chatReq(), env, headers: {}, json: jsonResp, claims: { sub: 'u2' }, fetcher, isolateMemory: mem });
  assert.equal(r2.status, 503, 'slots cooling down for auth must not be reported as 429');
  assert.equal((await r2.json()).code, 'AI_UNAVAILABLE');
  assert.equal(calls, firstCalls, 'auth cooldown must skip every slot on the next request');

  const r3 = await handleAiChatRequest({
    request: chatReq(), env, headers: {}, json: jsonResp, claims: { sub: 'u3' }, isolateMemory: new Map(),
    fetcher: async () => new Response('{}', { status: 429, headers: { 'retry-after': '7' } }),
  });
  assert.equal(r3.status, 429);
  assert.equal((await r3.json()).code, 'UPSTREAM_RATE_LIMITED');
});

for (const [status, cooldownMs] of [[401, 600000], [500, 30000]]) {
  test(`AI proxy cools down only the failing provider:model:keySlot on ${status} for ${cooldownMs}ms`, async () => {
    const env = makeEnv({ GROQ_API_KEY: 'shared-groq-key', GEMINI_API_KEY: '', OPENROUTER_API_KEY: '' });
    const mem = new Map();
    let clock = 1_000_000;
    const seen = [];
    const warns = [];
    const origWarn = console.warn;
    console.warn = (...a) => warns.push(a.join(' '));
    try {
      const fetcher = async (url, init) => {
        const model = JSON.parse(init.body).model;
        seen.push(model);
        return model === 'qwen/qwen3.8-27b' ? new Response('{}', { status }) : okOpenAi('second model ok');
      };
      const run = (sub) => handleAiChatRequest({
        request: chatReq('secret prompt body'), env, headers: {}, json: jsonResp, claims: { sub }, fetcher, isolateMemory: mem, now: () => clock,
      });
      assert.equal((await run('a')).status, 200);
      assert.deepEqual(seen, ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b']);
      seen.length = 0; clock += 1000;
      assert.equal((await run('b')).status, 200);
      assert.deepEqual(seen, ['openai/gpt-oss-120b'], 'same key on another model stays usable');
      seen.length = 0; clock += cooldownMs;
      assert.equal((await run('c')).status, 200);
      assert.deepEqual(seen, ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b'], 'slot retried after cooldown expires');
    } finally {
      console.warn = origWarn;
    }
    const logs = warns.join('\n');
    assert.ok(logs.includes('ai_upstream_error'));
    assert.equal(logs.includes('shared-groq-key'), false, 'logs must not contain keys');
    assert.equal(logs.includes('secret prompt body'), false, 'logs must not contain message content');
  });
}

test('AI proxy concurrency: 30 users, in-flight <= 4 per slot, no new calls to a slot after its cooldown is recorded', async () => {
  const kv = createSlowKv(40);
  const env = makeEnv({ AI_STATE_KV: kv });
  const mem = new Map();
  const inflight = new Map();
  const peak = new Map();
  const cooled = new Set();
  let violations = 0;
  let groqCalls = 0;
  let release;
  const barrier = new Promise((r) => { release = r; });
  const fetcher = async (url, init) => {
    const slot = slotOf(url, init);
    if (cooled.has(slot)) violations += 1;
    inflight.set(slot, (inflight.get(slot) || 0) + 1);
    peak.set(slot, Math.max(peak.get(slot) || 0, inflight.get(slot)));
    try {
      if (String(url).includes('groq')) {
        groqCalls += 1;
        await barrier;
        cooled.add(slot);
        return new Response('{}', { status: 429, headers: { 'retry-after': '30' } });
      }
      return String(url).includes('generativelanguage') ? okGemini('g') : okOpenAi('o');
    } finally {
      inflight.set(slot, inflight.get(slot) - 1);
    }
  };
  const jobs = Array.from({ length: 30 }, (_, i) => handleAiChatRequest({
    request: chatReq(), env, headers: {}, json: jsonResp, claims: { sub: `user-${i}` }, fetcher, isolateMemory: mem,
  }));
  await new Promise((r) => setTimeout(r, 300));
  release();
  const results = await Promise.all(jobs);
  for (const [slot, p] of peak) assert.ok(p <= 4, `peak in-flight ${p} on ${slot}`);
  assert.equal(violations, 0, 'no upstream call may reach a slot after its 429 cooldown is recorded');
  assert.ok(groqCalls <= 16, `groq calls ${groqCalls} must be bounded by 4 slots x 4 in-flight (baseline 120)`);
  const statuses = results.map((r) => r.status);
  assert.ok(statuses.every((s) => s === 200 || s === 503), `unexpected statuses ${statuses}`);
  for (const [k, v] of mem) if (k.startsWith('inflight:')) assert.equal(v, 0, `slot ${k} not released`);
  console.log(`concurrency probe: groqCalls=${groqCalls} statuses=${JSON.stringify(statuses.reduce((m, s) => ({ ...m, [s]: (m[s] || 0) + 1 }), {}))}`);
});

test('AI proxy keeps a newer cooldown when an older in-flight call on the same slot succeeds', async () => {
  const env = makeEnv({ GROQ_API_KEY: 'k0', GEMINI_API_KEY: '', OPENROUTER_API_KEY: '' });
  const mem = new Map();
  let release;
  const barrier = new Promise((r) => { release = r; });
  let qwenCalls = 0;
  const fetcher = async (_url, init) => {
    const model = JSON.parse(init.body).model;
    if (model !== 'qwen/qwen3.8-27b') return okOpenAi('fallback');
    qwenCalls += 1;
    if (qwenCalls === 1) { await barrier; return okOpenAi('slow success'); }
    return new Response('{}', { status: 429, headers: { 'retry-after': '60' } });
  };
  const run = (sub) => handleAiChatRequest({ request: chatReq(), env, headers: {}, json: jsonResp, claims: { sub }, fetcher, isolateMemory: mem });
  const r1 = run('r1');
  await new Promise((r) => setTimeout(r, 20));
  const r2 = await run('r2');
  assert.equal(r2.status, 200);
  release();
  assert.equal((await r1).status, 200);
  const before = qwenCalls;
  assert.equal((await run('r3')).status, 200);
  assert.equal(qwenCalls, before, 'cooldown written by r2 must survive r1 success');
});

test('AI proxy rate limiter binding rejects before any upstream call or KV counter write', async () => {
  const kv = createSlowKv(0);
  let upstream = 0;
  const env = makeEnv({ AI_STATE_KV: kv, AI_RATE_LIMITER: { limit: async () => ({ success: false }) } });
  const res = await handleAiChatRequest({
    request: chatReq(), env, headers: {}, json: jsonResp, claims: { sub: 'uid-rl' },
    fetcher: async () => { upstream += 1; return okOpenAi(); },
  });
  assert.equal(res.status, 429);
  assert.equal((await res.json()).code, 'USER_RATE_LIMITED');
  assert.equal(upstream, 0);
  assert.equal(kv.puts, 0);
});

test('Worker /v1/ai/chat falls back Groq -> Gemini -> OpenRouter (31b then 26b) and skips cooled slots via KV', async () => {
  const fakeKv = createFakeKv();
  let fakeNow = 200000;
  const env = makeEnv({
    AI_STATE_KV: fakeKv,
    GROQ_API_KEY: 'secret-groq-k0',
    GEMINI_API_KEY: 'secret-gemini-k0',
    OPENROUTER_API_KEY: 'secret-openrouter-k0',
  });

  const calls = [];
  let failOpenRouterPrimary = false;
  const fetcher = async (url, init) => {
    const u = String(url);
    const body = JSON.parse(init.body);
    const model = u.includes('generativelanguage.googleapis.com') ? 'gemini-3-flash-preview' : body.model;
    calls.push({ url: u, model, auth: init.headers.Authorization || null, gKey: init.headers['x-goog-api-key'] || null });

    if (u.includes('api.groq.com')) {
      return new Response('{}', { status: 429, headers: { 'Retry-After': '30' } });
    }
    if (u.includes('generativelanguage.googleapis.com')) {
      return new Response('{}', { status: 500 });
    }
    if (u === 'https://openrouter.ai/api/v1/chat/completions') {
      assert.equal(init.headers.Authorization, 'Bearer secret-openrouter-k0');
      if (failOpenRouterPrimary && model === 'google/gemma-4-31b-it:free') {
        return new Response('{}', { status: 429, headers: { 'Retry-After': '30' } });
      }
      return okOpenAi(`OpenRouter OK (${model})`);
    }
    throw new Error(`Unexpected upstream URL: ${u}`);
  };

  // Pass 1: Groq (2 models -> 429) -> Gemini (500) -> OpenRouter primary model (200)
  const r1 = await handleAiChatRequest({
    request: chatReq(),
    env,
    headers: {},
    json: jsonResp,
    claims: { sub: 'uid-or-1' },
    fetcher,
    now: () => fakeNow,
    stateStore: createAiStateStore(env),
  });
  assert.equal(r1.status, 200);
  assert.deepEqual(await r1.json(), {
    content: 'OpenRouter OK (google/gemma-4-31b-it:free)',
    provider: 'openrouter',
    model: 'google/gemma-4-31b-it:free',
  });
  assert.deepEqual(
    calls.map((c) => c.model),
    ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'gemini-3-flash-preview', 'google/gemma-4-31b-it:free']
  );

  // Pass 2 (fresh store, +1s): KV cooldown skips Groq & Gemini directly to OpenRouter,
  // and primary OpenRouter 429 falls back to google/gemma-4-26b-a4b-it:free
  calls.length = 0;
  fakeNow += 1000;
  failOpenRouterPrimary = true;
  const r2 = await handleAiChatRequest({
    request: chatReq(),
    env,
    headers: {},
    json: jsonResp,
    claims: { sub: 'uid-or-1' },
    fetcher,
    now: () => fakeNow,
    stateStore: createAiStateStore(env),
  });
  assert.equal(r2.status, 200);
  assert.deepEqual(await r2.json(), {
    content: 'OpenRouter OK (google/gemma-4-26b-a4b-it:free)',
    provider: 'openrouter',
    model: 'google/gemma-4-26b-a4b-it:free',
  });
  assert.deepEqual(
    calls.map((c) => c.model),
    ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free'],
    'Cooled Groq & Gemini slots must be skipped via KV cooldown'
  );
});
