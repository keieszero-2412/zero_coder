import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { registerSqliteFunctions } from '../../src/utils/sql/sqliteFunctions.js';
import { transpileTsql } from '../../src/utils/sql/tsqlTranspiler.js';
import { compareSqlResultSets } from '../../src/utils/sql/sqlResultComparator.js';
import { getShortDatabaseSetLabel } from '../../src/utils/sql/databaseTestLabels.js';
import { loadDatabaseTestAnswer } from '../../src/utils/sql/databaseAnswerLoaders.js';
import { buildLearningSystemPrompt, detectPromptLeaks } from '../../src/config/aiService.js';
import { buildSqlAiContext } from '../../src/utils/sql/sqlUiHelpers.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const examId = 'database-test-2';
const counts = [1, 170, 2, 1, 37, 295, 3, 9, 142, 45, 8];
const loadExam = () => JSON.parse(read('../../src/data/database/test2.json'));

test('Test 2 is a separate bilingual exam with per-question databases and lazy answers', async () => {
  assert.equal(getShortDatabaseSetLabel(examId, ''), 'Test 2');
  const raw = read('../../src/data/database/test2.json');
  const exam = JSON.parse(raw);
  assert.equal(exam.id, examId);
  assert.equal(exam.questions.length, counts.length);
  assert.ok(read('../../src/components/database/DatabaseTestsView.jsx').includes("import('../../data/database/test2.json')"));
  for (const [i, q] of exam.questions.entries()) {
    assert.equal(q.id, `db-test2-q${String(i + 1).padStart(2, '0')}`);
    assert.equal(q.number, i + 1);
    assert.equal(q.title, `Test 2 · Question ${i + 1}`);
    assert.equal(q.databaseId, i < 2 ? 'adventureworksdw2019' : 'adventureworks');
    assert.ok(q.orderSensitive && q.promptEn && q.promptVn && !q.isBonus);
    assert.equal(q.summary, q.promptVn);
    assert.equal(q.expectedResultSet.rows.length, counts[i], q.id);
    const answer = await loadDatabaseTestAnswer({ examId, questionId: q.id });
    assert.equal(answer.missing, false);
    assert.ok(!raw.includes(JSON.stringify(answer.sql).slice(1, -1)));
    assert.equal((await loadDatabaseTestAnswer({ examId: 'database-test-1', questionId: q.id })).missing, true);
    // The prompt must name every column that Check requires.
    for (const column of q.expectedResultSet.columns) {
      for (const field of ['promptVn', 'promptEn']) {
        assert.match(q[field], new RegExp(`(?<!\\w)${column}(?!\\w)`), `${q.id} ${field} ${column}`);
      }
    }
  }
});

