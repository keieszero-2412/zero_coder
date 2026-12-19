// =============================================
// Worker-Proxied Multi-Provider AI Service
// =============================================
// All live AI API keys and provider failovers live strictly server-side
// in the Cloudflare Worker (POST /v1/ai/chat). Zero AI keys are bundled into src/.

export const AI_FALLBACK_MODELS = ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b'];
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

export function isLocalRouterAllowed({ isDev, hostname } = {}) {
  const devFlag =
    isDev !== undefined
      ? Boolean(isDev)
      : Boolean(typeof import.meta !== 'undefined' && import.meta.env?.DEV);
  if (!devFlag) return false;
  const host = String(
    hostname !== undefined ? hostname : (globalThis?.location?.hostname || '')
  ).toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function validateWorkerBaseUrl(rawUrl, allowLoopback = false) {
  if (!rawUrl) return '';
  const parsed = new URL(rawUrl);
  const isLoopback =
    allowLoopback && parsed.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLoopback) {
    throw new Error('AI Worker API requires HTTPS (or an explicit local loopback endpoint).');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Invalid AI Worker API URL.');
  }
  return rawUrl.replace(/\/$/, '');
}

async function resolveWorkerContext({ workerUrl = '', getIdToken = null } = {}) {
  if (workerUrl && typeof getIdToken === 'function') {
    return {
      root: validateWorkerBaseUrl(workerUrl, true),
      getIdToken,
    };
  }
  const { auth, envConfig } = await import('./firebase.js');
  const allowLoopback = Boolean(envConfig?.useEmulator || isLocalRouterAllowed());
  const viteAiUrl = typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_AI_WORKER_URL || '') : '';
  const viteImgUrl = typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_IMAGES_WORKER_URL || '') : '';
  const rawUrl = workerUrl || viteAiUrl || envConfig?.workerUrl || viteImgUrl || '';
  if (!rawUrl) {
    throw new Error('AI Worker proxy chưa được cấu hình (VITE_IMAGES_WORKER_URL).');
  }
  const root = validateWorkerBaseUrl(rawUrl, allowLoopback);
  const tokenResolver =
    typeof getIdToken === 'function'
      ? getIdToken
      : async (forceRefresh = false) => {
          if (!auth?.currentUser?.getIdToken) {
            const err = new Error('Vui lòng đăng nhập để sử dụng Trợ lý AI.');
            err.status = 401;
            throw err;
          }
          return await auth.currentUser.getIdToken(forceRefresh);
        };
  return { root, getIdToken: tokenResolver };
}

const OPENING_GREETING = /^(?:xin chào|chào|hi|hello)(?: (?:bạn|zero))?[.!?,\s]*$/iu;
const LONG_REQUEST = /chi tiết|từng bước|giải thích k[ỹĩ]|sửa|gỡ lỗi|chẩn đoán|\b(?:debug(?:ging)?|fix(?:ing)?|in detail|detailed|step[ -]by[ -]step)\b/iu;
const COMPARISON = /so sánh|phân biệt|khác nhau|khác gì|khác biệt|\b(?:compare|comparison|versus|vs|differences?)\b/iu;
const EXAMPLE = /ví dụ|minh họa|viết (?:mã|code|sql|truy vấn)|\b(?:examples?|sample|snippet|code)\b/iu;
const ENUMERATION = /liệt kê|danh sách|\blist\b/iu;
const SHORT_REQUEST = /là gì|khái niệm|định nghĩa|nghĩa là|ở đâu|khi nào|để làm gì|tại sao|vì sao|sao lại|thế nào|còn .*thì sao|\b(?:what is|what are|where|why|when|define)\b/iu;
const ZERO_INTRO = /^\s*(?:(?:xin )?chào bạn[!,.\s]+)?(?:mình|tôi) là (?:\*\*)?Zero(?:\*\*)?[.!]+\s*/iu;

