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

const DEFAULT_AI_TOTAL_BUDGET_MS = 20000;
const MIN_AI_TOTAL_BUDGET_MS = 5000;
const MAX_AI_TOTAL_BUDGET_MS = 24000;
const MIN_REMAINING_TO_TRY_MS = 1500;
const MAX_INFLIGHT_PER_SLOT = 4;
const MAX_KV_OP_MS = 1000;
const BUSY_RETRY_DELAY_MS = 50;
const AUTH_COOLDOWN_MS = 600000;
const SERVER_ERROR_COOLDOWN_MS = 30000;

class DeadlineError extends Error {
  constructor() {
    super('deadline exceeded');
    this.name = 'DeadlineError';
  }
}

// Races a promise against the remaining budget. Rejects with DeadlineError on timeout;
// the original promise keeps running but is no longer awaited.
function withinDeadline(promise, remainingMs) {
  if (!(remainingMs > 0)) return Promise.reject(new DeadlineError());
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError()), remainingMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function resolveAiTotalBudgetMs(env) {
  const raw = Number(env?.AI_TOTAL_BUDGET_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_AI_TOTAL_BUDGET_MS;
  return Math.min(MAX_AI_TOTAL_BUDGET_MS, Math.max(MIN_AI_TOTAL_BUDGET_MS, Math.round(raw)));
}

// Maps an upstream failure to a cooldown reason. 400/other 4xx get no cooldown because
// they usually depend on the request itself, not on the slot.
export function classifyUpstreamFailure(status) {
  if (status === 429) return 'rate_limited';
  if (status === 401 || status === 403) return 'auth';
  if (status === 408 || status >= 500) return 'server_error';
  return null;
}

function parseCooldownRecord(raw) {
  if (!raw) return null;
  const expiresAt = Number(raw.expiresAt) || 0;
  if (!expiresAt) return null;
  const reason = ['rate_limited', 'auth', 'server_error'].includes(raw.reason) ? raw.reason : 'rate_limited';
  return { expiresAt, reason, setAtMs: Number(raw.setAtMs) || 0 };
}

export function createAiStateStore(env, isolateMemory = new Map(), { remainingMs = null } = {}) {
  const kv =
    env?.AI_STATE_KV &&
    typeof env.AI_STATE_KV.get === 'function' &&
    typeof env.AI_STATE_KV.put === 'function'
      ? env.AI_STATE_KV
      : null;
  // Every KV call is bounded by the request deadline when one is supplied; a timeout is
  // treated like a KV failure and falls back to isolate memory.
  // After one KV timeout the rest of the request skips KV instead of paying the wait again.
  let kvDegraded = false;
  const kvCall = async (fn) => {
    if (typeof remainingMs !== 'function') return fn();
    if (kvDegraded) throw new DeadlineError();
    try {
      return await withinDeadline(fn(), Math.min(MAX_KV_OP_MS, remainingMs()));
    } catch (err) {
      if (err instanceof DeadlineError) kvDegraded = true;
      throw err;
    }
  };

  const readLocalCooldown = (cooldownKey, nowMs) => {
    const rec = isolateMemory.get(`cooldown:${cooldownKey}`);
    if (!rec) return null;
    if (rec.expiresAt <= nowMs) {
      isolateMemory.delete(`cooldown:${cooldownKey}`);
      return null;
    }
    return rec;
  };

  return {
    isCentralized: Boolean(kv),
    // Synchronous: safe to call between other synchronous checks without yielding.
    getLocalCooldown: readLocalCooldown,
    // Keeps whichever record expires later, so an older request can never shorten a newer cooldown.
    setLocalCooldown(cooldownKey, rec) {
      const current = isolateMemory.get(`cooldown:${cooldownKey}`);
      if (!current || rec.expiresAt >= current.expiresAt) {
        isolateMemory.set(`cooldown:${cooldownKey}`, rec);
      }
    },
    // Isolate memory first; KV only when the isolate has no live record.
    async getCooldown(cooldownKey, nowMs) {
      const local = readLocalCooldown(cooldownKey, nowMs);
      if (local || !kv) return local;
      try {
        const raw = await kvCall(() => kv.get(`cooldown:${cooldownKey}`));
        const rec = raw ? parseCooldownRecord(JSON.parse(raw)) : null;
        if (!rec || rec.expiresAt <= nowMs) return null;
        this.setLocalCooldown(cooldownKey, rec);
        return rec;
      } catch {
        return null;
      }
    },
    async persistCooldown(cooldownKey, rec, nowMs) {
      if (!kv) return;
      const ttlSecs = Math.max(60, Math.ceil((rec.expiresAt - nowMs) / 1000) + 5);
      try {
        await kvCall(() => kv.put(`cooldown:${cooldownKey}`, JSON.stringify(rec), { expirationTtl: ttlSecs }));
      } catch {
        // The isolate copy already holds the cooldown.
      }
    },
    // Backwards-compatible helpers.
    async getCooldownUntil(cooldownKey, nowMs) {
      return (await this.getCooldown(cooldownKey, nowMs))?.expiresAt || 0;
    },
    async setCooldownUntil(cooldownKey, expiresAt, nowMs) {
      const rec = { expiresAt, reason: 'rate_limited', setAtMs: nowMs };
      this.setLocalCooldown(cooldownKey, rec);
      await this.persistCooldown(cooldownKey, rec, nowMs);
    },
    async clearCooldown(cooldownKey) {
      if (kv) {
        try {
          await kvCall(() => kv.delete?.(`cooldown:${cooldownKey}`));
        } catch {
          // Ignore delete failures
        }
      }
      isolateMemory.delete(`cooldown:${cooldownKey}`);
    },
    // Synchronous slot reservation: check and increment with no await in between.
    tryAcquireSlot(slotKey, max = MAX_INFLIGHT_PER_SLOT) {
      const key = `inflight:${slotKey}`;
      const current = Number(isolateMemory.get(key) || 0);
      if (current >= max) return false;
      isolateMemory.set(key, current + 1);
      return true;
    },
    releaseSlot(slotKey) {
      const key = `inflight:${slotKey}`;
      const current = Number(isolateMemory.get(key) || 0);
      isolateMemory.set(key, Math.max(0, current - 1));
    },
    async checkAndIncrementUserLimit(uid, limitPerMin, nowMs) {
      const minute = Math.floor(nowMs / 60000);
      const bucketKey = `ratelimit:ai:${uid}:${minute}`;
      const resetMs = (minute + 1) * 60000 - nowMs;

      if (kv) {
        try {
          const raw = await kvCall(() => kv.get(bucketKey));
          const count = (raw ? Number(JSON.parse(raw)?.count) : 0) || 0;
          if (count >= limitPerMin) {
            return { allowed: false, count, retryAfterMs: Math.max(1000, resetMs) };
          }
          await kvCall(() => kv.put(bucketKey, JSON.stringify({ count: count + 1 }), { expirationTtl: 120 }));
          return { allowed: true, count: count + 1, retryAfterMs: 0 };
        } catch {
          // Fall through to isolate memory on transient KV error or deadline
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


async function callUpstreamProvider(provider, { messages, temperature, maxTokens, fetcher, timeoutMs }) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs || provider.timeoutMs || 12000);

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

function logUpstreamError(provider, status, reason, cooldownMs) {
  try {
    console.warn(
      JSON.stringify({
        evt: 'ai_upstream_error',
        provider: provider.providerId,
        model: provider.model,
        keySlot: provider.keySlot,
        status,
        reason: reason || 'none',
        cooldownMs,
      })
    );
  } catch {
    // Logging must never break the request.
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
  budgetMs = null,
}) {
  // Deadline: measured from handler entry; covers body read, rate limiting, KV and upstream calls.
  const startMs = Date.now();
  const totalBudgetMs = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : resolveAiTotalBudgetMs(env);
  const deadlineMs = startMs + totalBudgetMs;
  const remainingMs = () => deadlineMs - Date.now();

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

  const store = stateStore || createAiStateStore(env, isolateMemory, { remainingMs });
  const limitPerMin = Math.max(1, Number(env?.AI_RATE_LIMIT_PER_MIN) || DEFAULT_AI_RATE_LIMIT_PER_MIN);
  const nowMs = now();

  // Layer 1: Cloudflare rate limiter binding (approximate, per location). Runs before any
  // KV counter write or upstream call. A binding that does not answer in time fails open
  // to layer 2.
  if (env?.AI_RATE_LIMITER && typeof env.AI_RATE_LIMITER.limit === 'function') {
    let rl = { success: true };
    try {
      rl = await withinDeadline(env.AI_RATE_LIMITER.limit({ key: `ai:${claims.sub}` }), remainingMs());
    } catch {
      rl = { success: true };
    }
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

  // Layer 2: per-uid counter in KV (isolate memory fallback).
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

  let outcomes = [];
  let attempts = 0;
  let timedOutAttempts = 0;
  let budgetExhausted = false;
  const minRemainingToTryMs = Math.min(MIN_REMAINING_TO_TRY_MS, Math.floor(totalBudgetMs / 4));

  // One pass tries each slot at most once. A slot that is full is skipped without waiting.
  // Only when a pass skipped some slot as busy, and nothing succeeded, does the request
  // wait briefly and make another pass, so bursts queue inside the deadline instead of
  // failing while every slot is momentarily occupied.
  for (;;) {
    outcomes = [];
    let busySkipped = false;
    for (const provider of providers) {
      if (remainingMs() < minRemainingToTryMs) {
        budgetExhausted = true;
        break;
      }
      const slotKey = `${provider.providerId}:${provider.model}:k${provider.keySlot}`;

      // Isolate first, then KV (bounded by the deadline).
      let cooldown = await store.getCooldown(slotKey, now());
      if (!cooldown) {
        // Re-check the isolate after the KV await: a concurrent request may have just failed here.
        cooldown = store.getLocalCooldown(slotKey, now());
      }
      if (cooldown) {
        outcomes.push({ reason: cooldown.reason, retryAfterMs: Math.max(0, cooldown.expiresAt - now()) });
        continue;
      }
      if (!store.tryAcquireSlot(slotKey)) {
        busySkipped = true;
        outcomes.push({ reason: 'busy', retryAfterMs: 0 });
        continue;
      }

      attempts += 1;
      try {
        const timeoutMs = Math.max(1, Math.min(provider.timeoutMs || 12000, remainingMs()));
        const content = await callUpstreamProvider(provider, { messages, temperature, maxTokens, fetcher, timeoutMs });
        // Success never clears a cooldown: any live cooldown on this slot was written by a
        // concurrent request after this call started, and is newer information.
        return json({ content, provider: provider.providerId, model: provider.model }, 200);
      } catch (err) {
        const status = err?.status || 500;
        if (status === 408) timedOutAttempts += 1;
        const reason = classifyUpstreamFailure(status);
        const cooldownMs =
          reason === 'rate_limited'
            ? err?.retryAfterMs || 15000
            : reason === 'auth'
              ? AUTH_COOLDOWN_MS
              : reason === 'server_error'
                ? SERVER_ERROR_COOLDOWN_MS
                : 0;
        if (reason) {
          const t = now();
          const rec = { expiresAt: t + cooldownMs, reason, setAtMs: t };
          store.setLocalCooldown(slotKey, rec); // synchronous, before any await
          await store.persistCooldown(slotKey, rec, t);
        }
        logUpstreamError(provider, status, reason, cooldownMs);
        outcomes.push({ reason: reason || 'failed', retryAfterMs: reason === 'rate_limited' ? cooldownMs : 0 });
      } finally {
        store.releaseSlot(slotKey);
      }
    }
    if (budgetExhausted || !busySkipped) break;
    const waitMs = Math.min(BUSY_RETRY_DELAY_MS, remainingMs() - minRemainingToTryMs);
    if (waitMs <= 0) {
      budgetExhausted = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }

  if (budgetExhausted || (attempts > 0 && timedOutAttempts === attempts)) {
    return json(
      {
        error: 'Nhà cung cấp AI phản hồi quá chậm. Vui lòng thử lại sau ít phút.',
        code: 'AI_TIMEOUT_BUDGET',
      },
      503
    );
  }

  const allRateLimited = outcomes.length > 0 && outcomes.every((o) => o.reason === 'rate_limited');
  if (allRateLimited) {
    const minWaitMs = outcomes.reduce((m, o) => (o.retryAfterMs > 0 ? Math.min(m, o.retryAfterMs) : m), 15000);
    const waitSecs = Math.max(1, Math.ceil(minWaitMs / 1000));
    return Response.json(
      {
        error: `Hệ thống AI đang bị quá tải (${outcomes.length} slot chạm giới hạn 429). Vui lòng đợi khoảng ${waitSecs} giây rồi thử lại.`,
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
