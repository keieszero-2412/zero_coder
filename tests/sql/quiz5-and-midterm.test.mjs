import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { registerSqliteFunctions } from '../../src/utils/sql/sqliteFunctions.js';
import { splitSqlStatements, transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';
import { compareSqlResultSets } from '../../src/utils/sql/sqlResultComparator.js';
import { gradeMidtermQuestion, isGradedMidtermQuestion, reorderList } from '../../src/utils/sql/midtermQuizGrader.js';
import { parseSanitizedSvgTree, sanitizeSvgMarkup, stripRawMarkupFromText } from '../../src/utils/sql/svgSanitizer.js';
import { DATABASE_SET_SHORT_LABELS, getShortDatabaseSetLabel } from '../../src/utils/sql/databaseTestLabels.js';
import { emptyMockTestState } from '../../src/utils/sql/sqlMockTestStore.js';
import { MIDTERM_QUIZ_KEYS } from '../../src/data/database/midtermQuizKeys.js';

const quiz5Raw = readFileSync(new URL('../../src/data/database/quiz5.json', import.meta.url), 'utf8');
const quiz5Data = JSON.parse(quiz5Raw);
const quiz5Ref = JSON.parse(
  readFileSync(new URL('./fixtures/quiz-5-reference-sql.json', import.meta.url), 'utf8')
);
const finalExRaw = readFileSync(new URL('../../src/data/database/finalExercises.json', import.meta.url), 'utf8');
const finalExData = JSON.parse(finalExRaw);
const midtermRaw = readFileSync(new URL('../../src/data/database/midtermQuizzes.json', import.meta.url), 'utf8');
const midtermData = JSON.parse(midtermRaw);

function runSqlOnDb(sqlite3, db, rawSql) {
  const tr = transpileTsql(rawSql);
  if (tr.error) {
    throw new Error(`Transpiler rejected: ${tr.error}`);
  }
  const columns = [];
  const rows = [];
  for (const batch of tr.batches) {
    if (!batch.translatedSql) continue;
    for (const stmtSql of splitSqlStatements(batch.translatedSql)) {
      columns.length = 0;
      rows.length = 0;
      db.exec({
        sql: stmtSql,
        rowMode: 'array',
        columnNames: columns,
        callback: (row) => rows.push([...row]),
      });
    }
  }
  return { columns, rows };
}

test('Inventory & anti-leak: Quiz 5 (10), Final Exercises (7 graded + 42 practice), and Midterm Quizzes (47 graded + 2 shown-not-graded)', () => {
  assert.equal(quiz5Data.questions.length, 10);
  assert.equal(quiz5Raw.includes('"referenceSql"'), false, 'quiz5.json must not expose referenceSql');
  for (const q of quiz5Data.questions) {
    if (['db-quiz5-q01', 'db-quiz5-q02', 'db-quiz5-q10'].includes(q.id)) {
      assert.ok(q.examples.length >= 1, `${q.id} must have Example Output`);
    }
    assert.ok(q.expectedResultSet?.columns?.length > 0, `${q.id} must have expectedResultSet`);
  }

  const exCounts = finalExData.sets.map((s) => s.questions.length);
  assert.deepEqual(exCounts, [7, 30, 12], 'Final exercises must match 7 + 30 + 12 = 49');
  for (const [setIndex, set] of finalExData.sets.entries()) {
    for (const q of set.questions) {
      assert.equal(q.status, 'active', `${q.id} must stay visible`);
      if (setIndex === 0) {
        assert.equal(q.mode, undefined);
        assert.equal(q.keyStatus, 'verified-key');
        assert.ok(q.expectedResultSets?.length);
      } else {
        assert.equal(q.mode, 'practice');
        assert.equal(q.keyStatus, 'unverified-key');
      }
    }
  }

  // Phụ lục 5 Phần B (B.5): Quiz 3 Q19–Q20 become "shown, not graded" (status active + graded: false).
  // The graded denominator (20 for Quiz 3, 47 overall) must stay exactly as before Phần B.
  const mtCounts = midtermData.quizzes.map((qz) => ({
    id: qz.id,
    total: qz.questions.length,
    active: qz.questions.filter((q) => q.status === 'active').length,
    inactive: qz.questions.filter((q) => q.status !== 'active').length,
    graded: qz.questions.filter((q) => isGradedMidtermQuestion(q)).length,
    ungraded: qz.questions.filter((q) => q.status === 'active' && q.graded === false).length,
  }));
  assert.deepEqual(mtCounts, [
    { id: 'database-quiz-1', total: 10, active: 10, inactive: 0, graded: 10, ungraded: 0 },
    { id: 'database-quiz-2', total: 10, active: 10, inactive: 0, graded: 10, ungraded: 0 },
    { id: 'database-quiz-3', total: 22, active: 22, inactive: 0, graded: 20, ungraded: 2 },
    { id: 'database-quiz-7', total: 7, active: 7, inactive: 0, graded: 7, ungraded: 0 },
  ]);
  assert.equal(mtCounts.reduce((sum, c) => sum + c.graded, 0), 47, 'Graded Mid-term denominator must stay 47');
  assert.equal(midtermRaw.includes('"sampleAnswer"'), false, 'midtermQuizzes.json must not expose sampleAnswer');

  assert.equal(midtermRaw.includes('"correctIds"'), false, 'midtermQuizzes.json must not expose correctIds');
  assert.equal(midtermRaw.includes('"expectedOrder"'), false, 'midtermQuizzes.json must not expose expectedOrder');
  assert.equal(midtermRaw.includes('"expectedMap"'), false, 'midtermQuizzes.json must not expose expectedMap');
  assert.equal(midtermRaw.includes('"explanation"'), false, 'midtermQuizzes.json must not expose explanation');
  assert.equal(midtermRaw.includes('#1e8449'), false, 'Sanitized SVGs must not expose green answer border');
  assert.equal(midtermRaw.includes('Đáp án đúng'), false, 'Sanitized SVGs must not expose answer label');
});

test('Quiz 5: all 10 reference SQLs pass, hidden edge cases hold, and >= 2 mutants per question fail', async () => {
  const sqlite3 = await sqlite3InitModule();
  const dbBytes = new Uint8Array(readFileSync(new URL('../../.local/sql-dbs/adventureworks.sqlite', import.meta.url)));
  const p = sqlite3.wasm.allocFromTypedArray(dbBytes);
  const db = new sqlite3.oo1.DB();
  sqlite3.capi.sqlite3_deserialize(
    db.pointer,
    'main',
    p,
    dbBytes.byteLength,
    dbBytes.byteLength,
    sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_READONLY
  );
  registerSqliteFunctions(db);

  try {
    // 1. All 10 reference SQLs pass 100%
    for (const q of quiz5Data.questions) {
      const refSql = quiz5Ref.referenceSqlByQuestionId[q.id];
      assert.ok(refSql, `Missing reference SQL for ${q.id}`);
      const rs = runSqlOnDb(sqlite3, db, refSql);
      const cmp = compareSqlResultSets(rs, q.expectedResultSet, { orderSensitive: q.orderSensitive });
      assert.equal(cmp.pass, true, `${q.id} reference SQL failed: ${cmp.reason}`);
    }

    // 2. Hidden edge cases (0-rows query, NULL vs non-NULL, DISTINCT duplicate removal, ORDER BY tie/direction)
    const emptyRs = runSqlOnDb(sqlite3, db, 'SELECT Name, Color, ListPrice FROM SalesLT.Product WHERE 1 = 0;');
    assert.equal(compareSqlResultSets(emptyRs, quiz5Data.questions[0].expectedResultSet).pass, false, '0-row result must fail');

    const nonDistinctColors = runSqlOnDb(sqlite3, db, 'SELECT TOP 5 Color FROM SalesLT.Product ORDER BY Color ASC;');
    assert.equal(
      compareSqlResultSets(nonDistinctColors, quiz5Data.questions[6].expectedResultSet, { orderSensitive: true }).pass,
      false,
      'Missing DISTINCT (duplicate rows / NULLs) must fail Q7'
    );

    // 3. >= 2 Mutant solutions per question (for all 10 questions) must ALL fail
    const mutantsByQ = {
      'db-quiz5-q01': [
        'SELECT TOP 5 Name, Color, ListPrice FROM SalesLT.Product ORDER BY ProductID DESC;',
        'SELECT TOP 3 Name, Color, ListPrice FROM SalesLT.Product ORDER BY ProductID ASC;',
      ],
      'db-quiz5-q02': [
        'SELECT TOP 1 Name FROM SalesLT.Product ORDER BY ListPrice DESC;',
        'SELECT TOP 2 Name FROM SalesLT.Product ORDER BY ListPrice ASC;',
      ],
      'db-quiz5-q03': [
        'SELECT TOP 5 Name, ListPrice FROM SalesLT.Product ORDER BY ListPrice ASC;',
        'SELECT TOP 5 ListPrice, Name FROM SalesLT.Product ORDER BY ListPrice DESC;',
      ],
      'db-quiz5-q04': [
        'SELECT TOP 5 AddressLine1, City FROM SalesLT.Address ORDER BY City DESC;',
        'SELECT TOP 4 AddressLine1, City FROM SalesLT.Address ORDER BY City ASC;',
      ],
      'db-quiz5-q05': [
        'SELECT TOP 5 FirstName, LastName FROM SalesLT.Customer ORDER BY LastName DESC;',
        'SELECT TOP 5 LastName, FirstName FROM SalesLT.Customer ORDER BY LastName ASC;',
      ],
      'db-quiz5-q06': [
        'SELECT TOP 5 Name, StandardCost FROM SalesLT.Product ORDER BY StandardCost DESC;',
        'SELECT TOP 5 Name, ListPrice AS StandardCost FROM SalesLT.Product ORDER BY StandardCost ASC;',
      ],
      'db-quiz5-q07': [
        'SELECT TOP 5 Color FROM SalesLT.Product ORDER BY Color ASC;',
        'SELECT DISTINCT TOP 5 Color FROM SalesLT.Product ORDER BY Color DESC;',
      ],
      'db-quiz5-q08': [
        'SELECT TOP 5 Name, Color FROM SalesLT.Product ORDER BY Name ASC;',
        'SELECT TOP 5 Name, Color FROM SalesLT.Product WHERE Color = \'Red\' ORDER BY Name ASC;',
      ],
      'db-quiz5-q09': [
        'SELECT TOP 5 ProductID, Name FROM SalesLT.Product ORDER BY ProductID ASC;',
        'SELECT TOP 5 * FROM SalesLT.Product ORDER BY ProductID DESC;',
      ],
      'db-quiz5-q10': [
        'SELECT TOP 5 FirstName, LastName FROM SalesLT.Customer ORDER BY CustomerID DESC;',
        'SELECT TOP 4 FirstName, LastName FROM SalesLT.Customer ORDER BY CustomerID ASC;',
      ],
    };

    for (const q of quiz5Data.questions) {
      const mutants = mutantsByQ[q.id];
      assert.ok(mutants && mutants.length >= 2, `${q.id} must have >= 2 mutants`);
      for (const [mIdx, mSql] of mutants.entries()) {
        const rs = runSqlOnDb(sqlite3, db, mSql);
        const cmp = compareSqlResultSets(rs, q.expectedResultSet, { orderSensitive: q.orderSensitive });
        assert.equal(cmp.pass, false, `${q.id} mutant #${mIdx + 1} unexpectedly passed`);
      }
    }
  } finally {
    db.close();
  }
});

test('Mid-term grader handles single, multi, ordering, matching, text, inactive, and all failure edge cases', () => {
  const q1 = midtermData.quizzes[0].questions;
  const q3 = midtermData.quizzes[2].questions;
  const q7 = midtermData.quizzes[3].questions;

  // Single-choice (Quiz 1 Q1)
  const singleQ = q1[0];
  assert.equal(gradeMidtermQuestion(singleQ, '', MIDTERM_QUIZ_KEYS[singleQ.id]).pass, false, 'Empty single-choice fails');
  const singleCorrect = MIDTERM_QUIZ_KEYS[singleQ.id].correctIds[0];
  const singleWrong = singleQ.options.find((o) => o.id !== singleCorrect).id;
  assert.equal(gradeMidtermQuestion(singleQ, singleWrong, MIDTERM_QUIZ_KEYS[singleQ.id]).pass, false);
  assert.equal(gradeMidtermQuestion(singleQ, singleCorrect, MIDTERM_QUIZ_KEYS[singleQ.id]).pass, true);
  // Repeat submit
  assert.equal(gradeMidtermQuestion(singleQ, singleCorrect, MIDTERM_QUIZ_KEYS[singleQ.id]).pass, true);

  // Text input (Quiz 1 Q2: Attribute)
  const textQ = q1[1];
  assert.equal(gradeMidtermQuestion(textQ, '', MIDTERM_QUIZ_KEYS[textQ.id]).pass, false);
  assert.equal(gradeMidtermQuestion(textQ, 'tuple', MIDTERM_QUIZ_KEYS[textQ.id]).pass, false);
  assert.equal(gradeMidtermQuestion(textQ, '  Attribute ', MIDTERM_QUIZ_KEYS[textQ.id]).pass, true);

  // Multi-choice (Quiz 3 Q12): missing 1, extra 1, empty, exact
  const multiQ = q3.find((q) => q.number === 12);
  const multiKey = MIDTERM_QUIZ_KEYS[multiQ.id];
  assert.equal(gradeMidtermQuestion(multiQ, [], multiKey).pass, false);
  assert.equal(gradeMidtermQuestion(multiQ, [multiKey.correctIds[0]], multiKey).pass, false, 'Missing option fails');
  const wrongOpt = multiQ.options.find((o) => !multiKey.correctIds.includes(o.id)).id;
  assert.equal(gradeMidtermQuestion(multiQ, [...multiKey.correctIds, wrongOpt], multiKey).pass, false, 'Extra option fails');
  assert.equal(gradeMidtermQuestion(multiQ, [...multiKey.correctIds], multiKey).pass, true);

  // Ordering (Quiz 7 Q5): initial shuffled !== answer, reversed fails, exact passes
  const orderQ = q7.find((q) => q.number === 5);
  const orderKey = MIDTERM_QUIZ_KEYS[orderQ.id];
  const initialOrder = orderQ.items.map((it) => it.id);
  assert.notDeepEqual(initialOrder, orderKey.expectedOrder, 'Initial ordering must be shuffled away from answer');
  assert.equal(gradeMidtermQuestion(orderQ, initialOrder, orderKey).pass, false);
  assert.equal(gradeMidtermQuestion(orderQ, [...orderKey.expectedOrder].reverse(), orderKey).pass, false);
  assert.equal(gradeMidtermQuestion(orderQ, orderKey.expectedOrder, orderKey).pass, true);
  assert.deepEqual(reorderList(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);

  // Matching (Quiz 3 Q13 & Q17): empty, partial, duplicate value, swapped, exact
  for (const num of [13, 17]) {
    const matchQ = q3.find((q) => q.number === num);
    const matchKey = MIDTERM_QUIZ_KEYS[matchQ.id];
    const slots = Object.keys(matchKey.expectedMap);
    assert.equal(gradeMidtermQuestion(matchQ, {}, matchKey).pass, false, `Q${num} empty fails`);
    assert.equal(
      gradeMidtermQuestion(matchQ, { [slots[0]]: matchKey.expectedMap[slots[0]] }, matchKey).pass,
      false,
      `Q${num} partial fails`
    );
    assert.equal(
      gradeMidtermQuestion(
        matchQ,
        { [slots[0]]: matchKey.expectedMap[slots[0]], [slots[1]]: matchKey.expectedMap[slots[0]], [slots[2]]: matchKey.expectedMap[slots[2]] },
        matchKey
      ).pass,
      false,
      `Q${num} duplicate fails`
    );
    assert.equal(
      gradeMidtermQuestion(
        matchQ,
        { [slots[0]]: matchKey.expectedMap[slots[1]], [slots[1]]: matchKey.expectedMap[slots[0]], [slots[2]]: matchKey.expectedMap[slots[2]] },
        matchKey
      ).pass,
      false,
      `Q${num} swapped fails`
    );
    assert.equal(gradeMidtermQuestion(matchQ, matchKey.expectedMap, matchKey).pass, true, `Q${num} exact passes`);
  }

  // Inactive branch stays covered (no Mid-term question is inactive after Phụ lục 5 Phần B)
  const resInactive = gradeMidtermQuestion({ ...q3[0], status: 'inactive' }, 'anything', null);
  assert.equal(resInactive.pass, false);
  assert.equal(resInactive.inactive, true);
  assert.equal(gradeMidtermQuestion(null, 'anything', null).inactive, true);

  // Shown-not-graded (Quiz 3 Q19, Q20): never pass/fail, never inactive, sample answer surfaced from the lazy key
  for (const num of [19, 20]) {
    const ungradedQ = q3.find((q) => q.number === num);
    const ungradedKey = MIDTERM_QUIZ_KEYS[ungradedQ.id];
    for (const submission of ['', 'anything', ungradedKey.sampleAnswer]) {
      const res = gradeMidtermQuestion(ungradedQ, submission, ungradedKey);
      assert.equal(res.ungraded, true, `Q${num} must be reported as ungraded`);
      assert.equal(res.pass, false, `Q${num} must never count as correct`);
      assert.equal(Boolean(res.inactive), false, `Q${num} must not be inactive`);
      assert.equal(res.sampleAnswer, ungradedKey.sampleAnswer, `Q${num} must surface the sample answer`);
    }
    assert.equal(gradeMidtermQuestion(ungradedQ, 'anything', null).ungraded, true, `Q${num} missing key stays ungraded`);
  }
});

test('P0a: SVG snapshot matches baseline, zero raw HTML/SVG in displayed text, and SVG sanitizer blocks XSS payloads', () => {
  const svgCountByQuiz = midtermData.quizzes.map((qz) => ({
    id: qz.id,
    svgCount: qz.questions.filter(
      (q) =>
        Boolean(q.svgHtml) ||
        (q.options || []).some((o) => Boolean(o.svgHtml)) ||
        (q.slots || []).some((s) => Boolean(s.svgHtml))
    ).length,
  }));
  assert.deepEqual(svgCountByQuiz, [
    { id: 'database-quiz-1', svgCount: 0 },
    { id: 'database-quiz-2', svgCount: 0 },
    { id: 'database-quiz-3', svgCount: 6 },
    { id: 'database-quiz-7', svgCount: 0 },
  ]);

  const rawTextPattern = /<svg|<\/svg>|<div|<img|xmlns=|<rect|<text|```/i;
  for (const qz of midtermData.quizzes) {
    for (const q of qz.questions) {
      const textFields = [
        q.prompt || '',
        ...(q.options || []).map((o) => o.text || ''),
        ...(q.slots || []).map((s) => s.label || ''),
        ...(q.items || []).map((it) => it.text || ''),
      ];
      for (const tf of textFields) {
        assert.equal(rawTextPattern.test(tf), false, `Raw markup leaked in ${q.id}: ${tf.slice(0, 80)}`);
        assert.equal(rawTextPattern.test(stripRawMarkupFromText(tf)), false);
      }
    }
  }

  // Sanitizer whitelist test: strips script, foreignObject, onload, javascript: while preserving safe SVG
  const malicious =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40" onload="alert(1)"><script>alert(2)</script><foreignObject><div>evil</div></foreignObject><rect x="0" y="0" width="10" height="10" onclick="evil()" /><text x="5" y="15">OK</text></svg>';
  const sanitized = sanitizeSvgMarkup(malicious);
  assert.equal(sanitized.includes('<script'), false, 'Sanitizer must strip <script>');
  assert.equal(sanitized.includes('foreignObject'), false, 'Sanitizer must strip <foreignObject>');
  assert.equal(sanitized.includes('onload'), false, 'Sanitizer must strip onload');
  assert.equal(sanitized.includes('onclick'), false, 'Sanitizer must strip onclick');
  assert.ok(sanitized.includes('<rect') && sanitized.includes('<text'), 'Sanitizer must keep safe SVG elements');
  assert.ok(parseSanitizedSvgTree(malicious), 'Sanitizer must produce valid AST tree');

  const workspaceSrc = readFileSync(new URL('../../src/components/database/MidtermQuizWorkspace.jsx', import.meta.url), 'utf8');
  assert.equal(workspaceSrc.includes('dangerouslySetInnerHTML'), false, 'MidtermQuizWorkspace must not use dangerouslySetInnerHTML');
  assert.equal(workspaceSrc.includes('<select'), false, 'MidtermQuizWorkspace must not use native <select> in Matching');
});

test('P0b: short display labels, unchanged IDs/storage compatibility, and Programming Quiz UI parity', () => {
  const expectedMap = {
    'database-mock-test-1': 'Mock test 1',
    'database-test-1': 'Test 1',
    'database-quiz-5': 'Quiz 5',
    'database-quiz-9': 'Quiz 9',
    'database-quiz-10': 'Quiz 10',
    'database-quiz-11': 'Quiz 11',
    'database-quiz-12': 'Quiz 12',
    'database-gen-quiz-9-12': 'Gen 1',
    'database-gen-quiz-9-12-2': 'Gen 2',
    'database-gen-quiz-9-12-3': 'Gen 3',
    'database-gen-quiz-9-12-4': 'Gen 4',
    'database-gen-quiz-9-12-5': 'Gen 5',
    'database-exercise-1': 'Exercise 1',
    'database-exercise-2': 'Exercise 2',
    'database-exercise-3': 'Exercise 3',
    'database-quiz-1': 'Quiz 1',
    'database-quiz-2': 'Quiz 2',
    'database-quiz-3': 'Quiz 3',
    'database-quiz-7': 'Quiz 7',
  };
  assert.deepEqual(DATABASE_SET_SHORT_LABELS, expectedMap);
  for (const [id, shortLabel] of Object.entries(expectedMap)) {
    const computed = getShortDatabaseSetLabel(id, `${shortLabel} — Long Verbose Suffix`);
    assert.equal(computed, shortLabel);
    assert.equal(computed.includes('—'), false);
  }
  assert.equal(getShortDatabaseSetLabel('custom-quiz', 'Quiz 9 — Custom Suffix'), 'Quiz 9');

  // Verify dataset IDs remain 100% unchanged
  const mock1Data = JSON.parse(readFileSync(new URL('../../src/data/database/mockTest1.json', import.meta.url), 'utf8'));
  assert.equal(mock1Data.id, 'database-mock-test-1');
  assert.equal(quiz5Data.id, 'database-quiz-5');
  assert.deepEqual(finalExData.sets.map((s) => s.id), ['database-exercise-1', 'database-exercise-2', 'database-exercise-3']);
  assert.deepEqual(midtermData.quizzes.map((q) => q.id), ['database-quiz-1', 'database-quiz-2', 'database-quiz-3', 'database-quiz-7']);

  // Verify existing Solved/Flagged IDs stay backwards-compatible in storage state
  const state = emptyMockTestState('uid-legacy');
  state.solvedByQuestion['db-mock1-q01'] = true;
  state.solvedByQuestion['db-quiz5-q01'] = true;
  state.flaggedByQuestion['db-quiz1-q01'] = true;
  assert.equal(state.solvedByQuestion['db-mock1-q01'], true);
  assert.equal(state.flaggedByQuestion['db-quiz1-q01'], true);

  // Verify Programming Quiz UI parity markers in MidtermQuizWorkspace
  const workspaceSrc = readFileSync(new URL('../../src/components/database/MidtermQuizWorkspace.jsx', import.meta.url), 'utf8');
  assert.ok(workspaceSrc.includes('Tiến độ làm bài'));
  assert.ok(workspaceSrc.includes('quiz-jump-bar'));
  assert.ok(workspaceSrc.includes('quiz-option-card'));
  assert.ok(workspaceSrc.includes('Cheatsheet'));
  assert.ok(workspaceSrc.includes('Ask AI'));
});

test('P1: Practice exercises are excluded from Solved progress and Check grading, keeping Mock Test 1 + Quiz 5 intact', () => {
  const testsViewSrc = readFileSync(new URL('../../src/components/database/DatabaseTestsView.jsx', import.meta.url), 'utf8');
  const sqlWsSrc = readFileSync(new URL('../../src/components/database/SqlMockTestWorkspace.jsx', import.meta.url), 'utf8');
  assert.ok(testsViewSrc.includes("q.mode !== 'practice'"), 'DatabaseTestsView must exclude practice mode from activeQuestionsOnly');
  assert.ok(testsViewSrc.includes("targetQ?.mode === 'practice'"), 'DatabaseTestsView must not mark practice questions as Solved');
  assert.ok(sqlWsSrc.includes("question?.mode === 'practice'"), 'SqlMockTestWorkspace must detect practice mode');
  assert.ok(sqlWsSrc.includes('!isPractice && question.keyStatus'), 'SqlMockTestWorkspace must disable Check in practice mode');
});

test('P0c: continuous Quiz scroll, zero Nộp & Chấm, English action buttons, and Solved preservation across Check', () => {
  const workspaceSrc = readFileSync(new URL('../../src/components/database/MidtermQuizWorkspace.jsx', import.meta.url), 'utf8');
  const testsViewSrc = readFileSync(new URL('../../src/components/database/DatabaseTestsView.jsx', import.meta.url), 'utf8');

  // Continuous render + zero legacy Vietnamese action buttons
  assert.ok(workspaceSrc.includes('quizQuestions.map('), 'MidtermQuizWorkspace must render all quizQuestions continuously');
  assert.equal(workspaceSrc.includes('Nộp & Chấm'), false, 'Must remove Nộp & Chấm');
  assert.equal(workspaceSrc.includes('Làm lại'), false, 'Must remove Làm lại');
  assert.equal(workspaceSrc.includes('Xóa chọn'), false, 'Must remove Xóa chọn');
  assert.equal(workspaceSrc.includes('All Questions'), false, 'Back button must be icon-only without All Questions text');
  assert.equal(workspaceSrc.includes('Ẩn gợi ý'), false, 'Hint toggle must be English');
  assert.ok(workspaceSrc.includes('aria-label="Back to tests"'), 'Back button must have aria-label="Back to tests"');
  assert.ok(workspaceSrc.includes('midterm-card-flag-'), 'Per-card Flag button must exist');
  assert.ok(workspaceSrc.includes("reason: 'Unanswered'"), 'Unanswered verdict reason must be English');
  assert.ok(workspaceSrc.includes('>Unanswered<') || workspaceSrc.includes('Unanswered\n'), 'Unanswered label must exist');
  assert.ok(testsViewSrc.includes('key={activeQuestion._categoryId}'), 'DatabaseTestsView must key MidtermQuizWorkspace by quiz category');

  // Verify Solved preservation rule: Q1-Q4 previously Solved, only Q5 answered & checked -> Q1-Q4 stay Solved
  const prevSolved = {
    'db-quiz1-q01': true,
    'db-quiz1-q02': true,
    'db-quiz1-q03': true,
    'db-quiz1-q04': true,
  };
  const nextSolved = { ...prevSolved };
  const markSolvedIds = ['db-quiz1-q05'];
  const unmarkSolvedIds = []; // unanswered Q1-Q4 are NOT in unmarkSolvedIds
  for (const id of markSolvedIds) nextSolved[id] = true;
  for (const id of unmarkSolvedIds) delete nextSolved[id];
  assert.deepEqual(Object.keys(nextSolved).sort(), [
    'db-quiz1-q01',
    'db-quiz1-q02',
    'db-quiz1-q03',
    'db-quiz1-q04',
    'db-quiz1-q05',
  ]);
});

test('P0d: dynamic sticky CSS vars, IntersectionObserver scroll-spy, and continuous Tests list structure', () => {
  const midtermSrc = readFileSync(new URL('../../src/components/database/MidtermQuizWorkspace.jsx', import.meta.url), 'utf8');
  const sqlWsSrc = readFileSync(new URL('../../src/components/database/SqlMockTestWorkspace.jsx', import.meta.url), 'utf8');
  const testsViewSrc = readFileSync(new URL('../../src/components/database/DatabaseTestsView.jsx', import.meta.url), 'utf8');
  const dashSrc = readFileSync(new URL('../../src/pages/Dashboard.jsx', import.meta.url), 'utf8');

  assert.ok(midtermSrc.includes('--app-header-h') && midtermSrc.includes('--quiz-topbar-h'));
  assert.ok(sqlWsSrc.includes('--app-header-h') && sqlWsSrc.includes('--quiz-topbar-h'));
  assert.ok(midtermSrc.includes('IntersectionObserver') && midtermSrc.includes('ResizeObserver'));
  assert.ok(testsViewSrc.includes('IntersectionObserver') && testsViewSrc.includes('scrollToListTarget'));
  assert.ok(dashSrc.includes('isActiveDatabaseTest'));
});

test('P0e: notice banner and Hỗ trợ text are completely removed from DatabaseTestsView', () => {
  const testsViewSrc = readFileSync(new URL('../../src/components/database/DatabaseTestsView.jsx', import.meta.url), 'utf8');
  assert.equal(testsViewSrc.includes('Hỗ trợ'), false, 'DatabaseTestsView must have 0 occurrences of Hỗ trợ');
  assert.equal(testsViewSrc.includes('zc-db-test-notice'), false, 'DatabaseTestsView must not render .zc-db-test-notice');
  assert.equal(testsViewSrc.includes('zc-db-test-disclaimer'), false, 'DatabaseTestsView must not render .zc-db-test-disclaimer');
});

test('P0g-1: Search Modal portal (B3), Terminal Ask AI icon (B7), pinned progress bar (B6), and Mid-term 1 card/Quiz (B4)', () => {
  const headerSrc = readFileSync(new URL('../../src/components/GlobalHeader.jsx', import.meta.url), 'utf8');
  const midtermSrc = readFileSync(new URL('../../src/components/database/MidtermQuizWorkspace.jsx', import.meta.url), 'utf8');
  const sqlWsSrc = readFileSync(new URL('../../src/components/database/SqlMockTestWorkspace.jsx', import.meta.url), 'utf8');
  const playgroundSrc = readFileSync(new URL('../../src/components/database/SqlPlaygroundView.jsx', import.meta.url), 'utf8');
  const testsViewSrc = readFileSync(new URL('../../src/components/database/DatabaseTestsView.jsx', import.meta.url), 'utf8');

  assert.match(headerSrc, /createPortal\(\s*<div[\s\S]*className="zc-cmd-overlay"/, 'Search Modal must be portaled to document.body');
  assert.ok(headerSrc.includes('data-testid="global-search-backdrop"'), 'Search Modal backdrop must expose testid');

  assert.ok(midtermSrc.includes('TerminalNodeAiIcon'), 'MidtermQuizWorkspace must use TerminalNodeAiIcon');
  assert.equal(midtermSrc.includes('Sparkles'), false, 'MidtermQuizWorkspace must not import or render Sparkles');
  assert.ok(sqlWsSrc.includes('TerminalNodeAiIcon'), 'SqlMockTestWorkspace must use TerminalNodeAiIcon');
  assert.ok(playgroundSrc.includes('TerminalNodeAiIcon'), 'SqlPlaygroundView must use TerminalNodeAiIcon');

  assert.ok(midtermSrc.includes('zc-midterm-progress-pinned'), 'MidtermQuizWorkspace must pin progress card outside question scroll container');
  assert.ok(midtermSrc.includes('zc-midterm-questions-scroll'), 'MidtermQuizWorkspace must isolate question list scroll container');

  assert.ok(testsViewSrc.includes('db-quiz-card-'), 'DatabaseTestsView must render 1 summary card per Mid-term Quiz');
  assert.ok(testsViewSrc.includes('Solve'), 'Midterm summary cards must show Solve action');
  assert.equal(testsViewSrc.includes('localStorage.setItem'), false, 'DatabaseTestsView must not write new localStorage keys for B4');
});

test('P0g-1b: Midterm left sidebar Test Results (B5) and P0g-4 #1/#3/#4/#5 parity fixes', () => {
  const midtermSrc = readFileSync(new URL('../../src/components/database/MidtermQuizWorkspace.jsx', import.meta.url), 'utf8');
  const sqlWsSrc = readFileSync(new URL('../../src/components/database/SqlMockTestWorkspace.jsx', import.meta.url), 'utf8');
  const testsViewSrc = readFileSync(new URL('../../src/components/database/DatabaseTestsView.jsx', import.meta.url), 'utf8');
  const notesSrc = readFileSync(new URL('../../src/pages/Notes.jsx', import.meta.url), 'utf8');
  const dbCssSrc = readFileSync(new URL('../../src/styles/database-tests.css', import.meta.url), 'utf8');

  assert.ok(midtermSrc.includes('data-testid="midterm-test-results"'), 'MidtermQuizWorkspace must render left sidebar Test Results block');
  assert.ok(midtermSrc.includes('data-testid="midterm-results-reset-btn"'), 'Test Results must expose Reset All button');
  assert.ok(midtermSrc.includes('data-testid="midterm-results-score"'), 'Test Results must expose score');
  assert.ok(midtermSrc.includes('data-testid="midterm-results-status-badge"'), 'Test Results must expose status badge');
  assert.ok(midtermSrc.includes('data-testid="midterm-results-breakdown"'), 'Test Results must expose Correct/Incorrect/Unanswered breakdown');
  assert.equal(midtermSrc.includes('Điểm số:'), false, 'Right progress card must stay pure progress + jump bar without Điểm số line');
  assert.ok(dbCssSrc.includes('.zc-midterm-test-results'), 'database-tests.css must style left sidebar Test Results');

  assert.ok(notesSrc.includes("resolvedCourse !== 'database'"), 'Notes captureSource must support root Database route when course=database and tool is set');
  assert.ok(sqlWsSrc.includes('button-ai zc-db-test-ai-btn'), 'SqlMockTestWorkspace Ask AI must use dedicated .button-ai style');
  assert.match(sqlWsSrc, /className="hide-on-mobile">Ask AI<\/span>/, 'SqlMockTestWorkspace topbar labels must wrap in hide-on-mobile');
  assert.match(testsViewSrc, /className="problem-list-action"[\s\S]*Solve/, 'DatabaseTestsView Final-term rows must include Solve action parity');
});

test('P0g-1e: All 49 Midterm questions have non-empty stems and inline Markdown renders safely without raw stars', async () => {
  const { tokenizeInlineMarkdown } = await import('../../src/utils/sql/svgSanitizer.js');
  const workspaceSrc = readFileSync(new URL('../../src/components/database/MidtermQuizWorkspace.jsx', import.meta.url), 'utf8');

  let totalQuestions = 0;
  for (const qz of midtermData.quizzes) {
    for (const q of qz.questions) {
      totalQuestions += 1;
      assert.ok(typeof q.prompt === 'string' && q.prompt.trim().length > 0, `${q.id} must have a non-empty prompt stem`);
    }
  }
  assert.equal(totalQuestions, 49, 'Midterm JSON must contain all 49 questions');
  assert.ok(workspaceSrc.includes('q.prompt'), 'MidtermQuizWorkspace must read q.prompt');
  assert.ok(workspaceSrc.includes('renderInlineMarkdown(q.prompt'), 'MidtermQuizWorkspace must format question stem');
  assert.ok(workspaceSrc.includes('renderInlineMarkdown(opt.text'), 'MidtermQuizWorkspace must format option text');

  const optTokens = tokenizeInlineMarkdown('Nó chứa phụ thuộc bắc cầu *(It contains transitive dependencies)*');
  assert.deepEqual(optTokens, [
    { type: 'text', text: 'Nó chứa phụ thuộc bắc cầu ' },
    { type: 'italic', text: '(It contains transitive dependencies)' },
  ]);

  const stemTokens = tokenizeInlineMarkdown('**Một bảng đạt 2NF nếu...** *(A table is in 2NF if:)* `SELECT * FROM t`');
  assert.deepEqual(stemTokens, [
    { type: 'bold', text: 'Một bảng đạt 2NF nếu...' },
    { type: 'text', text: ' ' },
    { type: 'italic', text: '(A table is in 2NF if:)' },
    { type: 'text', text: ' ' },
    { type: 'code', text: 'SELECT * FROM t' },
  ]);

  const spacedTokens = tokenizeInlineMarkdown('A * B <svg><script>alert(1)</script></svg>');
  assert.deepEqual(spacedTokens, [{ type: 'text', text: 'A * B' }]);
});

test('H3 (Phụ lục 5 Phần A): lazy quiz5Answers module matches quiz-5-reference-sql fixture verbatim (10/10)', async () => {
  const { QUIZ_5_ANSWERS } = await import('../../src/data/database/quiz5Answers.js');
  const expectedById = quiz5Ref.referenceSqlByQuestionId;
  const expectedKeys = Object.keys(expectedById).sort();
  assert.equal(Object.keys(QUIZ_5_ANSWERS).length, 10);
  assert.deepEqual(Object.keys(QUIZ_5_ANSWERS).sort(), expectedKeys);
  for (const [id, expectedSql] of Object.entries(expectedById)) {
    assert.strictEqual(QUIZ_5_ANSWERS[id], expectedSql, `${id} must match fixture referenceSqlByQuestionId verbatim`);
  }
});

// ---------------------------------------------------------------------------
// Phụ lục 5 Phần B — Exercise 2 prompts restored from `lec8 exercise 2.2.txt`
// (SHA-256 0c7ba030…2ea5), Bài 26–30 on AdventureWorksDW2020, Practice reference
// answers (Claude-authored, Phụ lục Đ) and Quiz 3 Q19–Q20 shown-not-graded.
// ---------------------------------------------------------------------------
const PART_B_BASE_COMMIT = 'ecab8af';
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FINAL_EX_FIXTURE_SHA256 = 'a798e8e056414888651155a22849599b3f65c856798e0488bd2c6a9d7484e940';
const EX2_TRUNCATED_IDS = [
  'db-ex2-q01', 'db-ex2-q02', 'db-ex2-q04', 'db-ex2-q05', 'db-ex2-q06', 'db-ex2-q07', 'db-ex2-q11', 'db-ex2-q12',
  'db-ex2-q13', 'db-ex2-q15', 'db-ex2-q17', 'db-ex2-q18', 'db-ex2-q19', 'db-ex2-q20', 'db-ex2-q21', 'db-ex2-q22',
  'db-ex2-q23', 'db-ex2-q24', 'db-ex2-q25', 'db-ex2-q26', 'db-ex2-q27', 'db-ex2-q28', 'db-ex2-q29', 'db-ex2-q30',
];
const DW2020_IDS = ['db-ex2-q26', 'db-ex2-q27', 'db-ex2-q28', 'db-ex2-q29', 'db-ex2-q30'];
const SQLITE_FILE_BY_DB_ID = {
  adventureworks: 'adventureworks.sqlite',
  adventureworksdw2019: 'AdventureWorksDW2019.sqlite',
  adventureworksdw2020: 'AdventureWorksDW2020.sqlite',
};

function collapseWs(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function allFinalExerciseQuestions(data) {
  return data.sets.flatMap((s) => s.questions.map((q) => ({ ...q, _setId: s.id })));
}

function readFinalExercisesFixture() {
  const bytes = readFileSync(new URL('./fixtures/final-exercises-reference-sql.json', import.meta.url));
  return { bytes, json: JSON.parse(bytes.toString('utf8')) };
}

test('Phụ lục 5 Phần B (B.2/B.3): Exercise 2 and 3 preserve the approved practice content', () => {
  const baseRaw = execFileSync('git', ['show', `${PART_B_BASE_COMMIT}:src/data/database/finalExercises.json`], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const baseData = JSON.parse(baseRaw);
  const inPracticeSets = (q) => q._setId !== 'database-exercise-1';
  const baseQuestions = allFinalExerciseQuestions(baseData).filter(inPracticeSets);
  const curQuestions = allFinalExerciseQuestions(finalExData).filter(inPracticeSets);
  assert.deepEqual(curQuestions.map((q) => q.id), baseQuestions.map((q) => q.id), 'Question ids/order must be unchanged');
  assert.deepEqual(
    finalExData.sets.map(({ questions: _questions, ...rest }) => rest),
    baseData.sets.map(({ questions: _questions, ...rest }) => rest),
    'Set-level metadata must be unchanged'
  );

  // The baseline really had the 24 truncated prompts listed in Phụ lục 5 B.0
  assert.deepEqual(
    baseQuestions.filter((q) => (q.promptVn || '').length === 500).map((q) => q.id),
    EX2_TRUNCATED_IDS
  );

  for (const [idx, cur] of curQuestions.entries()) {
    const base = baseQuestions[idx];
    for (const field of ['id', 'number', 'title', 'summary', 'mode', 'status', 'keyStatus', 'source', 'examples', 'promptEn']) {
      assert.deepEqual(cur[field], base[field], `${cur.id}.${field} must be unchanged`);
    }
    assert.deepEqual(Object.keys(cur).sort(), Object.keys(base).sort(), `${cur.id} must not gain or lose fields`);
    const expectedDb = DW2020_IDS.includes(cur.id) ? 'adventureworksdw2020' : base.databaseId;
    assert.equal(cur.databaseId, expectedDb, `${cur.id} databaseId`);

    const promptVn = cur.promptVn || '';
    const lastChar = promptVn.slice(-1);
    assert.equal(
      promptVn.length === 500 && /[\p{L}\p{N}]/u.test(lastChar),
      false,
      `${cur.id} promptVn must not be cut at exactly 500 characters mid-word`
    );

    if (cur._setId === 'database-exercise-2') {
      assert.ok(collapseWs(promptVn).includes(collapseWs(base.promptVn)), `${cur.id}: old prompt must be a substring of the restored prompt`);
      assert.ok(promptVn.startsWith('Bối cảnh / Context\nVI: '), `${cur.id} must start with the Context section (VI first)`);
      assert.ok(promptVn.includes('\n\nYêu cầu / Requirements\nVI: '), `${cur.id} must contain the Requirements section on its own paragraph`);
      assert.ok(/\nEN: /.test(promptVn), `${cur.id} must keep EN text on its own line`);
      assert.ok(promptVn.indexOf('Bối cảnh / Context') < promptVn.indexOf('Yêu cầu / Requirements'), `${cur.id} section order`);
      if (EX2_TRUNCATED_IDS.includes(cur.id)) {
        assert.ok(promptVn.length > base.promptVn.length, `${cur.id} must be longer than the truncated baseline`);
      }
    } else {
      assert.equal(cur.promptVn, base.promptVn, `${cur.id} (Exercise 3) promptVn must be unchanged`);
    }
  }

  const ex2 = finalExData.sets.find((s) => s.id === 'database-exercise-2').questions;
  const byNumber = (n) => collapseWs(ex2.find((q) => q.number === n).promptVn);
  const requiredPhrases = [
    [15, 'trên 10.000 và mua ít nhất 3 đơn hàng'],
    [22, 'SellEndDate IS NULL'],
    [22, "'BK-'"],
    [26, 'BaseRate × 2.080 giờ'],
    [27, 'AccountKey từ 60 đến'],
    [27, 'năm 2019'],
    [30, "'Champions'"],
  ];
  for (const [n, phrase] of requiredPhrases) {
    assert.ok(byNumber(n).includes(phrase), `Bài ${n} must contain "${phrase}"`);
  }
  // Extra/discussion questions are kept, and sub-items are on separate lines
  assert.ok(byNumber(2).includes('Câu hỏi thêm / Extra question'), 'Bài 2 must keep the Extra question');
  assert.ok(byNumber(13).includes('Câu hỏi thảo luận / Discussion'), 'Bài 13 must keep the Discussion section');
  const ex5 = ex2.find((q) => q.number === 5).promptVn;
  assert.ok(ex5.includes('\n(b) ') && ex5.includes('\n(c) '), 'Bài 5 sub-items (b)/(c) must start on their own lines');
  assert.ok(/\n'Champions' : /.test(ex2.find((q) => q.number === 30).promptVn), 'Bài 30 segment rules must be on their own lines');
});

test('Phụ lục 5 Phần B (B.4): the 49 legacy answers match Phụ lục Đ and Exercise 1 adds only its revised Q7', async () => {
  const { bytes, json: fixture } = readFinalExercisesFixture();
  assert.equal(createHash('sha256').update(bytes).digest('hex'), FINAL_EX_FIXTURE_SHA256, 'Fixture must be the exact Phụ lục Đ JSON block');
  const { FINAL_EXERCISES_ANSWERS } = await import('../../src/data/database/finalExercisesAnswers.js');
  const allIds = allFinalExerciseQuestions(finalExData).map((q) => q.id);
  assert.equal(allIds.length, 49);
  const legacyIds = allIds.map((id) => id === 'db-ex1-q07-v2' ? 'db-ex1-q07' : id);
  assert.deepEqual(Object.keys(fixture).sort(), legacyIds.sort());
  assert.deepEqual(Object.keys(FINAL_EXERCISES_ANSWERS).sort(), [...new Set([...allIds, 'db-ex1-q07'])].sort());
  for (const [id, sql] of Object.entries(fixture)) {
    assert.strictEqual(FINAL_EXERCISES_ANSWERS[id], sql, `${id} must match the fixture verbatim`);
  }

  for (const key of ['"referenceSql"', '"answerSql"', '"solution"', '"answer"', '"sampleAnswer"']) {
    assert.equal(finalExRaw.includes(key), false, `finalExercises.json must not contain ${key}`);
  }
  const collapsedRaw = collapseWs(finalExRaw);
  for (const [id, sql] of Object.entries(FINAL_EXERCISES_ANSWERS)) {
    assert.equal(finalExRaw.includes(JSON.stringify(sql).slice(1, -1)), false, `${id} answer leaked verbatim into finalExercises.json`);
    if (sql.split('\n').length >= 3) {
      assert.equal(collapsedRaw.includes(collapseWs(sql)), false, `${id} answer leaked (whitespace-collapsed) into finalExercises.json`);
    }
  }

  const sqlWsSrc = readFileSync(new URL('../../src/components/database/SqlMockTestWorkspace.jsx', import.meta.url), 'utf8');
  const loadersSrc = readFileSync(new URL('../../src/utils/sql/databaseAnswerLoaders.js', import.meta.url), 'utf8');
  assert.ok(loadersSrc.includes("import('../../data/database/finalExercisesAnswers.js')"), 'Practice answers must be lazy-loaded via registry');
  assert.ok(sqlWsSrc.includes('loadDatabaseTestAnswer'), 'SqlMockTestWorkspace must delegate answer loading to registry');
  assert.ok(sqlWsSrc.includes('Xem đáp án tham khảo'), 'Practice must expose the "Xem đáp án tham khảo" button');
  assert.ok(sqlWsSrc.includes('Đáp án tham khảo (không phải đáp án chính thức)'), 'Practice answer box title must disclaim official status');
  for (const rel of [
    '../../src/components/database/SqlMockTestWorkspace.jsx',
    '../../src/components/database/DatabaseTestsView.jsx',
    '../../src/utils/sql/databaseAnswerLoaders.js',
  ]) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(/import\s+[^;]*from\s+['"][^'"]*Answers/.test(src), false, `${rel} must not statically import any answer module`);
  }
});

test('Phụ lục 5 Phần B (B.7.3): 49 Practice answers run via transpileTsql + SQLite on their databaseId and fall into exactly the 4 documented groups', async () => {
  const { json: fixture } = readFinalExercisesFixture();
  const sqlite3 = await sqlite3InitModule();
  const dbs = new Map();
  const openDb = (dbId) => {
    if (dbs.has(dbId)) return dbs.get(dbId);
    const file = SQLITE_FILE_BY_DB_ID[dbId];
    assert.ok(file, `Unknown databaseId ${dbId}`);
    const bytes = new Uint8Array(readFileSync(new URL(`../../.local/sql-dbs/${file}`, import.meta.url)));
    const p = sqlite3.wasm.allocFromTypedArray(bytes);
    const db = new sqlite3.oo1.DB();
    sqlite3.capi.sqlite3_deserialize(
      db.pointer,
      'main',
      p,
      bytes.byteLength,
      bytes.byteLength,
      sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_READONLY
    );
    registerSqliteFunctions(db);
    dbs.set(dbId, db);
    return db;
  };
  const runAll = (dbId, rawSql) => {
    const tr = transpileTsql(rawSql);
    if (tr.error) return { stage: 'transpile', error: tr.error, results: [] };
    const results = [];
    try {
      for (const batch of tr.batches) {
        if (!batch.translatedSql) continue;
        for (const stmtSql of splitSqlStatements(batch.translatedSql)) {
          const columns = [];
          const rows = [];
          openDb(dbId).exec({ sql: stmtSql, rowMode: 'array', columnNames: columns, callback: (row) => rows.push([...row]) });
          if (columns.length > 0) results.push({ columns: [...columns], rows });
        }
      }
    } catch (err) {
      return { stage: 'sqlite', error: String(err?.message || err), results };
    }
    return { stage: null, error: null, results };
  };

  const NOT_RUNNABLE = {
    'db-ex2-q05': { stage: 'transpile', pattern: /TOP \.\.\. WITH TIES/ },
    'db-ex2-q09': { stage: 'sqlite', pattern: /no such column: MONTH/ },
    'db-ex3-q06': { stage: 'sqlite', pattern: /no such function: ROLLUP/ },
  };
  const KNOWN_TRANSPILER_BUGS = [];
  const MISSING_DATA = ['db-ex2-q19'];

  const questions = allFinalExerciseQuestions(finalExData).map((q) =>
    q.id === 'db-ex1-q07-v2' ? { ...q, id: 'db-ex1-q07' } : q
  );
  const reasonable = [];
  try {
    for (const q of questions) {
      const out = runAll(q.databaseId, fixture[q.id]);
      if (NOT_RUNNABLE[q.id]) {
        assert.equal(out.stage, NOT_RUNNABLE[q.id].stage, `${q.id} must currently fail at the ${NOT_RUNNABLE[q.id].stage} stage`);
        assert.match(out.error, NOT_RUNNABLE[q.id].pattern, `${q.id} failure reason`);
        continue;
      }
      assert.equal(out.error, null, `${q.id} must run without error on ${q.databaseId}: ${out.error}`);
      assert.ok(out.results.length >= 1, `${q.id} must contain at least one SELECT`);

      if (q.id === 'db-ex1-q04') {
        const dates = new Set(out.results[0].rows.map((r) => r[out.results[0].columns.indexOf('OrderDate')]));
        assert.ok([...dates].every((d) => /^\d{4}\.\d{2}\.\d{2}$/.test(String(d))), 'CONVERT(..., 102) yields yyyy.mm.dd');
        assert.deepEqual([...dates], ['2008.06.01']);
        reasonable.push(q.id);
      } else if (q.id === 'db-ex3-q12') {
        const first = out.results[0];
        const plusIdx = first.columns.indexOf('Full Name');
        const concatIdx = first.columns.indexOf('Full Name 2');
        assert.ok(first.rows.length > 0);
        assert.ok(
          first.rows.every((r) => typeof r[plusIdx] === 'string' && r[plusIdx].length > 0 && r[plusIdx] === r[concatIdx]),
          '"+" string concatenation must match CONCAT_WS Full Name 2 on every row'
        );
        reasonable.push(q.id);
      } else if (q.id === 'db-ex2-q29') {
        assert.equal(out.results.length, 3, 'Bài 29 has (a) DATEADD query, (a) alternative query and (b) DimDate check');
        const [viaDateAdd, viaMonthMath, dimDate] = out.results;
        assert.ok(viaDateAdd.rows.length > 0);
        assert.equal(viaDateAdd.rows.length, viaMonthMath.rows.length);
        assert.deepEqual(viaDateAdd.rows, viaMonthMath.rows, 'DATEADD(MONTH, 6, ...) month-end clamping matches alternative fiscal formula');
        assert.deepEqual(dimDate.rows, [['2019-06-30', 2019, 4], ['2019-07-01', 2020, 1]], 'DimDate fiscal calendar check');
        reasonable.push(q.id);
      } else if (q.id === 'db-ex2-q19') {
        assert.deepEqual(out.results.map((r) => r.rows.length), [0], 'Bài 19 returns 0 rows on the local subset');
        const minDate = runAll(q.databaseId, 'SELECT MIN(MovementDate) AS MinDate FROM dbo.FactProductInventory;');
        assert.equal(minDate.results[0].rows[0][0], '2014-01-28', 'Local FactProductInventory subset starts on 2014-01-28 (no 2013 rows)');
      } else {
        for (const [sIdx, rs] of out.results.entries()) {
          assert.ok(rs.rows.length >= 1, `${q.id} SELECT #${sIdx + 1} must return at least 1 row`);
        }
        reasonable.push(q.id);
      }
    }
  } finally {
    for (const db of dbs.values()) db.close();
  }

  const allIds = questions.map((q) => q.id);
  const expectedReasonable = allIds.filter(
    (id) => !NOT_RUNNABLE[id] && !KNOWN_TRANSPILER_BUGS.includes(id) && !MISSING_DATA.includes(id)
  );
  assert.equal(Object.keys(NOT_RUNNABLE).length, 3);
  assert.equal(KNOWN_TRANSPILER_BUGS.length, 0);
  assert.equal(MISSING_DATA.length, 1);
  assert.equal(expectedReasonable.length, 45);
  assert.deepEqual(reasonable, expectedReasonable, 'Exactly 45 answers run cleanly with verified output');
});

