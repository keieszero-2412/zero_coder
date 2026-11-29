import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  AI_FALLBACK_MODELS,
  buildHelpSystemPrompt,
  buildLearningSystemPrompt,
  calculateCapacityFormula,
  callAiWithFallback,
  detectPromptLeaks,
  estimateRequestTokens,
  normalizeForLeakCheck,
  parseRetryAfterMs,
  trimChatHistory,
} from '../../src/config/aiService.js';
import { buildSqlAiContext } from '../../src/utils/sql/sqlUiHelpers.js';

const MOCK_TEST_PATH = join(process.cwd(), 'src', 'data', 'database', 'mockTest1.json');
const REF_SQL_FIXTURE_PATH = join(process.cwd(), 'tests', 'sql', 'fixtures', 'mock-test-1-reference-sql.json');

test('AI_FALLBACK_MODELS contains strictly repo-verified Groq model IDs', () => {
  assert.deepEqual(AI_FALLBACK_MODELS, ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b']);
});

test('buildHelpSystemPrompt enforces minimal-fix debugging and embeds live Python code', () => {
  const liveCode = 'def two_sum(nums, target):\n    return [0, 0]  # LIVE_MARKER_4B';
  const prompt = buildHelpSystemPrompt({
    problem: { title: 'Two Sum', description: 'Find two indices.' },
    userCode: liveCode,
    testResults: [{ passed: false, input: '[2,7]', expected: '[0,1]', actual: '[0,0]' }],
    isFixMode: true,
    problemFullDescription: 'Find two indices.',
    testContext: 'Test 1 failed.',
    isMCQ: false,
  });

  assert.ok(prompt.includes('LIVE_MARKER_4B'), 'Must embed live user code');
  assert.ok(prompt.includes('MINIMAL-FIX DEBUGGING RULE'), 'Fix mode must enforce minimal-fix rule');
  assert.ok(prompt.includes('complete minimally-edited file'), 'Fix mode must request full minimally-edited file');
  assert.ok(
    !prompt.includes('DO NOT explain anything. ONLY return the code block.'),
    'Must remove old destructive overwrite instruction'
  );
  assert.ok(prompt.includes('Nếu editor đang trống'), 'Must include safe empty-editor guidance');
});

test('buildLearningSystemPrompt preserves Python rules for programming course', () => {
  const prompt = buildLearningSystemPrompt({
    course: 'programming',
    mode: 'learn',
    notebookTitle: 'Lecture 1 - Python Basics',
    cellCode: 'x = 1 + 1',
    outputText: '2',
    cellIndex: 0,
  });

  assert.ok(prompt.includes('AI programming assistant'), 'Programming course keeps programming persona');
  assert.ok(prompt.includes('```python'), 'Programming course keeps python code fence');
  assert.ok(prompt.includes('MINIMAL-FIX DEBUGGING'), 'Programming learning mode includes minimal-fix rule');
});

test('buildLearningSystemPrompt uses T-SQL/SQLite WASM rules and zero Python assumptions for database learn mode', () => {
  const sqlCtx = buildSqlAiContext({
    activeDbId: 'adventureworks',
    activeDbEntry: {
      id: 'adventureworks',
      tables: [
        { qualifiedName: 'SalesLT.Product', columns: [{ name: 'ProductID', tsqlType: 'int' }, { name: 'Name', tsqlType: 'nvarchar' }] },
      ],
      views: [],
    },
    activeSql: 'SELECT TOP 5 ProductID, Name FROM SalesLT.Product;',
    lastError: 'no such column: FakeCol',
  });

  const prompt = buildLearningSystemPrompt({
    course: 'database',
    mode: 'learn',
    notebookTitle: 'SQL · adventureworks',
    cellCode: sqlCtx.contextText,
    outputText: sqlCtx.errorText,
    contextLabel: 'SQL Context: adventureworks',
  });

  assert.ok(prompt.includes('AI SQL & Database assistant'), 'Database course uses SQL assistant persona');
  assert.ok(prompt.includes('```sql'), 'Database prompt uses sql code fence');
  assert.ok(!prompt.includes('```python'), 'Database prompt must NOT hardcode python code fences');
  assert.ok(prompt.includes('SQLite WASM'), 'Must mention SQLite WASM sandbox');
  assert.ok(prompt.includes('case-sensitive'), 'Must mention SQLite case-sensitive collation');
  assert.ok(prompt.includes('STRICT SCHEMA GROUNDING'), 'Must enforce strict schema grounding');
  assert.ok(prompt.includes('MINIMAL-FIX SQL DEBUGGING'), 'Must enforce minimal-fix SQL debugging');
  assert.ok(prompt.includes('5-POINT NOT MATCHED DIAGNOSIS'), 'Must include 5-point NOT MATCHED diagnosis');
  assert.ok(prompt.includes('SalesLT.Product'), 'Must include schema summary');
  assert.ok(prompt.includes('no such column: FakeCol'), 'Must include latest error');
});

test('buildLearningSystemPrompt enforces anti-spoiler test mode and passes normalized zero-leak check with positive control', () => {
  const examData = JSON.parse(readFileSync(MOCK_TEST_PATH, 'utf8'));
  const refFixture = JSON.parse(readFileSync(REF_SQL_FIXTURE_PATH, 'utf8'));
  const q1 = examData.questions[0];

  const refSqlList = Object.values(refFixture.referenceSqlByQuestionId || refFixture.questions || refFixture)
    .map((v) => (typeof v === 'string' ? v : v?.referenceSql || v?.sql || ''))
    .filter((s) => s.length >= 10);

  assert.ok(refSqlList.length > 0, 'Test fixture must contain reference SQL entries for leak check');

  const safeQuestionPrompt = [
    q1.title,
    q1.promptVn ? `[VN] ${q1.promptVn}` : '',
    q1.promptEn ? `[EN] ${q1.promptEn}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const sqlCtx = buildSqlAiContext({
    activeDbId: q1.databaseId,
    activeDbEntry: {
      id: 'adventureworks',
      tables: [{ qualifiedName: 'SalesLT.Product', columns: [{ name: 'ProductID', tsqlType: 'int' }] }],
      views: [],
    },
    activeSql: 'SELECT ProductID FROM SalesLT.Product;',
    lastError: 'NOT MATCHED: Row count mismatch (expected 10, got 295)',
  });

  const cleanPrompt = buildLearningSystemPrompt({
    course: 'database',
    mode: 'test',
    notebookTitle: `MockTest1 · Q${q1.number}`,
    cellCode: sqlCtx.contextText,
    outputText: sqlCtx.errorText,
    contextLabel: `SQL Mock Test 1 · Q${q1.number}`,
    questionPrompt: safeQuestionPrompt,
  });

  assert.ok(cleanPrompt.includes('ANTI-SPOILER TEST MODE RULES'), 'Test mode must include anti-spoiler rule');
  assert.ok(!cleanPrompt.includes('```python'), 'Database test mode must never include python fence');

  const cleanCheck = detectPromptLeaks(cleanPrompt, refSqlList);
  assert.ok(cleanCheck.patternCount > 0, 'Leak detector must test non-zero normalized patterns');
  assert.equal(cleanCheck.leaked, false, `Expected zero leaks, found: ${cleanCheck.matches.join(', ')}`);

  const sampleRef = refSqlList[0];
  const obfuscatedLeak = `${cleanPrompt}\n/* hidden comment */\n${sampleRef.toUpperCase().replace(/\s+/g, '\n  -- inline\n  ')}`;
  const positiveControl = detectPromptLeaks(obfuscatedLeak, refSqlList);
  assert.equal(positiveControl.leaked, true, 'Positive control MUST detect obfuscated referenceSql leak');
  assert.ok(positiveControl.matches.length >= 1, 'Positive control must report at least 1 match');

  assert.equal(
    normalizeForLeakCheck('SELECT  [ProductID] -- col\nFROM /* tbl */ "SalesLT"."Product"'),
    'select productid from saleslt.product'
  );
});

test('callAiWithFallback handles 429 waterfall failover, Retry-After cooldown, and exhaustion cleanly', async () => {
  const providersList = [
    { name: 'Groq (Qwen 27B)', type: 'openai-compatible', model: 'qwen/qwen3.8-27b' },
    { name: 'Groq (GPT-OSS 120B)', type: 'openai-compatible', model: 'openai/gpt-oss-120b' },
  ];
  const cooldownMap = new Map();
  const inFlightMap = new Map();
  let fakeNow = 10000;
  const calledModels = [];

  // Turn 1: Model 1 returns 429 (Retry-After: 1s) -> immediately falls back to Model 2
  const res1 = await callAiWithFallback({
    providersList,
    systemPrompt: 'sys',
    chatHistory: [],
    userMessage: 'hello',
    cooldownMap,
    inFlightMap,
    now: () => fakeNow,
    callProviderFn: async (provider) => {
      calledModels.push(provider.model);
      if (provider.model === 'qwen/qwen3.8-27b') {
        const err = new Error('rate limit');
        err.status = 429;
        err.retryAfterMs = parseRetryAfterMs('1');
        throw err;
      }
      return 'Fallback answer from Model 2';
    },
  });

  assert.equal(res1.modelName, 'openai/gpt-oss-120b');
  assert.equal(res1.text, 'Fallback answer from Model 2');
  assert.deepEqual(calledModels, ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b']);

  // Turn 2 at t+500ms: Model 1 is still cooling down -> skipped without network hit
  calledModels.length = 0;
  fakeNow += 500;
  const res2 = await callAiWithFallback({
    providersList,
    systemPrompt: 'sys',
    chatHistory: [],
    userMessage: 'follow up',
    cooldownMap,
    inFlightMap,
    now: () => fakeNow,
    callProviderFn: async (provider) => {
      calledModels.push(provider.model);
      return 'Direct Model 2';
    },
  });
  assert.deepEqual(calledModels, ['openai/gpt-oss-120b']);
  assert.equal(res2.text, 'Direct Model 2');

  // Turn 3 at t+2000ms: Model 1 cooldown expired -> eligible again; if ALL 429 -> clear Vietnamese wait error
  fakeNow += 2000;
  await assert.rejects(
    callAiWithFallback({
      providersList,
      systemPrompt: 'sys',
      chatHistory: [],
      userMessage: 'overload test',
      cooldownMap,
      inFlightMap,
      now: () => fakeNow,
      callProviderFn: async () => {
        const err = new Error('429');
        err.status = 429;
        err.retryAfterMs = 2000;
        throw err;
      },
    }),
    /2 model chạm giới hạn 429.*2 giây/
  );
});

test('callAiWithFallback deduplicates overlapping in-flight calls while allowing immediate sequential calls', async () => {
  const providersList = [{ name: 'Groq', type: 'openai-compatible', model: 'qwen/qwen3.8-27b' }];
  const cooldownMap = new Map();
  const inFlightMap = new Map();
  let invocationCount = 0;

  let releaseFirst;
  const firstGate = new Promise((r) => { releaseFirst = r; });

  const p1 = callAiWithFallback({
    providersList,
    userMessage: 'same',
    dedupKey: 'k1',
    cooldownMap,
    inFlightMap,
    callProviderFn: async () => {
      invocationCount += 1;
      await firstGate;
      return `resp-${invocationCount}`;
    },
  });
  const p2 = callAiWithFallback({
    providersList,
    userMessage: 'same',
    dedupKey: 'k1',
    cooldownMap,
    inFlightMap,
    callProviderFn: async () => {
      invocationCount += 1;
      return `resp-${invocationCount}`;
    },
  });

  releaseFirst();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(invocationCount, 1, 'Overlapping duplicate requests must share 1 call');
  assert.equal(r1.text, r2.text);

  // Sequential call immediately after settles must NOT be deduplicated/blocked
  const r3 = await callAiWithFallback({
    providersList,
    userMessage: 'same',
    dedupKey: 'k1',
    cooldownMap,
    inFlightMap,
    callProviderFn: async () => {
      invocationCount += 1;
      return `resp-${invocationCount}`;
    },
  });
  assert.equal(invocationCount, 2, 'Sequential turn after settlement must run immediately');
  assert.equal(r3.text, 'resp-2');
});

test('trimChatHistory, estimateRequestTokens, and calculateCapacityFormula behave deterministically', () => {
  const longHistory = Array.from({ length: 12 }, (_, idx) => ({
    role: idx % 2 === 0 ? 'user' : 'assistant',
    content: `msg-${idx}-` + 'x'.repeat(1200),
  }));
  const trimmed = trimChatHistory(longHistory, { maxTurns: 8, maxChars: 3000 });
  assert.ok(trimmed.length <= 8 && trimmed.length >= 2);
  const totalChars = trimmed.reduce((s, m) => s + m.content.length, 0);
  assert.ok(totalChars <= 3000);
  assert.equal(trimmed[trimmed.length - 1].content, longHistory[11].content);

  const tok = estimateRequestTokens({
    systemPrompt: 'a'.repeat(400),
    chatHistory: [{ role: 'user', content: 'b'.repeat(200) }],
    userMessage: 'c'.repeat(100),
    expectedReplyTokens: 350,
  });
  assert.equal(tok.systemTokens, 100);
  assert.equal(tok.historyTokens, 50);
  assert.equal(tok.userTokens, 25);
  assert.equal(tok.inputTokens, 175);
  assert.equal(tok.totalTokens, 525);

  const cap = calculateCapacityFormula({ rpm: 30, tpm: 30000, avgTokensPerReq: 2500, callsPerUserPerMin: 0.4 });
  assert.equal(cap.tpmBoundedRpm, 12);
  assert.equal(cap.effectiveRpm, 12);
  assert.equal(cap.estimatedActiveUsers, 30);
});
