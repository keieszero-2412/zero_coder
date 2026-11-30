const MAX_AI_BODY_BYTES = 65536;
const MAX_AI_MESSAGES = 24;
const MAX_TOKENS_CAP = 2048;
const DEFAULT_MAX_TOKENS = 1500;
const DEFAULT_AI_RATE_LIMIT_PER_MIN = 12;

export const DEFAULT_GROQ_MODELS = ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b'];
export const DEFAULT_GEMINI_MODELS = ['gemini-3-flash-preview'];
export const DEFAULT_OPENROUTER_MODELS = [
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
];

export function splitApiKeys(rawValue) {
  return String(rawValue || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function resolveGroqModels(overrideStr) {
  const raw = splitApiKeys(overrideStr);
  return raw.length > 0 ? [...new Set(raw)] : [...DEFAULT_GROQ_MODELS];
}

export function parseRetryAfterMs(headerValue, defaultMs = 15000) {
  if (headerValue === null || headerValue === undefined || headerValue === '') return defaultMs;
  const trimmed = String(headerValue).trim();
  const secs = Number(trimmed);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(120000, Math.max(500, Math.round(secs * 1000)));
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const delta = parsedDate - Date.now();
    return Math.min(120000, Math.max(500, delta > 0 ? delta : defaultMs));
  }
  return defaultMs;
}

export function resolveSafeMockOrigin(env) {
  const isLocalEnv = env?.ENVIRONMENT === 'local' || env?.ALLOW_LOCAL_MOCK_UPSTREAM === 'true';
  if (!isLocalEnv) return '';
  const raw = typeof env?.AI_UPSTREAM_MOCK_ORIGIN === 'string' ? env.AI_UPSTREAM_MOCK_ORIGIN.trim() : '';
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === 'http:' &&
      ['127.0.0.1', 'localhost'].includes(parsed.hostname) &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash
    ) {
      return parsed.origin;
    }
  } catch {
    return '';
  }
  return '';
}

function rewriteUpstreamUrl(urlStr, mockOrigin) {
  if (!mockOrigin) return urlStr;
  const parsed = new URL(urlStr);
  return `${mockOrigin}${parsed.pathname}${parsed.search}`;
}

export function buildWorkerProvidersFromEnv(env = {}) {
  const mockOrigin = resolveSafeMockOrigin(env);
  const groqModels = resolveGroqModels(env.GROQ_FALLBACK_MODELS);
  const groqKeys = splitApiKeys(env.GROQ_API_KEY);
  const geminiKeys = splitApiKeys(env.GEMINI_API_KEY);
  const openRouterKeys = splitApiKeys(env.OPENROUTER_API_KEY);
  const list = [];

  for (const model of groqModels) {
    groqKeys.forEach((apiKey, keySlot) => {
      list.push({
        providerId: 'groq',
        type: 'openai-compatible',
        model,
        keySlot,
        apiKey,
        baseUrl: rewriteUpstreamUrl('https://api.groq.com/openai/v1/chat/completions', mockOrigin),
        timeoutMs: 8000,
      });
    });
  }

  for (const model of DEFAULT_GEMINI_MODELS) {
    geminiKeys.forEach((apiKey, keySlot) => {
      list.push({
        providerId: 'gemini',
        type: 'gemini',
        model,
        keySlot,
        apiKey,
        baseUrl: rewriteUpstreamUrl(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          mockOrigin
        ),
        timeoutMs: 12000,
      });
    });
  }

  for (const model of DEFAULT_OPENROUTER_MODELS) {
    openRouterKeys.forEach((apiKey, keySlot) => {
      list.push({
        providerId: 'openrouter',
        type: 'openai-compatible',
        model,
        keySlot,
        apiKey,
        baseUrl: rewriteUpstreamUrl('https://openrouter.ai/api/v1/chat/completions', mockOrigin),
        timeoutMs: 12000,
      });
    });
  }

  return list;
}