test('Phụ lục 5 Phần B (B.5): Quiz 3 Q19–Q20 are shown-not-graded with lazy sample answers, and graded denominators stay unchanged', () => {
  const q3 = midtermData.quizzes.find((qz) => qz.id === 'database-quiz-3').questions;
  const expectedSamples = {
    'db-quiz3-q19': 'Mỗi sinh viên đăng ký tối thiểu 0 và tối đa nhiều môn học.',
    'db-quiz3-q20': 'Mỗi môn học có tối thiểu 1 và tối đa nhiều sinh viên đăng ký.',
  };
  for (const [id, sample] of Object.entries(expectedSamples)) {
    const q = q3.find((item) => item.id === id);
    assert.equal(q.status, 'active', `${id} must be shown`);
    assert.equal(q.graded, false, `${id} must be marked graded: false`);
    assert.equal(q.type, 'text');
    assert.equal('inactiveReason' in q, false, `${id} must drop the stale inactiveReason`);
    assert.equal(isGradedMidtermQuestion(q), false);
    assert.equal(MIDTERM_QUIZ_KEYS[id].graded, false);
    assert.strictEqual(MIDTERM_QUIZ_KEYS[id].sampleAnswer, sample, `${id} sample answer must match Phụ lục 5 B.5 verbatim`);
    assert.equal(midtermRaw.includes(sample), false, `${id} sample answer must not be in midtermQuizzes.json`);
  }
  assert.equal(isGradedMidtermQuestion({ status: 'active' }), true);
  assert.equal(isGradedMidtermQuestion({ status: 'inactive' }), false);
  assert.equal(isGradedMidtermQuestion(null), false);

  const midtermSrc = readFileSync(new URL('../../src/components/database/MidtermQuizWorkspace.jsx', import.meta.url), 'utf8');
  const testsViewSrc = readFileSync(new URL('../../src/components/database/DatabaseTestsView.jsx', import.meta.url), 'utf8');
  assert.ok(midtermSrc.includes('quizQuestions.filter(isGradedMidtermQuestion)'), 'Workspace progress/score must count graded questions only');
  assert.ok(midtermSrc.includes('midterm-sample-answer-'), 'Workspace must render the sample answer after Check');
  assert.ok(testsViewSrc.includes('isGradedMidtermQuestion'), 'Tests list Solved denominators must count graded questions only');
});