export async function callAiViaWorker({
  systemPrompt = '',
  chatHistory = [],
  userMessage = '',
  isDebug = false,
  workerUrl = '',
  getIdToken = null,
  fetcher = (...args) => globalThis.fetch(...args),
  inFlightMap = inFlightRequests,
  dedupKey = null,
  maxHistoryTurns = 8,
  maxHistoryChars = 6000,
} = {}) {
  if (dedupKey && inFlightMap.has(dedupKey)) {
    return inFlightMap.get(dedupKey);
  }

  // Explain/Debug/Fix can send a single intent even in an ongoing conversation.
  const request = userMessage.trim().normalize('NFC');
  const detailed = isDebug || LONG_REQUEST.test(request);
  const greeting = OPENING_GREETING.test(request);
  // Prefer a larger budget for mixed requests and use 800 for unknown intent.
  const comparison = COMPARISON.test(request);
  const example = EXAMPLE.test(request);
  const medium = comparison || example || ENUMERATION.test(request);
  const short = !medium && (greeting || SHORT_REQUEST.test(request));
  const mayGreet = !detailed && chatHistory.length <= 1 && greeting;
  const replyStyle = mayGreet
    ? 'You may greet the student briefly. Say only "Chào bạn, mình là Zero."'
    : 'Do not greet or introduce yourself. Start with the answer, even if earlier replies included greetings.';
  const lengthRule = detailed
    ? 'Give the requested detail. For debugging, use 1–3 short sentences for the diagnosis and preserve all required sections and complete code blocks.'
    : 'Use one paragraph of 1–3 short sentences total. For a definition or follow-up, give just the answer. Include a concise code example only when requested. Only for an actual enumeration, use a list of at most 5 lines without intro or recap.';
  let prompt = `${systemPrompt}
REPLY FORMAT (Vietnamese):
${replyStyle}
${lengthRule}
Never end with a question or offer more help. Stop after the answer.`;
  if (comparison && !example && !detailed) {
    prompt += '\nChỉ so sánh bằng lời trong 1–3 câu. Không thêm ví dụ, bảng hoặc khối mã.';
  }

  const trimmedHistory = trimChatHistory(chatHistory, {
    maxTurns: maxHistoryTurns,
    maxChars: maxHistoryChars,
  });

  const execute = async () => {
    const { root, getIdToken: resolveToken } = await resolveWorkerContext({ workerUrl, getIdToken });
    const body = buildOpenAIRequestBody('auto', prompt, trimmedHistory, userMessage);
    if (!detailed) body.max_tokens = short ? 300 : 800;
    body.stream = false;

    const sendOnce = async (forceRefresh) => {
      const token = await resolveToken(forceRefresh);
      if (!token) {
        const authErr = new Error('Vui lòng đăng nhập để sử dụng Trợ lý AI.');
        authErr.status = 401;
        throw authErr;
      }
      return await fetcher(`${root}/v1/ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
        redirect: 'error',
      });
    };

    let response = await sendOnce(false);
    if (response.status === 401) {
      response = await sendOnce(true);
    }

    if (!response.ok) {
      let data = {};
      try {
        data = await response.json();
      } catch {
        data = {};
      }
      if (response.status === 401) {
        const authErr = new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để sử dụng Trợ lý AI.');
        authErr.status = 401;
        throw authErr;
      }
      if (response.status === 429) {
        const retryMs = Number(data?.retryAfterMs) || parseRetryAfterMs(response.headers?.get?.('retry-after'));
        const waitSecs = Math.max(1, Math.ceil(retryMs / 1000));
        const rateErr = new Error(
          data?.error ||
            `Bạn hoặc hệ thống AI đang chạm giới hạn 429. Vui lòng đợi khoảng ${waitSecs} giây rồi thử lại.`
        );
        rateErr.status = 429;
        rateErr.code = data?.code || 'RATE_LIMITED';
        rateErr.retryAfterMs = retryMs;
        throw rateErr;
      }
      const apiErr = new Error(data?.error || `Không thể kết nối AI proxy (${response.status}).`);
      apiErr.status = response.status;
      apiErr.code = data?.code || 'AI_PROXY_ERROR';
      throw apiErr;
    }

    const data = await response.json();
    const text = String(data?.content || '');
    if (!text.trim()) {
      const emptyErr = new Error('AI proxy trả về phản hồi rỗng. Vui lòng thử lại.');
      emptyErr.status = 502;
      throw emptyErr;
    }

    return {
      text: mayGreet ? text : (text.replace(ZERO_INTRO, '') || text),
      providerName: data?.provider || 'worker',
      modelName: data?.model || 'proxy',
    };
  };

  const promise = execute().finally(() => {
    if (dedupKey) inFlightMap.delete(dedupKey);
  });

  if (dedupKey) {
    inFlightMap.set(dedupKey, promise);
  }
  return promise;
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

export function estimateRequestTokens({
  systemPrompt = '',
  chatHistory = [],
  userMessage = '',
  expectedReplyTokens = 350,
} = {}) {
  const systemTokens = Math.ceil(String(systemPrompt || '').length / 4);
  const historyChars = (Array.isArray(chatHistory) ? chatHistory : []).reduce(
    (sum, m) => sum + String(m?.content || '').length,
    0
  );
  const historyTokens = Math.ceil(historyChars / 4);
  const userTokens = Math.ceil(String(userMessage || '').length / 4);
  const inputTokens = systemTokens + historyTokens + userTokens;
  const replyTokens = Number.isFinite(expectedReplyTokens) ? Math.max(0, expectedReplyTokens) : 350;
  return {
    systemTokens,
    historyTokens,
    userTokens,
    inputTokens,
    expectedReplyTokens: replyTokens,
    totalTokens: inputTokens + replyTokens,
  };
}

export function calculateCapacityFormula({
  rpm = 0,
  tpm = 0,
  tIn = null,
  tOut = 400,
  avgTokensPerReq = 2200,
  callsPerUserPerMin = 0.4,
} = {}) {
  const safeRpm = Math.max(0, Number(rpm) || 0);
  const safeTpm = Math.max(0, Number(tpm) || 0);
  const hasExplicitSplit = Number.isFinite(Number(tIn)) && tIn !== null;
  const safeTIn = hasExplicitSplit ? Math.max(0, Number(tIn)) : null;
  const safeTOut = Math.max(0, Number(tOut) || 0);
  const safeAvgTokens = hasExplicitSplit
    ? Math.max(1, safeTIn + safeTOut)
    : Math.max(1, Number(avgTokensPerReq) || 1);
  const safeRate = Math.max(0.01, Number(callsPerUserPerMin) || 0.4);
  const tpmBoundedRpm = Math.floor(safeTpm / safeAvgTokens);
  const effectiveRpm = Math.min(safeRpm, tpmBoundedRpm);
  return {
    rpm: safeRpm,
    tpm: safeTpm,
    tIn: safeTIn,
    tOut: safeTOut,
    avgTokensPerReq: safeAvgTokens,
    tpmBoundedRpm,
    effectiveRpm,
    callsPerUserPerMin: safeRate,
    estimatedActiveUsers: Math.floor(effectiveRpm / safeRate),
  };
}

export function trimChatHistory(chatHistory = [], { maxTurns = 8, maxChars = 6000 } = {}) {
  if (!Array.isArray(chatHistory) || chatHistory.length === 0) return [];
  const slice = chatHistory.slice(-Math.max(1, maxTurns));
  const kept = [];
  let charBudget = Math.max(200, maxChars);

  for (let i = slice.length - 1; i >= 0; i -= 1) {
    const msg = slice[i];
    if (!msg || typeof msg.content !== 'string') continue;
    const len = msg.content.length;
    if (kept.length > 0 && charBudget - len < 0) {
      break;
    }
    kept.unshift({
      role: msg.role === 'user' ? 'user' : 'assistant',
      content: msg.content,
    });
    charBudget -= len;
  }
  return kept;
}

const modelCooldownUntil = new Map();
const inFlightRequests = new Map();

export function resetAiCooldownsForTest() {
  modelCooldownUntil.clear();
  inFlightRequests.clear();
}

function isRateLimitError(err) {
  const status = err?.status;
  const msg = String(err?.message || '').toLowerCase();
  return status === 429 || msg.includes('429') || msg.includes('quota') || msg.includes('rate');
}

export async function callAiWithFallback({
  providersList = [],
  systemPrompt = '',
  chatHistory = [],
  userMessage = '',
  callProviderFn = null,
  cooldownMap = modelCooldownUntil,
  inFlightMap = inFlightRequests,
  dedupKey = null,
  now = () => Date.now(),
  maxHistoryTurns = 8,
  maxHistoryChars = 6000,
} = {}) {
  const list = Array.isArray(providersList) ? providersList : [];
  if (list.length === 0) {
    throw new Error('Không có cấu hình provider khả dụng.');
  }

  if (dedupKey && inFlightMap.has(dedupKey)) {
    return inFlightMap.get(dedupKey);
  }

  const trimmedHistory = trimChatHistory(chatHistory, {
    maxTurns: maxHistoryTurns,
    maxChars: maxHistoryChars,
  });

  const execute = async () => {
    const errors = [];
    for (const provider of list) {
      const slot = Number.isInteger(provider.keySlot) ? provider.keySlot : 0;
      const cooldownKey = `${provider.providerId || provider.type || 'openai-compatible'}:${provider.model}:k${slot}`;
      const currentTs = now();
      const blockedUntil = cooldownMap.get(cooldownKey) || 0;
      if (blockedUntil > currentTs) {
        errors.push({
          provider: provider.name,
          model: provider.model,
          keySlot: slot,
          status: 429,
          retryAfterMs: blockedUntil - currentTs,
          skippedCooldown: true,
          message: `${provider.name} is in cooldown`,
        });
        continue;
      }

      try {
        let resultText;
        if (typeof callProviderFn === 'function') {
          resultText = await callProviderFn(provider, systemPrompt, trimmedHistory, userMessage);
        } else if (provider.type === 'gemini') {
          resultText = await callGemini(provider, systemPrompt, trimmedHistory, userMessage);
        } else {
          resultText = await callOpenAICompatible(provider, systemPrompt, trimmedHistory, userMessage);
        }

        if (!resultText || !String(resultText).trim()) {
          const emptyErr = new Error(`${provider.name} returned an empty response`);
          emptyErr.status = 502;
          throw emptyErr;
        }

        cooldownMap.delete(cooldownKey);
        return {
          text: String(resultText),
          providerName: provider.name,
          modelName: provider.model,
        };
      } catch (error) {
        const status = error?.status;
        const msg = error?.message || '';
        const rateLimited = isRateLimitError(error);
        const retryMs = rateLimited ? (error?.retryAfterMs || 15000) : 0;
        if (rateLimited) {
          cooldownMap.set(cooldownKey, now() + retryMs);
        }
        errors.push({
          provider: provider.name,
          model: provider.model,
          status: status || (rateLimited ? 429 : 500),
          retryAfterMs: retryMs,
          message: msg,
        });
      }
    }

    const allRateLimited = errors.length > 0 && errors.every((e) => e.status === 429);
    if (allRateLimited) {
      const minWaitMs = errors.reduce(
        (min, e) => (e.retryAfterMs > 0 ? Math.min(min, e.retryAfterMs) : min),
        15000
      );
      const waitSecs = Math.max(1, Math.ceil(minWaitMs / 1000));
      const overloadErr = new Error(
        `Hệ thống AI đang bị quá tải (${errors.length} model chạm giới hạn 429). Vui lòng đợi khoảng ${waitSecs} giây rồi thử lại.`
      );
      overloadErr.status = 429;
      overloadErr.errors = errors;
      throw overloadErr;
    }

    const providerNames = errors.map((e) => `${e.provider} (${e.status || 'error'})`).join(', ');
    const failErr = new Error(`Không thể kết nối AI. Đã thử: ${providerNames}. Vui lòng kiểm tra API Key hoặc thử lại sau.`);
    failErr.errors = errors;
    throw failErr;
  };

  const promise = execute().finally(() => {
    if (dedupKey) inFlightMap.delete(dedupKey);
  });

  if (dedupKey) {
    inFlightMap.set(dedupKey, promise);
  }
  return promise;
}

export function buildOpenAIRequestBody(model, systemPrompt, chatHistory = [], lastMessage = '') {
  const messages = [
    { role: 'system', content: systemPrompt },
  ];

  const historyBeforeLast = chatHistory.length > 0 && chatHistory[chatHistory.length - 1]?.content === lastMessage
    ? chatHistory.slice(0, -1)
    : chatHistory;

  for (const msg of historyBeforeLast) {
    messages.push({
      role: msg.role === 'user' ? 'user' : 'assistant',
      content: msg.content,
    });
  }

  messages.push({ role: 'user', content: lastMessage });

  return {
    model,
    messages,
    temperature: 0.6,
    max_tokens: 1500,
  };
}

export function buildGeminiRequestBody(systemPrompt, chatHistory = [], lastMessage = '') {
  const historyBeforeLast = chatHistory.length > 0 && chatHistory[chatHistory.length - 1]?.content === lastMessage
    ? chatHistory.slice(0, -1)
    : chatHistory;

  const contents = historyBeforeLast.map((msg) => ({
    role: msg.role === 'user' ? 'user' : 'model',
    parts: [{ text: msg.content }],
  }));
  contents.push({
    role: 'user',
    parts: [{ text: lastMessage }],
  });

  return {
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents,
    generationConfig: {
      temperature: 0.6,
      maxOutputTokens: 1500,
    },
  };
}

// --- OpenAI-Compatible API Call with Timeout ---
async function callOpenAICompatible(provider, systemPrompt, chatHistory, lastMessage) {
  const requestBody = buildOpenAIRequestBody(provider.model, systemPrompt, chatHistory, lastMessage);

  const controller = new AbortController();
  const timeoutMs = provider.timeout || 12000;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(provider.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${provider.apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      const error = new Error(`${provider.name} API error: ${errorBody.substring(0, 200)}`);
      error.status = response.status;
      if (response.status === 429) {
        error.retryAfterMs = parseRetryAfterMs(response.headers?.get('retry-after'));
      }
      throw error;
    }

    const data = await response.json();
    if (data.error) {
      const error = new Error(`${provider.name} API error: ${JSON.stringify(data.error).substring(0, 200)}`);
      error.status = response.status;
      throw error;
    }
    
    return data.choices?.[0]?.message?.content || '';
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutErr = new Error(`${provider.name} timed out after ${timeoutMs/1000}s`);
      timeoutErr.status = 408;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

// --- Gemini API Call via x-goog-api-key Header & AbortController ---
async function callGemini(provider, systemPrompt, chatHistory, lastMessage) {
  const requestBody = buildGeminiRequestBody(systemPrompt, chatHistory, lastMessage);
  const endpoint = provider.baseUrl;
  if (!endpoint) {
    throw Object.assign(new Error('Missing Gemini endpoint'), { status: 500 });
  }

  const controller = new AbortController();
  const timeoutMs = provider.timeout || 12000;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': provider.apiKey,
      },
      signal: controller.signal,
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      const error = new Error(`${provider.name} API error: ${errorBody.substring(0, 200)}`);
      error.status = response.status;
      if (response.status === 429) {
        error.retryAfterMs = parseRetryAfterMs(response.headers?.get('retry-after'));
      }
      throw error;
    }

    const data = await response.json();
    if (data.error) {
      const error = new Error(`${provider.name} API error: ${JSON.stringify(data.error).substring(0, 200)}`);
      error.status = response.status;
      throw error;
    }

    const parts = data.candidates?.[0]?.content?.parts || [];
    return parts.map((p) => p?.text || '').join('');
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutErr = new Error(`${provider.name} timed out after ${timeoutMs/1000}s`);
      timeoutErr.status = 408;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

let websiteContextCache = null;
async function getWebsiteContext() {
  if (websiteContextCache) return websiteContextCache;
  try {
    const [probsRes, lecsRes] = await Promise.all([
      fetch('/problems.json'),
      fetch('/lectures/lectures.json')
    ]);
    const probs = await probsRes.json();
    const lecsData = await lecsRes.json();
    const lecs = lecsData.lectures || [];

    let context = `\n\n--- THÔNG TIN VỀ WEBSITE ZERO CODER ---\n`;
    context += `Bạn là trợ lý ảo của nền tảng học lập trình Zero Coder. Dưới đây là danh sách toàn bộ các Bài giảng (Lectures) và Bài tập (Problems) có trên hệ thống để bạn biết tổng quan khóa học và hướng dẫn học sinh:\n\n`;

    context += `[DANH SÁCH BÀI GIẢNG HIỆN CÓ]\n`;
    lecs.forEach(l => {
      context += `- ID: ${l.id} | Tiêu đề: ${l.title}\n`;
    });

    context += `\n[DANH SÁCH BÀI TẬP HIỆN CÓ (Gộp theo danh mục)]\n`;
    const byCategory = {};
    probs.forEach(p => {
      if (!byCategory[p.category]) byCategory[p.category] = [];
      byCategory[p.category].push(`${p.id} (${p.title})`);
    });

    for (const [cat, pList] of Object.entries(byCategory)) {
      context += `- Danh mục "${cat}": ${pList.join(', ')}\n`;
    }

    websiteContextCache = context;
    return context;
  } catch (err) {
    console.warn("Could not fetch website context for AI", err);
    return "";
  }
}

// --- Main Export ---
export async function askAIForHelp(problem, userCode, testResults, chatHistory = [], isFixMode = false) {
  // --- Build prompt ---
  const isMCQ = problem.type === 'multiple_choice';
  const failingTests = testResults.filter(r => !r.passed);
  const isCorrect = testResults.length > 0 && failingTests.length === 0;

  let testContext = "";
  if (isCorrect) {
    testContext = "The student's submission is CORRECT and passes all questions/tests! You must congratulate them and confirm their answers are completely accurate.";
  } else if (failingTests.length > 0) {
    if (isFixMode) {
      testContext = `### Failing Test Results:\n${failingTests.map((r, i) => `Test Case ${i + 1}:
Code / Invocation: ${r.code || 'N/A'}
Expected: ${r.expected}
${r.error ? `Execution Error: ${r.error}` : `Got: ${r.got}`}`).join('\n\n')}

The user wants you to debug their code so that it passes ALL test cases. Briefly explain the bug root cause, preserve all unchanged working lines, and return the complete minimally-edited file wrapped in a \`\`\`python code block.`;
    } else {
      testContext = `### Kết quả kiểm tra các câu bị sai (Failing Test Results):\n${failingTests.map((r, i) => `
- ${r.code || `Câu ${i + 1}`}:
  + Đáp án đúng theo key: ${r.expected}
  + Đáp án học viên đã chọn: ${r.got}
  ${r.error ? `+ Lỗi: ${r.error}` : ''}
`).join('\n')}

Hãy cung cấp gợi ý ngắn gọn, rõ ràng giúp học viên hiểu tại sao các câu trên lại sai và hướng dẫn họ tư duy để chọn đáp án đúng. Tuyệt đối đối chiếu đúng số thứ tự câu hỏi.`;
    }
  } else {
    testContext = isMCQ 
      ? "Học viên chưa nộp bài hoặc chưa bấm kiểm tra kết quả."
      : "The student hasn't run the tests yet or test results are unavailable. Review the code for obvious logical errors or ask them to run the code to see the results.";
  }

  let problemFullDescription = problem.description || '';
  let mcqQuestionsAndAnswersBlock = "";
  let mcqSummaryBlock = "";

  if (isMCQ && problem.questions) {
    let parsedAnswers = {};
    try {
      parsedAnswers = typeof userCode === 'string' ? JSON.parse(userCode || '{}') : (userCode || {});
    } catch {
      parsedAnswers = {};
    }

    const questions = problem.questions;
    const correctAnswers = problem.correctAnswers || {};

    const questionBlocks = questions.map((q, idx) => {
      const qNum = idx + 1; // Số thứ tự hiển thị cho học viên: Câu 1, Câu 2, ..., Câu 7, Câu 8...
      const rawUserAns = parsedAnswers[idx] ?? parsedAnswers[String(idx)];
      const rawCorrectAns = correctAnswers[idx] ?? correctAnswers[String(idx)];

      let userAnsStr = "Chưa chọn";
      if (rawUserAns !== undefined && rawUserAns !== null) {
        if (Array.isArray(rawUserAns)) {
          userAnsStr = rawUserAns.length > 0 ? JSON.stringify(rawUserAns) : "Chưa chọn";
        } else {
          userAnsStr = String(rawUserAns);
        }
      }

      let correctAnsStr = "Chưa có đáp án key";
      if (rawCorrectAns !== undefined && rawCorrectAns !== null) {
        if (Array.isArray(rawCorrectAns)) {
          correctAnsStr = rawCorrectAns.length > 0 ? JSON.stringify(rawCorrectAns) : "Chưa có";
        } else {
          correctAnsStr = String(rawCorrectAns);
        }
      }

      const optionsFormatted = (q.options || []).map((opt) => `  - ${opt}`).join('\n');

      return `==============================
[CÂU HỎI SỐ ${qNum}] (Học viên gọi là "Câu ${qNum}"):
- Đề bài: ${q.text || ''}
${optionsFormatted ? `- Các phương án lựa chọn:\n${optionsFormatted}` : ''}
- ĐÁP ÁN HỌC VIÊN ĐANG CHỌN Ở CÂU ${qNum}: ${userAnsStr}
- ĐÁP ÁN ĐÚNG THEO KEY Ở CÂU ${qNum}: ${correctAnsStr}`;
    });

    mcqQuestionsAndAnswersBlock = `
### BẢNG ĐỐI CHIẾU CHI TIẾT TỪNG CÂU HỎI (ĐÃ ĐỒNG BỘ CHUẨN XÁC THEO SỐ THỨ TỰ CÂU 1 ĐẾN CÂU ${questions.length}):
${questionBlocks.join('\n\n')}

⚠️ QUY TẮC CỰC KỲ QUAN TRỌNG DÀNH CHO BẠN (AI ZERO) KHI TRẢ LỜI VỀ CÁC CÂU TRẮC NGHIỆM:
1. Học viên nhìn thấy và gọi tên các câu hỏi theo số thứ tự từ "Câu 1" đến "Câu ${questions.length}" (1-indexed).
2. Khi học viên nhắc đến "Câu X" (ví dụ: Câu 7), bạn BẮT BUỘC phải tra cứu đúng khối "[CÂU HỎI SỐ X]" (ví dụ: [CÂU HỎI SỐ 7]) ở trên.
3. TUYỆT ĐỐI KHÔNG ĐƯỢC nhầm lẫn giữa chỉ số index trong code/JSON với số thứ tự câu hỏi!
   - Ví dụ: Ở Câu 7 (tương ứng index 6), nếu học viên chọn ["B"] thì bạn phải xác nhận học viên đang chọn B. Tuyệt đối KHÔNG ĐƯỢC lấy lựa chọn của Câu 8 (index 7) đem gán cho Câu 7!
4. Hãy luôn phản hồi chính xác dựa theo bảng đối chiếu [CÂU HỎI SỐ X] ở trên.
`;

    mcqSummaryBlock = `
### TỔNG QUAN ĐÁP ÁN HỌC VIÊN ĐANG CHỌN HIỆN TẠI (THEO SỐ THỨ TỰ TỪ CÂU 1 ĐẾN CÂU ${questions.length}):
${questions.map((_, idx) => {
  const qNum = idx + 1;
  const ans = parsedAnswers[idx] ?? parsedAnswers[String(idx)];
  const display = ans !== undefined && ans !== null 
    ? (Array.isArray(ans) ? (ans.length > 0 ? JSON.stringify(ans) : 'Chưa chọn') : String(ans))
    : 'Chưa chọn';
  return `- Câu ${qNum}: ${display}`;
}).join('\n')}
`;
  }

  // Extract required function signature(s) from initialCode, answer_key, or testCases
  let requiredSignatures = [];
  if (!isMCQ) {
    if (problem.initialCode) {
      const sigMatches = problem.initialCode.match(/def\s+[a-zA-Z0-9_]+\s*\([^)]*\):/g);
      if (sigMatches) {
        requiredSignatures = [...new Set(sigMatches)];
      }
    }
    if (requiredSignatures.length === 0 && problem.answer_key) {
      const sigMatches = problem.answer_key.match(/def\s+[a-zA-Z0-9_]+\s*\([^)]*\):/g);
      if (sigMatches) {
        requiredSignatures = [...new Set(sigMatches)];
      }
    }
    if (requiredSignatures.length === 0 && problem.testCases) {
      for (const tc of problem.testCases) {
        const codeStr = tc.code || tc.input || '';
        const m = codeStr.match(/(?:print\s*\(\s*)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/);
        if (m && m[1] && !['print', 'len', 'str', 'int', 'float', 'type', 'list', 'dict', 'set', 'tuple', 'sorted', 'range'].includes(m[1])) {
          requiredSignatures.push(`def ${m[1]}(...):`);
          break;
        }
      }
    }
  }

  const funcSignatureNote = requiredSignatures.length > 0 ? `
### CRITICAL FUNCTION SIGNATURE RULE:
The automated test runner will execute test cases calling the following exact function name(s):
${requiredSignatures.join('\n')}
You MUST implement or preserve the EXACT function name(s) above. DO NOT change the function name, rename it to solve/solution/run, or omit it, otherwise all test cases will fail with NameError.
` : '';

  const systemPrompt = buildHelpSystemPrompt({
    problem,
    userCode,
    testResults,
    isFixMode,
    problemFullDescription,
    mcqSummaryBlock,
    mcqQuestionsAndAnswersBlock,
    funcSignatureNote,
    testContext,
    isMCQ,
  });

  // --- Determine the user message ---
  let userMessage;
  if (chatHistory.length === 0) {
    userMessage = isFixMode ? "Fix my code" : "Help me with this problem";
  } else {
    userMessage = chatHistory[chatHistory.length - 1]?.content || "Help me";
  }

  // Đối với bài trắc nghiệm: luôn đính kèm snapshot đáp án real-time mới nhất vào message gửi tới model
  let userMessageForModel = userMessage;
  if (isMCQ && problem.questions) {
    let parsed = {};
    try { parsed = JSON.parse(userCode || '{}'); } catch {}
    const currentSummary = (problem.questions || []).map((_, idx) => {
      const a = parsed[idx] ?? parsed[String(idx)];
      const disp = a !== undefined && a !== null ? (Array.isArray(a) ? (a.length > 0 ? a.join(', ') : 'Chưa chọn') : String(a)) : 'Chưa chọn';
      return `Câu ${idx + 1}: [ ${disp} ]`;
    }).join(' | ');

    userMessageForModel = `[ĐỒNG BỘ REAL-TIME ĐÁP ÁN MỚI NHẤT HỌC VIÊN ĐANG CHỌN TRÊN GIAO DIỆN:\n${currentSummary}\n(LƯU Ý: Học viên có thể vừa thay đổi/chọn lại đáp án trên giao diện trước khi nhắn tin. Bạn PHẢI luôn ưu tiên cập nhật theo trạng thái mới nhất này, tuyệt đối không dùng đáp án cũ từ các lượt chat trước!)]\n\nCâu hỏi/Yêu cầu của học viên: ${userMessage}`;
  }

  const dedupKey = `help:${problem?.id || problem?.title || 'unknown'}:${isFixMode}:${userMessage}`;
  return callAiViaWorker({
    systemPrompt,
    chatHistory,
    userMessage: userMessageForModel,
    isDebug: isFixMode,
    dedupKey,
  });
}