export function createAiStateStore(env, isolateMemory = new Map()) {
  const kv =
    env?.AI_STATE_KV &&
    typeof env.AI_STATE_KV.get === 'function' &&
    typeof env.AI_STATE_KV.put === 'function'
      ? env.AI_STATE_KV
      : null;

  return {
    isCentralized: Boolean(kv),
    async getCooldownUntil(cooldownKey, nowMs) {
      if (kv) {
        try {
          const raw = await kv.get(`cooldown:${cooldownKey}`);
          if (!raw) return 0;
          const parsed = JSON.parse(raw);
          return Number(parsed?.expiresAt) || 0;
        } catch {
          return 0;
        }
      }
      const val = isolateMemory.get(`cooldown:${cooldownKey}`) || 0;
      if (val <= nowMs) {
        isolateMemory.delete(`cooldown:${cooldownKey}`);
        return 0;
      }
      return val;
    },
    async setCooldownUntil(cooldownKey, expiresAt, nowMs) {
      const ttlSecs = Math.max(60, Math.ceil((expiresAt - nowMs) / 1000) + 5);
      if (kv) {
        try {
          await kv.put(`cooldown:${cooldownKey}`, JSON.stringify({ expiresAt }), { expirationTtl: ttlSecs });
          return;
        } catch {
          // Fall through to isolate memory if KV write fails
        }
      }
      isolateMemory.set(`cooldown:${cooldownKey}`, expiresAt);
    },
    async clearCooldown(cooldownKey) {
      if (kv) {
        try {
          await kv.delete?.(`cooldown:${cooldownKey}`);
        } catch {
          // Ignore delete failures
        }
      }
      isolateMemory.delete(`cooldown:${cooldownKey}`);
    },
    async checkAndIncrementUserLimit(uid, limitPerMin, nowMs) {
      const minute = Math.floor(nowMs / 60000);
      const bucketKey = `ratelimit:ai:${uid}:${minute}`;
      const resetMs = (minute + 1) * 60000 - nowMs;

      if (kv) {
        try {
          const raw = await kv.get(bucketKey);
          const count = (raw ? Number(JSON.parse(raw)?.count) : 0) || 0;
          if (count >= limitPerMin) {
            return { allowed: false, count, retryAfterMs: Math.max(1000, resetMs) };
          }
          await kv.put(bucketKey, JSON.stringify({ count: count + 1 }), { expirationTtl: 120 });
          return { allowed: true, count: count + 1, retryAfterMs: 0 };
        } catch {
          // Fall through to isolate memory on transient KV error
        }
      }

      if (isolateMemory.size > 2000) {
        for (const [k] of isolateMemory) {
          if (k.startsWith('ratelimit:ai:') && !k.endsWith(`:${minute}`)) {
            isolateMemory.delete(k);
          }
        }
      }
      const prev = Number(isolateMemory.get(bucketKey) || 0);
      if (prev >= limitPerMin) {
        return { allowed: false, count: prev, retryAfterMs: Math.max(1000, resetMs) };
      }
      isolateMemory.set(bucketKey, prev + 1);
      return { allowed: true, count: prev + 1, retryAfterMs: 0 };
    },
  };
}

function toGeminiPayload(messages, temperature, maxTokens) {
  const systemParts = [];
  const contents = [];
  for (const m of messages) {
    if (m.role === 'system') {
      systemParts.push({ text: m.content });
    } else {
      contents.push({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.content }],
      });
    }
  }
  return {
    ...(systemParts.length > 0 ? { systemInstruction: { parts: systemParts } } : {}),
    contents,
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
    },
  };
}

