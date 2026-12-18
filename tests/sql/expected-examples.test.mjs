import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../../src/data/database/', import.meta.url);
for (const file of readdirSync(dir).filter(name => name.endsWith('.json'))) {
  test(file + ' matches verified results in non-practice examples', () => {
    JSON.parse(readFileSync(new URL(file, dir), 'utf8'), (_, question) => {
      if (question?.expectedResultSet && question.mode !== 'practice') {
        const { columns, rows } = question.expectedResultSet;
        assert.ok(question.examples?.length, question.id);
        assert.deepEqual(question.examples[0].columns, columns, question.id);
        assert.deepEqual(question.examples[0].rows, rows, question.id);
      }
      return question;
    });
  });
}
