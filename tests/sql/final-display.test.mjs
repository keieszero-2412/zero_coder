import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { finalGroups, finalSetLabel } from '../../src/utils/sql/databaseTestLabels.js';
import { mockTestHighlights } from '../../src/utils/sql/mockTestHighlights.js';
import { isPromptTable, lectureParts, promptParts } from '../../src/utils/sql/lectureHighlights.js';

const data = name => JSON.parse(readFileSync(new URL('../../src/data/database/' + name + '.json', import.meta.url)));
test('Final navigation groups retain all questions and follow surviving sections', () => {
  const sets = data('testsIndex').final.map(c => ({...c, items: c.questions}));
  assert.deepEqual(finalGroups(sets).map(g => [g.label,g.count]), [
    ['Mock Test',15], ['Test',21], ['Quiz',55], ['Gen',50], ['Exercise',82],
  ]);
  assert.deepEqual(sets.map(finalSetLabel), [
    'Mock Test 1', 'Test 1', 'Test 2', 'Quiz 5 - Basic SELECT', 'Quiz 9 - CTE', 'Quiz 10 - JOIN',
    'Quiz 11 - Aggregate Functions', 'Quiz 12 - Window Functions',
    'Gen 1', 'Gen 2', 'Gen 3', 'Gen 4', 'Gen 5', 'Exercise 1 - Basic SELECT',
    'Exercise 2', 'Exercise 3', 'Exercise Lecture 10', 'Exercise Lecture 11 - JOIN', 'Exercise Lecture 12',
  ]);
  const filtered = finalGroups(sets.slice(-3));
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].firstId, sets.at(-3).id);
  assert.equal(filtered[0].count, 33);
});

test('33 bilingual prompts retain text, formulas and limited emphasis', () => {
  const questions = [10,11,12].flatMap(n => data('lecture'+n+'Exercises').questions);
  assert.equal(questions.length, 33);
  for (const q of questions) for (const lang of ['promptVn','promptEn']) {
    const parts = lectureParts(q.id,lang,q[lang]);
    assert.equal(parts.map(p => p.text).join(''),q[lang]);
    const bold = parts.filter(p => p.bold);
    assert.ok(bold.length >= 1 && bold.length <= 3,q.id);
    for (const p of bold) assert.doesNotMatch(p.text,/tăng dần|ascending/);
    assert.ok(parts.some(p => p.code),q.id);
    if (q.id === 'db-lec10-q01') assert.equal(parts.filter(p => p.code && p.text === 'BaseRate').length,3);
    if (q.id === 'db-lec12-q02') assert.ok(parts.some(p => p.code && p.bold && p.text === 'ProductID'));
  }
  assert.deepEqual(lectureParts('other','promptEn','ProductID'),[{text:'ProductID'}]);
});

test('4ebbc10: Lecture parts and table classes are identical for all 66 prompts', () => {
  const baseline = JSON.parse(readFileSync(new URL('./fixtures/lecture-highlight-baseline.json', import.meta.url)));
  assert.equal(Object.keys(baseline).length, 66);
  const differences = [];
  for (const n of [10, 11, 12]) for (const q of data('lecture'+n+'Exercises').questions) {
    for (const field of ['promptVn', 'promptEn']) {
      const key = q.id + ':' + field;
      const parts = lectureParts(q.id, field, q[field]);
      const tableIndexes = parts.flatMap((part, i) => part.code && isPromptTable(q.id, part.text) ? [i] : []);
      try {
        assert.deepEqual({ parts, tableIndexes }, baseline[key]);
      } catch (error) {
        differences.push([key, error.message]);
      }
    }
  }
  assert.deepEqual(differences, []);
});

