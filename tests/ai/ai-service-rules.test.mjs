import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  AI_FALLBACK_MODELS,
  DEFAULT_GEMINI_MODELS,
  DEFAULT_OPENROUTER_MODELS,
  buildGeminiRequestBody,
  buildHelpSystemPrompt,
  buildLearningSystemPrompt,
  buildOpenAIRequestBody,
  calculateCapacityFormula,
  callAiViaWorker,
  callAiWithFallback,
  detectPromptLeaks,
  estimateRequestTokens,
  isLocalRouterAllowed,
  normalizeForLeakCheck,
  parseRetryAfterMs,
  trimChatHistory,
} from '../../src/config/aiService.js';
import { buildSqlAiContext } from '../../src/utils/sql/sqlUiHelpers.js';
import { getShortDatabaseSetLabel } from '../../src/utils/sql/databaseTestLabels.js';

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

  const capSplit = calculateCapacityFormula({ rpm: 30, tpm: 8000, tIn: 1600, tOut: 400, callsPerUserPerMin: 0.4 });
  assert.equal(capSplit.avgTokensPerReq, 2000);
  assert.equal(capSplit.tpmBoundedRpm, 4);
  assert.equal(capSplit.effectiveRpm, 4);
  assert.equal(capSplit.estimatedActiveUsers, 10);
});

test('src/config/aiService.js contains zero client-side AI key refs or direct third-party AI URLs', () => {
  const aiServiceSource = readFileSync(join(process.cwd(), 'src', 'config', 'aiService.js'), 'utf8');
  assert.equal(/VITE_(GROQ|GEMINI|OPENROUTER|MISTRAL|CEREBRAS|9ROUTER)_API_KEY/.test(aiServiceSource), false);
  assert.equal(/api\.groq\.com|generativelanguage\.googleapis\.com|openrouter\.ai|api\.mistral\.ai/.test(aiServiceSource), false);
  assert.ok(DEFAULT_GEMINI_MODELS.includes('gemini-3-flash-preview'));
  assert.ok(DEFAULT_OPENROUTER_MODELS.includes('google/gemma-4-31b-it:free'));
});

