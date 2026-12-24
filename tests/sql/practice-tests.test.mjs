import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { registerSqliteFunctions } from '../../src/utils/sql/sqliteFunctions.js';
import { transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';
import { compareSqlResultSets } from '../../src/utils/sql/sqlResultComparator.js';
import { finalSetLabel, getShortDatabaseSetLabel } from '../../src/utils/sql/databaseTestLabels.js';
import { loadDatabaseTestAnswer } from '../../src/utils/sql/databaseAnswerLoaders.js';
import { buildLearningSystemPrompt, detectPromptLeaks } from '../../src/config/aiService.js';
import { buildSqlAiContext } from '../../src/utils/sql/sqlUiHelpers.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const LT = 'adventureworks';
const DW = 'adventureworksdw2019';
// Test 3 to Test 7 are practice exams 1 to 5: rows per question and the questions on AdventureWorks LT.
const SETS = [
  { n: 3, counts: [7, 9, 9, 65, 3, 1], lt: [4] },
  { n: 4, counts: [5, 13, 4, 10, 17, 6], lt: [] },
  { n: 5, counts: [27, 17, 15, 44, 14, 8], lt: [4] },
  { n: 6, counts: [10, 3, 26, 10, 46, 12], lt: [] },
  { n: 7, counts: [26, 6, 6, 3, 9, 17], lt: [4] },
].map(set => ({ ...set, examId: 'database-test-' + set.n, exam: JSON.parse(read(`../../src/data/database/test${set.n}.json`)) }));

// One common mistake per question. Check must reject it.
const WRONG = {
  'db-test3-q01': ['(BaseRate >= 42 OR VacationHours >= 40)', 'BaseRate >= 42 OR VacationHours >= 40'],
  'db-test3-q02': ["WHEN FirstOrderYear IS NULL THEN 'Never ordered'\n            WHEN", 'WHEN'],
  'db-test3-q03': ['SUM(f.SalesAmount) / COUNT(DISTINCT f.SalesOrderNumber), 2)', 'AVG(f.SalesAmount), 2)'],
  'db-test3-q04': ["AND h.TotalDue > 10000\nWHERE", '\nWHERE h.TotalDue > 10000 AND'],
  'db-test3-q05': ["p.Color = 'NA'", 'p.Color IS NULL'],
  'db-test3-q06': ['FROM Ranked;', 'FROM Ranked WHERE rn <= CEIL(CustomerCount * 0.1);'],
  'db-test4-q01': ['* 100.0 /', '* 100 /'],
  'db-test4-q02': [/\n\s+- CASE WHEN strftime[\s\S]*? END AS/, ' AS'],
  'db-test4-q03': ["WHEN WageType = 'holiday' THEN Calls END", "WHEN WageType = 'holiday' THEN Calls ELSE 0 END"],
  'db-test4-q04': ['ORDER BY IsGrand, TerritoryGroup, IsSub, Country', 'ORDER BY TerritoryGroup, Country'],
  'db-test4-q05': ['WHERE NOT EXISTS (SELECT 1 FROM FactInternetSales AS i WHERE i.ProductKey = r.ProductKey)\n', ''],
  'db-test4-q06': ['DENSE_RANK', 'RANK'],
  'db-test5-q01': ["'@') - 1", "'@')"],
  'db-test5-q02': ['HAVING COUNT(DISTINCT StateProvinceName) >= 2', 'HAVING COUNT(*) >= 2'],
  'db-test5-q03': ['COUNT(f.SalesOrderNumber) AS', 'COUNT(*) AS'],
  'db-test5-q04': ["AND s.AddressType = 'Shipping'\nWHERE", "\nWHERE s.AddressType = 'Shipping' AND"],
  'db-test5-q05': ['Weight * 453.592', 'Weight'],
  'db-test5-q06': ['m.EmployeeKey = e.ParentEmployeeKey', 'e.EmployeeKey = m.ParentEmployeeKey'],
  'db-test6-q01': ['OFFSET 10', 'OFFSET 11'],
  'db-test6-q02': ["FROM DimCustomer\n", "FROM DimCustomer\nWHERE Gender = 'F'\n"],
  'db-test6-q03': ['LEFT JOIN FactInternetSales', 'JOIN FactInternetSales'],
  'db-test6-q04': ["WHERE p.Color = 'Red' AND s.ProductCategoryKey = 1", "WHERE p.Color = 'Red'"],
  'db-test6-q05': ['AVG(Spend) OVER (PARTITION BY Country)', 'AVG(Spend) OVER ()'],
  'db-test6-q06': ['LAG(TotalSales)', 'LEAD(TotalSales)'],
  'db-test7-q01': ['DENSE_RANK', 'RANK'],
  'db-test7-q02': ['/ 10 * 10', '/ 10.0 * 10'],
  'db-test7-q03': [/\n\s+AND SUM\(CASE WHEN OrderDate >= '2012-01-01'.*= 0/, ''],
  'db-test7-q04': ['LEFT JOIN CustomerOrders', 'JOIN CustomerOrders'],
  'db-test7-q05': ['UNION ALL\n    SELECT \'Reseller\'', "UNION\n    SELECT 'Reseller'"],
  'db-test7-q06': ['WHERE CalendarYear = 2012\n', ''],
};
// The same text joined with CONCAT or CONCAT_WS must be graded the same as ||.
const JOINED = {
  'db-test3-q01': ["FirstName || ' ' || COALESCE(MiddleName || ' ', '') || LastName",
    "CONCAT(FirstName, ' ', COALESCE(MiddleName || ' ', ''), LastName)", "CONCAT_WS(' ', FirstName, MiddleName, LastName)"],
  'db-test4-q02': ["FirstName || ' ' || LastName", "CONCAT(FirstName, ' ', LastName)", "CONCAT_WS(' ', FirstName, LastName)"],
  'db-test5-q06': ["m.FirstName || ' ' || m.LastName", "CONCAT(m.FirstName, ' ', m.LastName)", "CONCAT_WS(' ', m.FirstName, m.LastName)"],
  'db-test6-q05': ["c.FirstName || ' ' || c.LastName", "CONCAT(c.FirstName, ' ', c.LastName)", "CONCAT_WS(' ', c.FirstName, c.LastName)"],
  'db-test7-q06': ["e.FirstName || ' ' || e.LastName", "CONCAT(e.FirstName, ' ', e.LastName)", "CONCAT_WS(' ', e.FirstName, e.LastName)"],
};

test('Practice exams 1-5 are separate six-question bilingual sets with lazy answers', async () => {
  const view = read('../../src/components/database/DatabaseTestsView.jsx');
  for (const { n, counts, lt, examId, exam } of SETS) {
    assert.equal(exam.id, examId);
    assert.equal(getShortDatabaseSetLabel(examId, exam.title), 'Test ' + n);
    assert.equal(finalSetLabel(exam), `Test ${n} - Đề luyện ${n - 2}`);
    assert.ok(view.includes(`import('../../data/database/test${n}.json')`));
    assert.equal(exam.questions.length, 6);
    const raw = JSON.stringify(exam);
    for (const [i, q] of exam.questions.entries()) {
      assert.equal(q.id, `db-test${n}-q0${i + 1}`);
      assert.equal(q.number, i + 1);
      assert.equal(q.title, `Test ${n} · Question ${i + 1}`);
      assert.equal(q.databaseId, lt.includes(i + 1) ? LT : DW, q.id);
      assert.ok(q.orderSensitive && !q.isBonus && q.summary && q.source.file && q.source.questionNumber === i + 1);
      assert.equal(q.expectedResultSet.rows.length, counts[i], q.id);
      const answer = await loadDatabaseTestAnswer({ examId, questionId: q.id });
      assert.equal(answer.missing, false, q.id);
      assert.ok(!raw.includes(JSON.stringify(answer.sql).slice(1, -1)), q.id);
      // The exam machine is expected to run SQLite 3.41, so answers avoid functions added in 3.42 or later.
      assert.doesNotMatch(answer.sql, /\b(CONCAT|CONCAT_WS|STRING_AGG|TIMEDIFF|OCTET_LENGTH|IF|UNISTR)\s*\(|SalesLT|dbo\./i, q.id);
      assert.equal(q.metadataBullets.some(b => b.text?.includes('CONCAT')), q.id in JOINED, q.id);
      // The prompt must name every column that Check requires, in the graded order.
      const order = q.expectedResultSet.columns.join(', ');
      assert.ok(q.promptVn.endsWith(`- Trả về đúng thứ tự cột: ${order}.`), q.id);
      assert.ok(q.promptEn.endsWith(`- Return the columns in this order: ${order}.`), q.id);
      assert.equal(q.promptVn.split('\n- ').length, q.promptEn.split('\n- ').length, q.id);
    }
  }
});

test('Practice exams grade ordered results, accept CONCAT and ||, and reject one mistake per question', async () => {
  const manifest = JSON.parse(read('../../.local/sql-dbs/manifest.json'));
  const sqlite = await sqlite3InitModule();
  const questions = SETS.flatMap(({ examId, exam }) => exam.questions.map(q => ({ ...q, examId })));
  assert.deepEqual(Object.keys(WRONG), questions.map(q => q.id));
  for (const id of [DW, LT]) {
    const entry = manifest.databases.find(d => d.id === id);
    const bytes = readFileSync(new URL('../../.local/sql-dbs/' + entry.filename, import.meta.url));
    const db = new sqlite.oo1.DB();
    try {
      const api = sqlite.capi;
      assert.equal(api.sqlite3_deserialize(db.pointer, 'main', sqlite.wasm.allocFromTypedArray(new Uint8Array(bytes)),
        bytes.length, bytes.length, api.SQLITE_DESERIALIZE_FREEONCLOSE | api.SQLITE_DESERIALIZE_READONLY), 0);
      registerSqliteFunctions(db);
      const exec = sql => {
        const rows = [], columns = [];
        db.exec({ sql, rowMode: 'array', columnNames: columns, callback: row => rows.push([...row]) });
        return { rows, columns };
      };
      const run = sql => {
        const tr = transpileTsql(sql, { manifestEntry: entry, strictUnsupported: true });
        assert.ok(!tr.error, tr.error);
        return exec(tr.batches[0].translatedSql);
      };
      for (const q of questions.filter(item => item.databaseId === id)) {
        const { sql } = await loadDatabaseTestAnswer({ examId: q.examId, questionId: q.id });
        const pass = result => compareSqlResultSets(result, q.expectedResultSet, { orderSensitive: true }).pass;
        assert.ok(pass(run(sql)), q.id);
        // Answers are plain SQLite, so they also pass without the T-SQL transpiler.
        assert.ok(pass(exec(sql)), q.id + ' plain SQLite');
        // The stated ORDER BY must leave no ties, so a correct query can never fail on row order.
        if (q.expectedResultSet.rows.length > 1) {
          const tied = sql.replace(/(\nLIMIT [^\n]*)?;$/, (_, limit = '') => ', random()' + limit + ';');
          for (let trial = 1; trial <= 5; trial++) assert.ok(pass(run(tied)), q.id + ' tie check ' + trial);
        }
        const [joined, ...variants] = JOINED[q.id] ?? [];
        for (const variant of variants) {
          assert.ok(sql.includes(joined), q.id);
          assert.ok(pass(run(sql.replace(joined, variant))), q.id + ' ' + variant);
        }
        const [from, to] = WRONG[q.id];
        const wrong = sql.replaceAll(from instanceof RegExp ? new RegExp(from, 'g') : from, to);
        assert.notEqual(wrong, sql, q.id);
        assert.equal(pass(run(wrong)), false, q.id + ' wrong query');
      }
    } finally {
      db.close();
    }
  }
});

test('Practice exams anti-leak: no reference SQL in the index, question data or AI prompts', async () => {
  const catalog = JSON.parse(read('../../.local/sql-dbs/manifest.json'));
  for (const { n, examId, exam } of SETS) {
    const [answers] = Object.values(await import(`../../src/data/database/test${n}Answers.js`));
    assert.deepEqual(Object.keys(answers), exam.questions.map(q => q.id));
    const check = text => detectPromptLeaks(text, Object.values(answers));
    for (const name of ['test' + n, 'testsIndex']) {
      JSON.stringify(JSON.parse(read('../../src/data/database/' + name + '.json')), (key, value) => {
        assert.ok(!['referenceSql', 'answerSql'].includes(key));
        if (typeof value === 'string' && value.length > 50) assert.equal(check(value).leaked, false);
        return value;
      });
    }
    for (const q of exam.questions) {
      const context = buildSqlAiContext({
        activeDbId: q.databaseId, activeDbEntry: catalog.databases.find(d => d.id === q.databaseId),
        activeSql: 'SELECT 1;', lastError: 'Column mismatch',
      });
      const prompt = buildLearningSystemPrompt({
        course: 'database', mode: 'test', notebookTitle: examId + ' · ' + q.id,
        cellCode: context.contextText, outputText: context.errorText,
        contextLabel: `Test ${n} · Q${q.number}`,
        questionPrompt: [q.title, '[VN] ' + q.promptVn, '[EN] ' + q.promptEn].join('\n'),
      });
      assert.ok(prompt.includes('ANTI-SPOILER TEST MODE RULES'));
      assert.equal(check(prompt).leaked, false, q.id);
    }
  }
});
