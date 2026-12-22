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
        // Revised Quiz 12 and Gen prompts show five sample rows even when grading ten.
        const preview = /^db-(?:quiz12|gen912(?:-[2-5])?)-q\d{2}-r2$/.test(question.id)
          && /Limit 10\.$/.test(question.promptEn);
        if (preview) assert.equal(rows.length, 10, question.id);
        assert.deepEqual(question.examples[0].rows, preview || ['test1.json', 'test2.json'].includes(file) ? rows.slice(0, 5) : rows, question.id);
      }
      return question;
    });
  });
}
