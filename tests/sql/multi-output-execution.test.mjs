import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadDatabaseTestAnswer } from '../../src/utils/sql/databaseAnswerLoaders.js';

const read = (path) => readFileSync(new URL(path, import.meta.url));
const sets = JSON.parse(read('../../src/data/database/finalExercises.json')).sets;
const manifest = JSON.parse(read('../../.local/sql-dbs/manifest.json'));

test('independent SQL execution: full answer and each omitted statement against raw fixtures', async t => {
  const wasm = fileURLToPath(new URL(import.meta.resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm')));
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== '@sqlite.org/sqlite-wasm/sqlite3.wasm?url') return nextResolve(specifier, context);
      const asset = 'export default ' + JSON.stringify(wasm);
      return { url: 'data:text/javascript,' + encodeURIComponent(asset), shortCircuit: true };
    },
  });
  t.after(() => hooks.deregister());
  let reply;
  globalThis.self = { postMessage: (message) => { reply = message; } };
  t.after(() => { delete globalThis.self; });
  await import('../../src/utils/sql/sql.worker.js');
  const send = async (type, payload) => {
    reply = null;
    await self.onmessage({ data: { id: 1, type, payload } });
    assert.ok(reply?.ok, reply?.error);
    assert.notEqual(reply.data.ok, false, reply.data.error);
    return reply.data;
  };
  const execute = async (sql, maxRows) => (await send('EXECUTE', { sql, maxRows })).resultSets;

  let total = 0, omitted = 0;
  for (const exam of sets) for (const q of exam.questions) {
    const expected = q.expectedResultSets;
    if (expected.length < 2) continue;
    const entry = manifest.databases.find(db => db.id === q.databaseId);
    const bytes = read('../../.local/sql-dbs/' + entry.filename);
    await send('LOAD_DATASET', { bytes: new Uint8Array(bytes), manifestEntry: entry });
    const { sql } = await loadDatabaseTestAnswer({ examId: exam.id, questionId: q.id });
    // These 13 fixed keys contain no embedded semicolons outside comments.
    const statements = sql.replace(/\/\*[^]*?\*\/|--[^\n]*/g, '').split(';').filter(x => x.trim());
    assert.equal(statements.length, expected.length, q.id);
    const project = ({columns, rows}) => ({columns, rows});
    const run = async text => (await execute(text, 10000)).map(project);
    const reference = expected.map(project);
    assert.deepEqual(await run(sql), reference, q.id);
    total++;
    for (const i of statements.keys()) {
      const actual = await run(statements.filter((_, j) => i !== j).join(';'));
      assert.notDeepEqual(actual, reference, q.id);
      assert.deepEqual(actual, reference.filter((_, j) => i !== j), q.id);
      omitted++;
    }
  }
  assert.deepEqual([total, omitted], [13, 28]);
});