async function callUpstreamProvider(provider, { messages, temperature, maxTokens, fetcher }) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), provider.timeoutMs || 12000);

  try {
    const isGemini = provider.type === 'gemini';
    const headers = isGemini
      ? { 'Content-Type': 'application/json', 'x-goog-api-key': provider.apiKey }
      : { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.apiKey}` };
    const body = isGemini
      ? toGeminiPayload(messages, temperature, maxTokens)
      : { model: provider.model, messages, temperature, max_tokens: maxTokens, stream: false };

    const res = await fetcher(provider.baseUrl, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = new Error(`${provider.providerId} upstream error (${res.status})`);
      err.status = res.status;
      if (res.status === 429) {
        err.retryAfterMs = parseRetryAfterMs(res.headers?.get?.('retry-after'));
      }
      throw err;
    }

    const data = await res.json();
    if (data?.error) {
      const err = new Error(`${provider.providerId} upstream payload error`);
      err.status = 502;
      throw err;
    }

    const content = isGemini
      ? (data?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || '').join('')
      : data?.choices?.[0]?.message?.content || '';

    if (!content || !String(content).trim()) {
      const err = new Error(`${provider.providerId} returned empty response`);
      err.status = 502;
      throw err;
    }

    return String(content);
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error(`${provider.providerId} timed out`);
      timeoutErr.status = 408;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function handleAiChatRequest({
  request,
  env,
  headers,
  json,
  claims,
  fetcher = fetch,
  now = () => Date.now(),
  stateStore = null,
  isolateMemory = new Map(),
}) {
  if (request.method !== 'POST') {
    return json({ error: 'Method is not supported.', code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const contentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return json({ error: 'Content-Type must be application/json.', code: 'INVALID_CONTENT_TYPE' }, 400);
  }

  const declaredLen = request.headers.get('content-length');
  if (declaredLen && (!/^\d+$/.test(declaredLen) || Number(declaredLen) > MAX_AI_BODY_BYTES)) {
    return json({ error: 'AI request payload exceeds 64 KB limit.', code: 'PAYLOAD_TOO_LARGE' }, 413);
  }

  const rawBody = await request.text();
  if (rawBody.length > MAX_AI_BODY_BYTES) {
    return json({ error: 'AI request payload exceeds 64 KB limit.', code: 'PAYLOAD_TOO_LARGE' }, 413);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Invalid JSON body.', code: 'INVALID_JSON' }, 400);
  }

  if (payload?.stream === true) {
    return json(
      { error: 'Streaming mode is not supported on this endpoint (use stream: false).', code: 'STREAM_NOT_SUPPORTED' },
      400
    );
  }

  const messages = payload?.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_AI_MESSAGES) {
    return json(
      { error: `messages must be an array of 1 to ${MAX_AI_MESSAGES} items.`, code: 'INVALID_MESSAGES' },
      400
    );
  }

  for (const msg of messages) {
    if (
      !msg ||
      !['system', 'user', 'assistant'].includes(msg.role) ||
      typeof msg.content !== 'string' ||
      !msg.content.trim()
    ) {
      return json({ error: 'Each message must have valid role and non-empty string content.', code: 'INVALID_MESSAGES' }, 400);
    }
  }

  const maxTokens = Math.min(MAX_TOKENS_CAP, Math.max(1, Math.round(Number(payload?.max_tokens) || DEFAULT_MAX_TOKENS)));
  const rawTemp = Number(payload?.temperature);
  const temperature = Number.isFinite(rawTemp) ? Math.min(2, Math.max(0, rawTemp)) : 0.6;

  const store = stateStore || createAiStateStore(env, isolateMemory);
  const limitPerMin = Math.max(1, Number(env?.AI_RATE_LIMIT_PER_MIN) || DEFAULT_AI_RATE_LIMIT_PER_MIN);
  const nowMs = now();

  if (env?.AI_RATE_LIMITER && typeof env.AI_RATE_LIMITER.limit === 'function') {
    const rl = await env.AI_RATE_LIMITER.limit({ key: `ai:${claims.sub}` });
    if (!rl?.success) {
      return Response.json(
        {
          error: 'Bạn đã gửi quá nhiều yêu cầu AI. Vui lòng đợi giây lát rồi thử lại.',
          code: 'USER_RATE_LIMITED',
          retryAfterMs: 15000,
        },
        { status: 429, headers: { ...headers, 'Retry-After': '15' } }
      );
    }
  }

  const userLimit = await store.checkAndIncrementUserLimit(claims.sub, limitPerMin, nowMs);
  if (!userLimit.allowed) {
    const retrySecs = Math.max(1, Math.ceil(userLimit.retryAfterMs / 1000));
    return Response.json(
      {
        error: `Bạn đã gửi quá nhiều yêu cầu AI trong phút này. Vui lòng đợi khoảng ${retrySecs} giây rồi thử lại.`,
        code: 'USER_RATE_LIMITED',
        retryAfterMs: userLimit.retryAfterMs,
      },
      { status: 429, headers: { ...headers, 'Retry-After': String(retrySecs) } }
    );
  }

  const providers = buildWorkerProvidersFromEnv(env);
  if (providers.length === 0) {
    return json({ error: 'AI proxy has no provider keys configured.', code: 'AI_NOT_CONFIGURED' }, 503);
  }

  const errors = [];
  for (const provider of providers) {
    const cooldownKey = `${provider.providerId}:${provider.model}:k${provider.keySlot}`;
    const currentTs = now();
    const blockedUntil = await store.getCooldownUntil(cooldownKey, currentTs);
    if (blockedUntil > currentTs) {
      errors.push({
        provider: provider.providerId,
        model: provider.model,
        status: 429,
        retryAfterMs: blockedUntil - currentTs,
      });
      continue;
    }

    try {
      const content = await callUpstreamProvider(provider, { messages, temperature, maxTokens, fetcher });
      await store.clearCooldown(cooldownKey);
      return json({ content, provider: provider.providerId, model: provider.model }, 200);
    } catch (err) {
      const status = err?.status || 500;
      const is429 = status === 429;
      const retryMs = is429 ? err?.retryAfterMs || 15000 : 0;
      if (is429) {
        await store.setCooldownUntil(cooldownKey, now() + retryMs, now());
      }
      errors.push({
        provider: provider.providerId,
        model: provider.model,
        status,
        retryAfterMs: retryMs,
      });
    }
  }

  const all429 = errors.length > 0 && errors.every((e) => e.status === 429);
  if (all429) {
    const minWaitMs = errors.reduce((m, e) => (e.retryAfterMs > 0 ? Math.min(m, e.retryAfterMs) : m), 15000);
    const waitSecs = Math.max(1, Math.ceil(minWaitMs / 1000));
    return Response.json(
      {
        error: `Hệ thống AI đang bị quá tải (${errors.length} slot chạm giới hạn 429). Vui lòng đợi khoảng ${waitSecs} giây rồi thử lại.`,
        code: 'UPSTREAM_RATE_LIMITED',
        retryAfterMs: minWaitMs,
      },
      { status: 429, headers: { ...headers, 'Retry-After': String(waitSecs) } }
    );
  }

  return json(
    {
      error: 'Không thể kết nối tới nhà cung cấp AI lúc này. Vui lòng thử lại sau.',
      code: 'AI_UNAVAILABLE',
    },
    503
  );
}