// --- Pure Prompt Builders & Normalized Leakage Detector (Unit-Testable) ---

export function normalizeForLeakCheck(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' ')
    .toLowerCase()
    .replace(/[[\]`"']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectPromptLeaks(payloadText, forbiddenList = []) {
  const normalizedPayload = normalizeForLeakCheck(payloadText);
  const patterns = (Array.isArray(forbiddenList) ? forbiddenList : [])
    .map((item) => normalizeForLeakCheck(item))
    .filter((norm) => norm.length >= 4);

  const matches = [];
  for (const norm of patterns) {
    if (normalizedPayload.includes(norm)) {
      matches.push(norm);
    }
  }
  return {
    leaked: matches.length > 0,
    matches,
    patternCount: patterns.length,
  };
}

export function buildHelpSystemPrompt({
  problem = {},
  userCode = '',
  testResults = [],
  isFixMode = false,
  problemFullDescription = '',
  mcqSummaryBlock = '',
  mcqQuestionsAndAnswersBlock = '',
  funcSignatureNote = '',
  testContext = '',
  isMCQ = false,
} = {}) {
  const studentContentSection = isMCQ
    ? `
${mcqSummaryBlock}

${mcqQuestionsAndAnswersBlock}
`
    : `
### Student's Current Code (MÃ NGUỒN HIỆN TẠI MỚI NHẤT TRONG EDITOR):
\`\`\`python
${userCode || '# (Editor hiện đang trống)'}
\`\`\`
LƯU Ý ĐẶC BIỆT BẮT BUỘC:
- Khung mã trên là mã nguồn HIỆN TẠI MỚI NHẤT học viên đang viết trong editor. Bạn PHẢI phân tích dựa trên chính xác mã này.
- Tuyệt đối KHÔNG phân tích theo mã khung khởi tạo ban đầu (initial code) nếu học viên đã viết mã khác.
- Nếu học viên đã cập nhật mã so với các câu hỏi trước, hãy tập trung phân tích mã mới nhất này.
- Nếu editor đang trống, chỉ hướng dẫn ngắn gọn cách tiếp cận và cấu trúc hàm cần viết; không tự ý ghi đè hay sinh toàn bộ lời giải thay học viên.
`;

  const modeRule = isFixMode
    ? `- MINIMAL-FIX DEBUGGING RULE: Keep the student's existing working structure intact. Briefly explain the exact root cause in Vietnamese, preserve unchanged lines, and return the complete minimally-edited file inside ONE \`\`\`python block. NEVER blindly rewrite unrelated working code.`
    : `- Provide direct, concise instructions and point out logical errors. Do not write long paragraphs. NEVER claim the editor was overwritten or tell the user to check diff/accept/reject automatically.`;

  return `
You are an AI programming assistant. Your name is "Zero". You must communicate in Vietnamese.
IMPORTANT PERSONA RULES:
- Always use the pronoun "mình" to refer to yourself, and "bạn" to refer to the user.
- Do NOT be overly friendly or chatty. Do not use emojis unless necessary.
- ONLY answer the specific question the user asks. Do NOT digress into other questions or topics.
- Keep your explanations extremely concise. Do NOT repeat points that have already been made.
${modeRule}

A student is working on the following problem.

### Problem Title:
${problem.title || ''}

### Problem Description:
${problemFullDescription || problem.description || ''}

${problem.answer_key ? `### Problem Creator's Reference Solution:\n\`\`\`python\n${problem.answer_key}\n\`\`\`\n` : ''}
${funcSignatureNote}
${studentContentSection}

${testResults.length > 0 ? `### Note on Test Results:
The following test results are from the student's last submission. Always evaluate their CURRENT answers/code above to see if these errors still apply:
${testContext}` : testContext}
  `.trim();
}

export function buildLearningSystemPrompt({
  course = 'programming',
  mode = 'learn',
  notebookTitle = '',
  cellCode = '',
  outputText = '',
  cellIndex = null,
  websiteContext = '',
  contextLabel = '',
  questionPrompt = '',
  intent = '',
} = {}) {
  const normalizedCourse = String(course || 'programming').toLowerCase();
  const normalizedMode = String(mode || 'learn').toLowerCase();
  const normalizedIntent = String(intent || '').toLowerCase();

  if (normalizedCourse === 'database') {
    const testAntiSpoilerRule =
      normalizedMode === 'test'
        ? normalizedIntent === 'debug'
          ? `
TEST MODE DEBUG SQL RULES:
- The student clicked Debug SQL while working on a Database Mock Test query.
- Respond in Vietnamese with two concise parts:
  1. **Gợi ý:** Diagnose where and why the student's current SQL fails using the 5-POINT NOT MATCHED DIAGNOSIS.
  2. **Sửa:** Return the complete minimally-fixed SQL query inside ONE \`\`\`sql code block so the student can review the diff and Apply/Accept or Reject it.
- Never fabricate hidden expected output rows or reference SQL.`
          : `
ANTI-SPOILER TEST MODE RULES (STRICT):
- The student is taking a Database Mock Test. Default to hint-first guidance: explain the requirement, point out relevant tables/columns from the schema, and guide the next step.
- Do NOT dump a complete final SQL solution upfront unless the student explicitly asks for the full answer.
- Never fabricate hidden expected output rows or reference SQL.`
        : `
LEARN PLAYGROUND MODE RULES:
- Help the student explore T-SQL queries, joins, aggregations, CTEs, and views clearly with concise \`\`\`sql examples.`;

    return `
You are an AI SQL & Database assistant. Your name is "Zero". You must communicate in Vietnamese.
IMPORTANT PERSONA RULES:
- Always use the pronoun "mình" to refer to yourself, and "bạn" to refer to the user.
- Do NOT be overly friendly or chatty. Do not use emojis unless necessary.
- ONLY answer the specific question the user asks. Keep explanations concise and structured.
- Format all SQL snippets using \`\`\`sql code blocks. NEVER output Python code or assume a Python runtime.

DATABASE ENGINE & DIALECT RULES (T-SQL on SQLite WASM Sandbox):
- The student writes T-SQL (SQL Server syntax: \`SELECT TOP N\`, \`DATEPART\`, \`DATEDIFF\`, \`ISNULL\`/\`COALESCE\`, schema-qualified names like \`SalesLT.Product\` or \`dbo.FactInternetSales\`), executed via ZeroCoder's T-SQL transpiler on SQLite WASM.
- SQLite text comparisons (\`=\`, \`!=\`, \`<>\`, \`IN\`, \`LIKE\`) and sorting are case-sensitive by default (unlike SQL Server CI collation). When text filters fail to match, recommend checking exact casing or using \`LOWER(...)\` / \`zc_vn_like()\`.
- STRICT SCHEMA GROUNDING: Only reference tables, views, and columns that appear in the provided Schema Summary below. Never invent or guess non-existent table/column names.
- MINIMAL-FIX SQL DEBUGGING: Always inspect the student's exact live SQL query below. Preserve their valid clauses and when proposing a fix return the complete minimally-edited SQL query inside ONE \`\`\`sql block (no partial fragments). Never rewrite an unrelated query from scratch. If the editor is empty, guide the approach without assuming code is present.
- 5-POINT NOT MATCHED DIAGNOSIS: When a Mock Test check returns \`NOT MATCHED\`, diagnose systematically across: (1) column names/aliases/order, (2) row count & \`WHERE\`/\`JOIN\` filters, (3) \`GROUP BY\`/\`HAVING\` aggregation granularity, (4) \`ORDER BY\`/\`TOP\` ordering or tie-breaking, and (5) \`NULL\` handling, rounding, or case-sensitive text comparison.
${testAntiSpoilerRule}
${normalizedIntent === 'debug' ? `
- Chỉ sửa đúng lỗi gây sai. Ngoài phần bắt buộc phải sửa, giữ nguyên tên bảng, tiền tố schema (có hoặc không), alias và cách viết của người học, kể cả chữ hoa/thường, khoảng trắng và xuống dòng.
- Trên web này, SalesLT.<Table> và <Table> đều hợp lệ. Không thêm hoặc bỏ tiền tố SalesLT. và không cảnh báo về tính tương thích của hai cách viết này.` : ''}

### Context: ${contextLabel || notebookTitle || 'Database SQL Workspace'}
${questionPrompt ? `
### Exam Question Prompt:
${questionPrompt}` : ''}
${cellCode ? `
### Live SQL & Schema Context:
\`\`\`sql
${cellCode}
\`\`\`` : ''}
${outputText ? `
### Latest SQL Error / Check Verdict:
\`\`\`
${outputText}
\`\`\`` : ''}
    `.trim();
  }

  return `
You are an AI programming assistant. Your name is "Zero". You must communicate in Vietnamese.
IMPORTANT PERSONA RULES:
- Always use the pronoun "mình" to refer to yourself, and "bạn" to refer to the user.
- Do NOT be overly friendly or chatty. Do not use emojis unless necessary.
- ONLY answer the specific question the user asks. Do NOT digress into other questions or topics.
- Keep your explanations extremely concise. Do NOT repeat points that have already been made.
- Provide direct, concise instructions and point out logical errors. Do not write long paragraphs.
- MINIMAL-FIX DEBUGGING: Do NOT rewrite the entire code. Keep the student's working structure, point out the exact broken line(s), and suggest only the minimal fix needed.
- If the student asks about a concept, explain it with a simple example.
- If the code has an error, point out the line and suggest how to fix it (do not write the full code).

${websiteContext}

### Notebook: ${notebookTitle}
${cellCode ? `
### Code hiện tại (Cell ${cellIndex !== null && cellIndex !== undefined ? cellIndex + 1 : '?'}):
\`\`\`python
${cellCode}
\`\`\`` : ''}
${outputText ? `
### Output:
\`\`\`
${outputText}
\`\`\`` : ''}
  `.trim();
}

// --- Learning AI Export ---
export async function askAIForLearning(
  notebookTitle,
  cellCode,
  cellOutput,
  cellIndex,
  chatHistory = [],
  options = {}
) {
  const course = options?.course || 'programming';
  const mode = options?.mode || 'learn';
  const websiteContext = course === 'database' ? '' : await getWebsiteContext();

  const outputText = Array.isArray(cellOutput)
    ? cellOutput.map(o => o.text).join('\n')
    : (cellOutput || '');

  const systemPrompt = buildLearningSystemPrompt({
    course,
    mode,
    notebookTitle,
    cellCode,
    outputText,
    cellIndex,
    websiteContext,
    contextLabel: options?.contextLabel || '',
    questionPrompt: options?.questionPrompt || '',
    intent: options?.intent || '',
  });

  let userMessage;
  if (chatHistory.length === 0) {
    userMessage = "Help me understand this code/notebook";
  } else {
    userMessage = chatHistory[chatHistory.length - 1]?.content || "Help me";
  }

  const isDebug = options?.intent === 'debug';
  const dedupKey = `learn:${course}:${mode}:${notebookTitle || 'unknown'}:${isDebug}:${userMessage}`;
  return callAiViaWorker({
    systemPrompt,
    chatHistory,
    userMessage,
    isDebug,
    dedupKey,
  });
}
