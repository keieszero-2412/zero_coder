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