test('Mock Test 1, Test 1 and Test 2: exact emphasis, bilingual parity and original text', () => {
  const expected = [
    ['giảm dần|5', 'DESC|5'], ['ListPrice|giảm dần|5', 'ListPrice|DESC|5'],
    ['giảm dần|5', 'DESC|5'], ['5', '5'], ['5', '5'], ['5', '5'],
    ['giảm dần|5', 'DESC|5'], ['giảm dần|5', 'DESC|5'],
    ['loại NULL|giảm dần|5', 'exclude NULL|DESC|5'], ['5|giảm dần', '5|DESC'],
    ['ListPrice|giảm dần|5', 'ListPrice|DESC|5'], ['giảm dần', 'DESC'],
    ['DESC|ColorRank|10', 'DESC|ColorRank|10'], ['giảm dần|5', 'DESC|5'],
    ['ListPrice|giảm dần|10', 'ListPrice|DESC|10'],
    ['giảm dần|giảm dần|EmployeeKey', 'DESC|DESC|EmployeeKey'],
    ['khác nhau', 'distinct'], ['', ''],
    ['NULL hoặc rỗng|một dấu cách', 'single spaces|NULL or blank'],
    ['tuổi tròn|08/06/2025', 'completed years|2025-06-08'],
    ['tuổi tròn khi tuyển dụng', 'completed years of age at hire'],
    ['tuổi tròn|08/06/2025|2 chữ số thập phân', 'completed years|2025-06-08|2 decimal places'],
    ['08/06/2025|không dùng để tính', '2025-06-08|ignore it in the calculation'],
    ['giảm dần|CustomerKey|10', 'DESC|CustomerKey|10'],
    ['giảm dần|CustomerID|NULL', 'DESC|CustomerID|NULL'],
    ['', ''], ['khác nhau', 'distinct'], ['Giữ NULL', 'Keep NULL'], ['', ''],
    ['Không lấy danh mục gốc', 'Exclude top-level categories'], ['', ''],
    ['giảm dần|SalesPerson', 'DESC|SalesPerson'], ['bằng 0|giảm dần|SalesPerson', 'as 0|DESC|SalesPerson'],
    ...Array(3).fill(['2 chữ số thập phân|giảm dần|Name', '2 decimal places|DESC|Name']),
  ];
  const questions = ['mockTest1', 'test1', 'test2'].flatMap(name => data(name).questions);
  assert.equal(new Set(questions.map(q => q.id)).size, 36);
  const zero = [];
  questions.forEach((q, i) => {
    const counts = ['promptVn', 'promptEn'].map((field, j) => {
      const parts = lectureParts(q.id, field, q[field]);
      const key = q.id + ':' + field;
      assert.equal(parts.map(p => p.raw ?? p.text).join(''), q[field], key);
      assert.equal(parts.map(p => p.text).join(''), q[field], key);
      assert.ok(parts.some(p => p.code), key);
      const bold = parts.filter(p => p.bold);
      assert.equal(bold.map(p => p.text).join('|'), expected[i][j], key);
      assert.ok(bold.length <= 3, key);
      if (!bold.length) zero.push(key);
      return bold.length;
    });
    assert.equal(counts[0], counts[1], q.id);
  });
  assert.deepEqual(zero, ['db-test1-q03', 'db-test2-q01', 'db-test2-q04', 'db-test2-q06']
    .flatMap(id => [id + ':promptVn', id + ':promptEn']));
});

test('all round 1 tie-breaks refer to the last occurrence and use inline code', () => {
  const questions = ['mockTest1', 'test1', 'test2'].flatMap(name => data(name).questions);
  assert.deepEqual(Object.keys(mockTestHighlights), questions.map(q => q.id));
  let ties = 0;
  for (const q of questions) for (const field of ['promptVn', 'promptEn']) {
    const definition = mockTestHighlights[q.id];
    const parts = lectureParts(q.id, field, q[field]);
    for (const mark of definition[field]) {
      assert.equal(mark.lang, field === 'promptVn' ? 'vi' : 'en');
      assert.ok(['a', 'b', 'c', 'd'].includes(mark.priority));
      if (mark.priority !== 'b') continue;
      ties++;
      const index = parts.findIndex(p => p.bold && p.code && p.text === mark.text);
      assert.ok(index >= 0, q.id);
      assert.equal(parts.slice(0, index).map(p => p.text).join('').length, q[field].lastIndexOf(mark.text), q.id);
    }
    for (const table of [...definition.tables, ...(field === 'promptVn' ? definition.viTables : [])]) {
      assert.ok(parts.some(p => p.code && p.text === table && isPromptTable(q.id, p.text)), table);
    }
  }
  assert.equal(ties, 24);
});