test('callAiViaWorker sends POST /v1/ai/chat with Bearer token, retries 401 once, and surfaces 429 retryAfterMs', async () => {
  const seen = [];
  let tokenCall = 0;
  const res = await callAiViaWorker({
    workerUrl: 'http://127.0.0.1:18787',
    systemPrompt: 'System SQL',
    chatHistory: [{ role: 'user', content: 'Hi' }],
    userMessage: 'Help',
    getIdToken: async (forceRefresh) => {
      tokenCall += 1;
      return forceRefresh ? 'fresh-jwt' : 'stale-jwt';
    },
    fetcher: async (url, init) => {
      seen.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
      if (init.headers.Authorization === 'Bearer stale-jwt') {
        return new Response(JSON.stringify({ error: 'expired' }), { status: 401 });
      }
      return new Response(
        JSON.stringify({ content: 'Worker proxy OK', provider: 'groq', model: 'qwen/qwen3.8-27b' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(tokenCall, 2);
  assert.equal(seen[0].url, 'http://127.0.0.1:18787/v1/ai/chat');
  assert.equal(seen[1].headers.Authorization, 'Bearer fresh-jwt');
  assert.equal(seen[1].body.stream, false);
  assert.equal(res.text, 'Worker proxy OK');
  assert.equal(res.providerName, 'groq');
  assert.equal(res.modelName, 'qwen/qwen3.8-27b');

  await assert.rejects(
    callAiViaWorker({
      workerUrl: 'http://127.0.0.1:18787',
      systemPrompt: 'sys',
      userMessage: 'rate limit',
      getIdToken: async () => 'jwt',
      fetcher: async () =>
        new Response(JSON.stringify({ code: 'USER_RATE_LIMITED', retryAfterMs: 3000 }), {
          status: 429,
          headers: { 'Retry-After': '3', 'Content-Type': 'application/json' },
        }),
    }),
    (err) => err.status === 429 && err.retryAfterMs === 3000
  );
});

test('isLocalRouterAllowed enforces both dev and loopback hostname branches', () => {
  assert.equal(isLocalRouterAllowed({ isDev: true, hostname: 'localhost' }), true);
  assert.equal(isLocalRouterAllowed({ isDev: true, hostname: '127.0.0.1' }), true);
  assert.equal(isLocalRouterAllowed({ isDev: false, hostname: 'localhost' }), false);
  assert.equal(isLocalRouterAllowed({ isDev: true, hostname: 'zerocoder.pages.dev' }), false);
});

test('cross-provider payload builders pass normalized leak check with positive control', () => {
  const examData = JSON.parse(readFileSync(MOCK_TEST_PATH, 'utf8'));
  const refFixture = JSON.parse(readFileSync(REF_SQL_FIXTURE_PATH, 'utf8'));
  const q1 = examData.questions[0];
  const refSqlList = Object.values(refFixture.referenceSqlByQuestionId || refFixture.questions || refFixture)
    .map((v) => (typeof v === 'string' ? v : v?.referenceSql || v?.sql || ''))
    .filter((s) => s.length >= 10);

  const safeSys = buildLearningSystemPrompt({
    course: 'database',
    mode: 'test',
    notebookTitle: `MockTest1 · Q${q1.number}`,
    cellCode: 'SELECT ProductID FROM SalesLT.Product;',
    outputText: 'NOT MATCHED',
    questionPrompt: q1.promptEn,
  });

  const openAiJson = JSON.stringify(buildOpenAIRequestBody('qwen/qwen3.8-27b', safeSys, [], 'Help me'));
  const geminiJson = JSON.stringify(buildGeminiRequestBody(safeSys, [], 'Help me'));

  assert.equal(detectPromptLeaks(openAiJson, refSqlList).leaked, false, 'OpenAI payload must have 0 referenceSql leaks');
  assert.equal(detectPromptLeaks(geminiJson, refSqlList).leaked, false, 'Gemini payload must have 0 referenceSql leaks');
  assert.equal(detectPromptLeaks(`${geminiJson}\n${refSqlList[0]}`, refSqlList).leaked, true, 'Positive control catches Gemini payload leak');
});

test('H1: LearningAIChat and AIAssistant scope storage writes to request keys and avoid cross-question save effects', () => {
  const learningSrc = readFileSync(join(process.cwd(), 'src', 'components', 'LearningAIChat.jsx'), 'utf8');
  const assistantSrc = readFileSync(join(process.cwd(), 'src', 'components', 'AIAssistant.jsx'), 'utf8');

  assert.ok(learningSrc.includes('`${storageKeyPrefix}_${uid}_${notebookTitle}`'), 'LearningAIChat preserves primary storage key');
  assert.ok(learningSrc.includes('`ai_learning_chat_${uid}_${notebookTitle}`'), 'LearningAIChat preserves session storage key');
  assert.ok(learningSrc.includes('activeSessionKeyRef.current === reqSessionKey'), 'LearningAIChat guards async UI updates by active session key');
  assert.equal(learningSrc.includes('}, [messages, notebookTitle, uid, storageKeyPrefix]);'), false, 'LearningAIChat must not run cross-question save effect');

  assert.ok(assistantSrc.includes('`zerocoder_ai_chat_${uid}_${problemId}`'), 'AIAssistant preserves primary storage key');
  assert.ok(assistantSrc.includes('`ai_chat_${uid}_${problemId}`'), 'AIAssistant preserves session storage key');
  assert.ok(assistantSrc.includes('activeSessionKeyRef.current === reqSessionKey'), 'AIAssistant guards async UI updates by active session key');
  assert.equal(assistantSrc.includes('}, [messages, problemId, uid]);'), false, 'AIAssistant must not run cross-problem save effect');
});

test('PL6 K2: database test-mode Debug intent returns complete minimally-fixed SQL while free chat stays hint-first', () => {
  const baseArgs = {
    course: 'database',
    mode: 'test',
    notebookTitle: 'MockTest1 · Q1',
    cellCode: 'SELECT TOP 5 Name FROM SalesLT.Product;',
    outputText: 'NOT MATCHED: Row count mismatch',
    contextLabel: 'SQL Mock Test 1 · Q1',
    questionPrompt: 'List Red products with ListPrice > 1000',
  };

  const debugPromptSys = buildLearningSystemPrompt({ ...baseArgs, intent: 'debug' });
  assert.equal(
    debugPromptSys.includes('Do NOT dump a complete final SQL solution'),
    false,
    'PL6 K2: test-mode Debug intent must allow returning the complete fixed SQL'
  );
  assert.ok(
    debugPromptSys.includes('Gợi ý') && /complete minimally-fixed SQL/i.test(debugPromptSys),
    'PL6 K2: Debug prompt must ask for Gợi ý diagnosis + complete minimally-fixed SQL'
  );
  assert.ok(
    debugPromptSys.includes('Never fabricate hidden expected output rows or reference SQL'),
    'PL6 K2: Debug prompt must keep anti-fabrication rule'
  );

  const freeChatSys = buildLearningSystemPrompt(baseArgs);
  assert.ok(
    freeChatSys.includes('Do NOT dump a complete final SQL solution'),
    'PL6 K2: Free chat in test mode must remain hint-first'
  );

  const learnSys = buildLearningSystemPrompt({ ...baseArgs, mode: 'learn' });
  assert.ok(learnSys.includes('LEARN PLAYGROUND MODE RULES'), 'Learn mode prompt unchanged');

  const wsSrc = readFileSync(
    join(process.cwd(), 'src', 'components', 'database', 'SqlMockTestWorkspace.jsx'),
    'utf8'
  );
  assert.equal(
    wsSrc.includes('chỉ gợi ý sửa tối thiểu'),
    false,
    'PL6 K2: SqlMockTestWorkspace debugPrompt must not restrict AI to hints only'
  );
});

test('BL-06: SqlMockTestWorkspace scopes AI chat history key and context label by active set while preserving Mock Test 1 legacy key', () => {
  const wsSrc = readFileSync(
    join(process.cwd(), 'src', 'components', 'database', 'SqlMockTestWorkspace.jsx'),
    'utf8'
  );

  assert.ok(wsSrc.includes('const aiNotebookTitle ='), 'BL-06: workspace must compute scoped aiNotebookTitle');
  assert.ok(wsSrc.includes('const aiContextLabel ='), 'BL-06: workspace must compute scoped aiContextLabel');
  assert.ok(wsSrc.includes('notebookTitle={aiNotebookTitle}'), 'BL-06: LearningAIChat must use aiNotebookTitle');
  assert.ok(wsSrc.includes('contextLabel={aiContextLabel}'), 'BL-06: LearningAIChat must use aiContextLabel');
  assert.equal(
    wsSrc.includes('notebookTitle={`MockTest1 · Q${question.number}`}'),
    false,
    'BL-06: LearningAIChat must not hardcode MockTest1 key across all sets'
  );
  assert.equal(
    wsSrc.includes('contextLabel={`SQL Mock Test 1 · Q${question.number}`}'),
    false,
    'BL-06: LearningAIChat must not hardcode SQL Mock Test 1 label across all sets'
  );

  const computeKeyAndLabel = (examId, examTitle, questionId, questionNumber) => ({
    aiNotebookTitle:
      !examId || examId === 'database-mock-test-1'
        ? `MockTest1 · Q${questionNumber}`
        : `${examId} · ${questionId}`,
    aiContextLabel: `${getShortDatabaseSetLabel(examId, examTitle) || 'SQL Test'} · Q${questionNumber}`,
  });

  const mock1Q1 = computeKeyAndLabel('database-mock-test-1', 'Mock Test 1', 'db-mock1-q01', 1);
  const gen4Q1 = computeKeyAndLabel('database-gen-quiz-9-12-4', 'Gen 4', 'db-gen912-4-q01-r2', 1);
  const gen2Q1 = computeKeyAndLabel('database-gen-quiz-9-12-2', 'Gen 2', 'db-gen912-2-q01-r2', 1);
  const gen3Q1 = computeKeyAndLabel('database-gen-quiz-9-12-3', 'Gen 3', 'db-gen912-3-q01-r2', 1);

  assert.equal(mock1Q1.aiNotebookTitle, 'MockTest1 · Q1', 'Mock Test 1 Q1 keeps legacy storage key');
  assert.equal(gen4Q1.aiNotebookTitle, 'database-gen-quiz-9-12-4 · db-gen912-4-q01-r2');
  assert.equal(gen4Q1.aiContextLabel, 'Gen 4 · Q1');
  assert.notEqual(gen4Q1.aiNotebookTitle, mock1Q1.aiNotebookTitle);
  assert.notEqual(gen2Q1.aiNotebookTitle, gen3Q1.aiNotebookTitle);
  assert.equal(gen2Q1.aiContextLabel, 'Gen 2 · Q1');
  assert.equal(gen3Q1.aiContextLabel, 'Gen 3 · Q1');
});

test('BL-07: lastError excludes PASS verdict reason and Debug SQL guard blocks re-debugging unchanged passing SQL', () => {
  const passContext = buildSqlAiContext({
    activeDbId: 'adventureworks',
    activeDbEntry: null,
    activeSql: 'SELECT 1;',
    lastError: '',
  });
  assert.equal(passContext.errorText.includes('Result set matches expected output'), false);

  const failReason = 'Row count mismatch: expected 5 rows, got 1 row.';
  const failContext = buildSqlAiContext({
    activeDbId: 'adventureworks',
    activeDbEntry: null,
    activeSql: 'SELECT 1;',
    lastError: failReason,
  });
  assert.ok(failContext.errorText.includes(failReason), 'Check FAIL must preserve failure reason in lastError/errorText');

  const wsSrc = readFileSync(
    join(process.cwd(), 'src', 'components', 'database', 'SqlMockTestWorkspace.jsx'),
    'utf8'
  );
  const chatSrc = readFileSync(
    join(process.cwd(), 'src', 'components', 'LearningAIChat.jsx'),
    'utf8'
  );

  assert.ok(
    wsSrc.includes('(checkVerdict && !checkVerdict.pass ? checkVerdict.reason : \'\')'),
    'BL-07: SqlMockTestWorkspace must only forward checkVerdict.reason to lastError when checkVerdict failed'
  );
  assert.ok(
    wsSrc.includes('const getDebugGuardMessage = () =>'),
    'BL-07: SqlMockTestWorkspace must define getDebugGuardMessage'
  );
  assert.ok(
    wsSrc.includes('Your query already passes Check. No debugging needed.'),
    'BL-07: getDebugGuardMessage must return exact skip message for already-passing SQL'
  );
  assert.ok(
    wsSrc.includes('getDebugGuardMessage={getDebugGuardMessage}'),
    'BL-07: SqlMockTestWorkspace must pass getDebugGuardMessage prop to LearningAIChat'
  );
  assert.ok(
    chatSrc.includes('getDebugGuardMessage = null') && chatSrc.includes('passedGuardText'),
    'BL-07: LearningAIChat must support getDebugGuardMessage guard before sending AI debug request'
  );
});

test('AI greets only in response to an opening greeting and keeps follow-ups direct', async () => {
  const intro = 'Chào bạn, mình là Zero!';
  const answer = 'Đặt COUNT(*) trong SELECT.';
  const ask = async (content, previous = [], reply = intro + ' ' + answer) => {
    let prompt;
    const result = await callAiViaWorker({
      workerUrl: 'http://127.0.0.1:18787',
      systemPrompt: 'SQL tutor',
      chatHistory: [...previous, { role: 'user', content }],
      userMessage: content,
      getIdToken: async () => 'mock',
      fetcher: async (_, init) => {
        prompt = JSON.parse(init.body).messages[0].content;
        return Response.json({ content: reply });
      },
    });
    assert.match(prompt, /1-3 short sentences/);
    return { prompt, text: result.text };
  };

  const opening = await ask('Xin chào!', [], intro);
  assert.equal(opening.text, intro);
  assert.match(opening.prompt, /may greet/i);
  const followUp = await ask('Chào bạn', [{ role: 'assistant', content: intro }]);
  assert.match(followUp.prompt, /do not greet/i);
  assert.equal(followUp.text, answer);
  assert.equal((await ask('Debug SQL', [], 'Chào bạn! Tôi là Zero.\n' + answer)).text, answer);
  const code = '```python\nprint("Chào bạn, mình là Zero!")\n```';
  assert.equal((await ask('Fix my code', [], code)).text, code);
});

test('Worker requests use 300/800/1500 tokens for the current turn, preferring the higher applicable tier', async () => {
  for (const [userMessage, isDebug, expected] of [
    ['chào', false, 300],
    ['Hàm tổng hợp trong SQL là gì?', false, 300],
    ['Nó thường nằm ở đâu trong câu truy vấn?', false, 300],
    ['Sao lại thế?', false, 300],
    ['Liệt kê các hàm tổng hợp', false, 800],
    ['So sánh WHERE và HAVING', false, 800],
    ['So sánh WHERE và HAVING kèm ví dụ', false, 800],
    ['Sự khác nhau giữa hai hàm là gì?', false, 800],
    ['Cho mình ví dụ code về nó', false, 800],
    ['Give an example of this', false, 800],
    ['Tối ưu truy vấn này', false, 800],
    ['Fix', false, 1500],
    ['So sánh chi tiết WHERE và HAVING', false, 1500],
    ['Sửa giúp mình đoạn code này', false, 1500],
    ['Hãy kiểm tra truy vấn này', true, 1500],
    ['Debug SQL', false, 1500],
    ['Giải thích CHI TIẾT hơn', false, 1500],
    ['Explain in detail', false, 1500],
  ]) {
    let body;
    await callAiViaWorker({
      workerUrl: 'http://127.0.0.1:18787',
      systemPrompt: 'Tutor',
      userMessage,
      isDebug,
      chatHistory: [{ role: 'user', content: 'Giải thích chi tiết' }, { role: 'user', content: userMessage }],
      getIdToken: async () => 'mock',
      fetcher: async (_, init) => {
        body = JSON.parse(init.body);
        return Response.json({ content: 'OK' });
      },
    });
    assert.equal(body.max_tokens, expected, userMessage);
    const prompt = body.messages[0].content;
    assert.match(prompt, /Never end with a question/);
    assert.equal(prompt.includes('at most 5 lines'), expected !== 1500);
    if (userMessage.startsWith('So sánh')) {
      assert.equal(prompt.includes('Chỉ so sánh bằng lời'), userMessage === 'So sánh WHERE và HAVING');
    }
  }
});

test('SQL Debug preserves valid identifiers, schema qualification, aliases and formatting', () => {
  for (const mode of ['test', 'learn']) {
    for (const cellCode of [
      'SELECT COUNT(*) AS TotalProducts FORM SalesLT.Product;',
      'select p.ProductID p.Name from Product as p;',
      'SELECT p.Nmae AS ProductName FROM SalesLT.Product AS p;',
    ]) {
      const args = { course: 'database', mode, cellCode };
      const prompt = buildLearningSystemPrompt({ ...args, intent: 'debug' });
      assert.ok(prompt.includes(cellCode));
      assert.match(prompt, /Chỉ sửa đúng lỗi gây sai/);
      assert.match(prompt, /SalesLT\.<Table> và <Table> đều hợp lệ/);
      assert.match(prompt, /giữ nguyên tên bảng, tiền tố schema .*alias.*cách viết/i);
      assert.match(prompt, /không thêm hoặc bỏ .*SalesLT\./i);
      assert.doesNotMatch(buildLearningSystemPrompt(args), /Chỉ sửa đúng lỗi gây sai/);
    }
  }
});
