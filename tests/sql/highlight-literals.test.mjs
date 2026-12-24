import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { quizHighlights } from '../../src/utils/sql/quizHighlights.js';
import { exerciseHighlights } from '../../src/utils/sql/exerciseHighlights.js';
import { mockTestHighlights } from '../../src/utils/sql/mockTestHighlights.js';

// Read declarations only. This check never calls the renderer or its matching code.
const data = name => JSON.parse(readFileSync(new URL('../../src/data/database/' + name + '.json', import.meta.url)));
test('all highlight declarations are literal source text at the requested occurrence', () => {
  const definitions = { ...exerciseHighlights, ...mockTestHighlights, ...quizHighlights };
  const questions = [...data('finalExercises').sets.flatMap(s => s.questions),
    ...data('mockTest1').questions, ...data('test1').questions, ...data('test2').questions,
    ...[3, 4, 5, 6, 7].flatMap(n => data('test' + n).questions),
    ...data('testsIndex').final.filter(s => /^database-(gen-)?quiz-/.test(s.id))
      .flatMap(s => data(s.sourceKey.replace(/\.json$/, '')).questions)];
  assert.deepEqual(Object.keys(definitions).sort(), questions.map(q => q.id).sort());
  let checked = 0;
  for (const q of questions) for (const field of ['promptVn', 'promptEn']) {
    if (!q[field]) continue;
    const d = definitions[q.id];
    for (const word of [...d.identifiers, ...d.tables, ...(d.extra?.[field] ?? []),
      ...(field === 'promptVn' ? d.viTables ?? [] : d.enTables ?? []), ...d[field]]) {
      const { text, occurrence } = typeof word === 'string' ? { text: word, occurrence: 1 } : word;
      const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const start = /^\w/.test(text) ? '(?<![\\p{L}\\d_])' : '';
      const end = /\w$/.test(text) ? '(?![\\p{L}\\d_])' : '';
      const match = [...q[field].matchAll(new RegExp(start + escaped + end, 'gu'))][occurrence - 1];
      assert.equal(match?.[0], text, q.id + ' ' + field + ' ' + text);
      if (!q.promptEn && word.lang) {
        const prefix = q[field].slice(0, match.index);
        assert.equal(prefix.lastIndexOf('VI:') > prefix.lastIndexOf('EN:'), word.lang === 'vi', q.id);
      }
      checked++;
    }
  }
  console.log(questions.length, 'questions,', checked, 'literal checks');
});

test('Quiz and Gen identifier tokens also occur in the corresponding reference SQL', async () => {
  for (const set of data('testsIndex').final.filter(s => /^database-(gen-)?quiz-/.test(s.id))) {
    const answerFile = set.sourceKey.replace(/\.json$/, 'Answers.js');
    const [answers] = Object.values(await import('../../src/data/database/' + answerFile));
    for (const { id } of set.questions) {
      const d = quizHighlights[id];
      const tokens = [...d.tables, ...d.enTables ?? [], ...d.identifiers, ...Object.values(d.extra ?? {}).flat()];
      const words = new Set(answers[id].match(/[A-Za-z_][A-Za-z_0-9]*/g));
      for (const token of tokens) for (const word of token.match(/[A-Za-z_][A-Za-z_0-9]*/g) ?? []) {
        assert.ok(words.has(word), id + ' ' + word);
      }
    }
  }
});