test('Test 2 grades the complete ordered result and rejects one wrong query per question', async () => {
  const exam = loadExam();
  const manifest = JSON.parse(read('../../.local/sql-dbs/manifest.json'));
  const sqlite = await sqlite3InitModule();
  // Written separately from the answers, in plain SQLite, to cross-check the stored rows.
  const independent = [
    'SELECT COUNT(*) FROM (SELECT DISTINCT CustomerKey FROM DimCustomer)',
    `SELECT CustomerKey, CAST(substr(OrderDate, 1, 4) AS INTEGER) y, COUNT(*) FROM
      (SELECT DISTINCT CustomerKey, SalesOrderNumber, OrderDate FROM FactInternetSales WHERE CustomerKey / 100 = 110)
      GROUP BY 1, 2 ORDER BY 1, 2`,
    `SELECT (SELECT CompanyName FROM Customer c WHERE c.CustomerID = l.CustomerID), l.AddressType, a.AddressLine1,
      a.AddressLine2, a.City, a.StateProvince, a.PostalCode, a.CountryRegion FROM CustomerAddress l, Address a
      WHERE a.AddressID = l.AddressID AND l.CustomerID IN
        (SELECT CustomerID FROM Customer WHERE CompanyName LIKE 'Modular Cycle Systems') ORDER BY 2`,
    `SELECT OrderQty, (SELECT Name FROM Product p WHERE p.ProductID = d.ProductID),
      (SELECT ListPrice FROM Product p WHERE p.ProductID = d.ProductID) FROM SalesOrderDetail d
      WHERE SalesOrderID IN (SELECT SalesOrderID FROM SalesOrderHeader WHERE CustomerID = 30072) ORDER BY SalesOrderDetailID`,
    `SELECT (SELECT Name FROM ProductCategory p WHERE p.ProductCategoryID = c.ParentProductCategoryID) x, Name
      FROM ProductCategory c WHERE ParentProductCategoryID IS NOT NULL ORDER BY 1, 2`,
    `WITH s AS (SELECT ProductCategoryID id, Name sub, (SELECT Name FROM ProductCategory p
        WHERE p.ProductCategoryID = c.ParentProductCategoryID) top FROM ProductCategory c)
      SELECT top, sub, Name FROM Product, s WHERE ProductCategoryID = id ORDER BY 1, 2, 3`,
    `SELECT SalesPerson, total FROM (SELECT SalesPerson, SUM((SELECT SUM(SubTotal) FROM SalesOrderHeader h
        WHERE h.CustomerID = c.CustomerID)) total FROM Customer c GROUP BY 1) WHERE total IS NOT NULL ORDER BY 2 DESC, 1`,
    `SELECT SalesPerson, COALESCE(SUM((SELECT SUM(SubTotal) FROM SalesOrderHeader h
        WHERE h.CustomerID = c.CustomerID)), 0) FROM Customer c GROUP BY 1 ORDER BY 2 DESC, 1`,
    ...['1', 'price > 1000', 'price > 1000 AND total > 20000'].map(where =>
      `SELECT Name, total FROM (SELECT Name, ListPrice price, (SELECT ROUND(SUM(LineTotal), 2) FROM SalesOrderDetail d
        WHERE d.ProductID = p.ProductID) total FROM Product p) WHERE total IS NOT NULL AND ${where} ORDER BY total DESC, Name`),
  ];
  const wrong = [
    ['DimCustomer;', 'DimCustomer WHERE CustomerKey > 11000;'],
    ['COUNT(DISTINCT SalesOrderNumber)', 'COUNT(*)'],
    ['\nORDER BY', "\n  AND ca.AddressType = 'Main Office'\nORDER BY"],
    ['30072', '29847'],
    ['p.Name AS ParentCategory, c.Name AS SubCategory', 'c.Name AS ParentCategory, p.Name AS SubCategory'],
    ['p.Name AS ParentCategory, c.Name AS SubCategory', 'c.Name AS ParentCategory, p.Name AS SubCategory'],
    ['\nJOIN', '\nLEFT JOIN'],
    ['LEFT JOIN', 'JOIN'],
    [' DESC', ''],
    ['WHERE p.ListPrice > 1000\n', ''],
    ['HAVING SUM(d.LineTotal) > 20000\n', ''],
  ];
  for (const id of new Set(exam.questions.map(q => q.databaseId))) {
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
      for (const q of exam.questions.filter(item => item.databaseId === id)) {
        const { sql } = await loadDatabaseTestAnswer({ examId, questionId: q.id });
        const check = query => compareSqlResultSets(run(query), q.expectedResultSet, { orderSensitive: true }).pass;
        assert.ok(check(sql), q.id);
        assert.ok(compareSqlResultSets(
          { columns: q.expectedResultSet.columns, rows: exec(independent[q.number - 1]).rows },
          q.expectedResultSet, { orderSensitive: true }).pass, q.id + ' independent query');
        // The stated ORDER BY must leave no ties, so a correct query can never fail on row order.
        if (q.number > 1) {
          for (let trial = 1; trial <= 12; trial++) {
            assert.ok(check(sql.replace(/;$/, ', random();')), q.id + ' tie check ' + trial);
          }
        }
        const [from, to] = wrong[q.number - 1];
        assert.ok(sql.includes(from), q.id);
        assert.equal(check(sql.replace(from, to)), false, q.id);
      }
    } finally {
      db.close();
    }
  }
});

test('Test 2 anti-leak: no reference SQL in the index, question data or AI prompts', async () => {
  const exam = loadExam();
  const catalog = JSON.parse(read('../../.local/sql-dbs/manifest.json'));
  const { TEST_2_ANSWERS } = await import('../../src/data/database/test2Answers.js');
  assert.deepEqual(Object.keys(TEST_2_ANSWERS), exam.questions.map(q => q.id));
  const refs = Object.values(TEST_2_ANSWERS);
  const check = text => detectPromptLeaks(text, refs);
  for (const name of ['test2', 'testsIndex']) {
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
      contextLabel: 'Test 2 · Q' + q.number,
      questionPrompt: [q.title, '[VN] ' + q.promptVn, '[EN] ' + q.promptEn].join('\n'),
    });
    assert.ok(prompt.includes('ANTI-SPOILER TEST MODE RULES'));
    assert.equal(check(prompt).leaked, false, q.id);
  }
});