test('Database Check UI & grader emit English messages while preserving Mock Test 1/Quiz 5 rules and Midterm immediate answers', () => {
  const q1 = midtermData.quizzes[0].questions;
  const q3 = midtermData.quizzes[2].questions;
  const q7 = midtermData.quizzes[3].questions;

  // Single-choice
  const singleQ = q1[0];
  const singleKey = MIDTERM_QUIZ_KEYS[singleQ.id];
  const singleCorrect = singleKey.correctIds[0];
  const singleWrong = singleQ.options.find((o) => o.id !== singleCorrect).id;
  assert.equal(gradeMidtermQuestion(singleQ, '', singleKey).reason, 'No option selected.');
  const singleWrongRes = gradeMidtermQuestion(singleQ, singleWrong, singleKey);
  assert.equal(singleWrongRes.pass, false);
  assert.equal(singleWrongRes.reason, 'Incorrect answer.');
  assert.equal(singleWrongRes.correctDisplay, singleKey.correctDisplay);
  assert.equal(singleWrongRes.explanation, singleKey.explanation);
  assert.equal(singleWrongRes.explanationSource, singleKey.explanationSource);
  const singleRightRes = gradeMidtermQuestion(singleQ, singleCorrect, singleKey);
  assert.equal(singleRightRes.pass, true);
  assert.equal(singleRightRes.reason, 'Correct!');

  // Multi-choice
  const multiQ = q3.find((q) => q.number === 12);
  const multiKey = MIDTERM_QUIZ_KEYS[multiQ.id];
  assert.equal(gradeMidtermQuestion(multiQ, [], multiKey).reason, 'No option selected.');
  assert.equal(
    gradeMidtermQuestion(multiQ, [multiKey.correctIds[0]], multiKey).reason,
    'Selected options do not match the full correct answer set (missing or extra selection).'
  );
  assert.equal(
    gradeMidtermQuestion(multiQ, [...multiKey.correctIds], multiKey).reason,
    'Correct (all correct options selected)!'
  );

  // Ordering
  const orderQ = q7.find((q) => q.number === 5);
  const orderKey = MIDTERM_QUIZ_KEYS[orderQ.id];
  assert.equal(gradeMidtermQuestion(orderQ, orderKey.expectedOrder.slice(0, -1), orderKey).reason, 'Incomplete ordering.');
  assert.equal(
    gradeMidtermQuestion(orderQ, [...orderKey.expectedOrder].reverse(), orderKey).reason,
    'The step order does not match the expected answer.'
  );
  assert.equal(gradeMidtermQuestion(orderQ, orderKey.expectedOrder, orderKey).reason, 'Exact order is correct!');

  // Matching
  const matchQ = q3.find((q) => q.number === 13);
  const matchKey = MIDTERM_QUIZ_KEYS[matchQ.id];
  const slots = Object.keys(matchKey.expectedMap);
  assert.equal(gradeMidtermQuestion(matchQ, {}, matchKey).reason, 'Please match all slots before checking.');
  assert.equal(
    gradeMidtermQuestion(
      matchQ,
      { [slots[0]]: matchKey.expectedMap[slots[0]], [slots[1]]: matchKey.expectedMap[slots[0]], [slots[2]]: matchKey.expectedMap[slots[2]] },
      matchKey
    ).reason,
    'Each option can only be matched to one slot (no duplicates).'
  );
  assert.equal(
    gradeMidtermQuestion(
      matchQ,
      { [slots[0]]: matchKey.expectedMap[slots[1]], [slots[1]]: matchKey.expectedMap[slots[0]], [slots[2]]: matchKey.expectedMap[slots[2]] },
      matchKey
    ).reason,
    'One or more matched pairs are incorrect.'
  );
  assert.equal(gradeMidtermQuestion(matchQ, matchKey.expectedMap, matchKey).reason, 'All pairs matched correctly!');

  // Text
  const textQ = q1[1];
  const textKey = MIDTERM_QUIZ_KEYS[textQ.id];
  assert.equal(gradeMidtermQuestion(textQ, '   ', textKey).reason, 'Please enter an answer before checking.');
  assert.equal(gradeMidtermQuestion(textQ, 'wrong-text', textKey).reason, 'Your answer does not match the expected answer.');
  assert.equal(gradeMidtermQuestion(textQ, 'attribute', textKey).reason, 'Correct!');

  // Inactive, ungraded, missing key, unsupported type
  assert.equal(
    gradeMidtermQuestion({ ...q1[0], status: 'inactive', inactiveReason: '' }, 'a', singleKey).reason,
    'This question is currently inactive.'
  );
  const ungradedQ = q3.find((q) => q.number === 19);
  const ungradedRes = gradeMidtermQuestion(ungradedQ, 'notes', MIDTERM_QUIZ_KEYS[ungradedQ.id]);
  assert.equal(ungradedRes.ungraded, true);
  assert.equal(ungradedRes.reason, 'This question is not graded.');
  assert.equal(ungradedRes.sampleAnswer, MIDTERM_QUIZ_KEYS[ungradedQ.id].sampleAnswer);
  assert.equal(gradeMidtermQuestion(singleQ, 'a', null).reason, 'No grading key found for this question.');
  assert.equal(gradeMidtermQuestion({ ...singleQ, type: 'unknown' }, 'a', singleKey).reason, 'Unsupported question type.');

  // Component source invariants: English Check labels/verdicts, preserved Midterm immediate answer/generated-badge & Mock Test/Practice behavior
  const midtermSrc = readFileSync(new URL('../../src/components/database/MidtermQuizWorkspace.jsx', import.meta.url), 'utf8');
  assert.ok(midtermSrc.includes("reason: 'Unanswered'"));
  assert.ok(midtermSrc.includes('<span className="is-pass">Correct:'));
  assert.ok(midtermSrc.includes('<span className="is-fail">Incorrect:'));
  assert.ok(midtermSrc.includes('<span className="is-unanswered">Unanswered:'));
  assert.ok(midtermSrc.includes('<CheckCircle size={14} /> Correct'));
  assert.ok(midtermSrc.includes('<XCircle size={14} /> Incorrect'));
  assert.ok(midtermSrc.includes('<strong>Correct answer:</strong>'));
  assert.ok(midtermSrc.includes('<strong>Explanation:</strong>'));
  assert.ok(midtermSrc.includes('Giải thích tự soạn — chờ Owner duyệt'));
  assert.equal(midtermSrc.includes('Đáp án đúng:'), false);
  assert.equal(midtermSrc.includes('Giải thích:'), false);
  assert.equal(midtermSrc.includes('Chưa chính xác'), false);
  assert.equal(midtermSrc.includes('failedChecksByQuestion'), false, 'Mid-term must not add failedChecksByQuestion counter');
  assert.equal(midtermSrc.includes('Show answer'), false, 'Mid-term must keep immediate verdict answers without Show answer button');

  const sqlWsSrc = readFileSync(new URL('../../src/components/database/SqlMockTestWorkspace.jsx', import.meta.url), 'utf8');
  assert.ok(sqlWsSrc.includes("'Please enter a SQL query before checking.'"));
  assert.ok(sqlWsSrc.includes('<strong>Last failed Check:</strong>'));
  assert.ok(sqlWsSrc.includes("'Loading answer...'"));
  assert.ok(sqlWsSrc.includes("'Hide answer'"));
  assert.ok(sqlWsSrc.includes("'Show answer'"));
  assert.ok(sqlWsSrc.includes("'Xem đáp án tham khảo'") && sqlWsSrc.includes("'Ẩn đáp án tham khảo'"), 'Practice labels must stay untouched');
  assert.equal(sqlWsSrc.includes('Vui lòng nhập truy vấn SQL trước khi kiểm tra.'), false);
  assert.equal(sqlWsSrc.includes('Lần Check gần nhất chưa đạt:'), false);
  assert.equal(sqlWsSrc.includes("'Hiện đáp án'"), false);
  assert.equal(sqlWsSrc.includes("'Ẩn đáp án'"), false);
});