test('literal boundaries, bilingual occurrence counters and raw backticks', () => {
  const text = 'Products ProductID Product_Category 5a a5 15 50 5_ đ5 (Product) `ProductID` 5 ProductID';
  const def = { tables: ['Product'], identifiers: ['ProductID'], promptVn: [
    { text: 'ProductID', occurrence: 2, lang: 'vi' },
    { text: 'ProductID', occurrence: 3, lang: 'en' },
    { text: '5', occurrence: 1, lang: 'vi' },
  ] };
  const parts = promptParts(text, def, 'promptVn', 'example');
  assert.equal(parts.map(p => p.raw ?? p.text).join(''), text);
  assert.equal(parts.map(p => p.text).join(''), text.replaceAll('`', ''));
  assert.deepEqual(parts.filter(p => p.code).map(p => p.text), ['ProductID', 'Product', 'ProductID', 'ProductID']);
  assert.deepEqual(parts.filter(p => p.bold).map(p => p.text), ['ProductID', '5', 'ProductID']);
  for (const field of ['promptVn', 'promptEn']) {
    const source = 'Use `Amount > 1000` and `Name`.';
    const out = promptParts(source, { tables: [], identifiers: ['Amount > 1000', 'Name'], [field]: [] }, field, 'quoted');
    assert.equal(out.map(p => p.raw ?? p.text).join(''), source);
    assert.equal(out.map(p => p.text).join(''), 'Use Amount > 1000 and Name.');
    assert.equal(out.filter(p => p.code).length, 2);
  }
});

test('invalid declarations fail with question, source field, token and occurrence', () => {
  const run = (promptEn, identifiers = []) => promptParts('ProductID Name A B C', { tables: [], identifiers, promptEn }, 'promptEn', 'check-id');
  const mark = (text, occurrence = 1, lang = 'en') => ({ text, occurrence, lang });
  const check = (entries, token, identifiers) => assert.throws(() => run(entries, identifiers), e =>
    e.message.includes('check-id promptEn') && e.message.includes(token));
  check([], 'Product #1', ['Product']);
  check([mark('Product')], 'Product #1');
  check([mark('Name', 2)], 'Name #2');
  check([mark('Name', 0)], 'Name #0');
  check([mark('Name'), mark('Name')], 'Name #1');
  check([mark('A', 1, 'other')], 'A #1');
  check([mark('Name'), mark('A'), mark('B'), mark('C')], 'C #1');
  assert.doesNotThrow(() => run([mark('Name'), mark('A'), mark('B'), mark('C', 1, 'vi')]));
});

test('all 49 exercises retain original fields and mark identifiers and bilingual requirements', () => {
  const questions = data('finalExercises').sets.flatMap(set => set.questions);
  assert.equal(questions.length, 49);
  for (const q of questions) for (const field of ['promptVn','promptEn']) {
    if (!q[field]) continue;
    const parts = lectureParts(q.id, field, q[field]);
    assert.equal(parts.map(p => p.raw ?? p.text).join(''), q[field], q.id);
    assert.ok(parts.some(p => p.code), q.id);
    const n = parts.filter(p => p.bold).length;
    assert.ok(q.promptEn ? n >= 1 && n <= 3 : n >= 2 && n <= 6, q.id);
  }
});

test('all Quiz and Gen prompts preserve both languages with literal, bounded emphasis', () => {
  const sets = data('testsIndex').final.filter(s => /^database-(gen-)?quiz-/.test(s.id));
  const questions = sets.flatMap(s => data(s.sourceKey.replace(/\.json$/, '')).questions);
  assert.equal(new Set(questions.map(q => q.id)).size, 105);
  for (const q of questions) for (const field of ['promptVn', 'promptEn']) {
    const parts = lectureParts(q.id, field, q[field]);
    const label = q.id + ' ' + field;
    assert.equal(parts.map(p => p.raw ?? p.text).join(''), q[field], label);
    assert.equal(parts.map(p => p.text).join(''), q[field].replaceAll('`', ''), label);
    const marks = parts.filter(p => p.bold);
    assert.ok(marks.length >= 1 && marks.length <= 3, label);
    for (const p of marks) assert.doesNotMatch(p.text, /tăng dần|ascending|IS NOT NULL/i, label);
    if (q[field].includes('ProductID')) assert.ok(parts.some(p => p.code && p.text.includes('ProductID')), label);
  }
  assert.ok(isPromptTable('db-gen912-q01-r2', 'Product'));
  assert.ok(!isPromptTable('db-gen912-q01-r2', 'ProductNumber'));
});
