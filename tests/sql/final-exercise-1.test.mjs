import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as comparator from '../../src/utils/sql/sqlResultComparator.js';
import { loadDatabaseTestAnswer } from '../../src/utils/sql/databaseAnswerLoaders.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const [exercise] = readJson('../../src/data/database/finalExercises.json').sets;
const manifestEntry = readJson('../../.local/sql-dbs/manifest.json').databases.find(
  (entry) => entry.id === 'adventureworks'
);
const bytes = new Uint8Array(readFileSync(new URL(`../../.local/sql-dbs/${manifestEntry.filename}`, import.meta.url)));

test('Exercise 1: the SQL worker returns all result sets in statement order and grades seven answers', async (t) => {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifestEntry.sha256.toLowerCase());
  const wasmPath = fileURLToPath(new URL(import.meta.resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm')));
  // Replace only Vite's asset URL import. Run the application's actual worker message handler.
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== '@sqlite.org/sqlite-wasm/sqlite3.wasm?url') return nextResolve(specifier, context);
      const assetModule = 'export default ' + JSON.stringify(wasmPath);
      return { url: 'data:text/javascript,' + encodeURIComponent(assetModule), shortCircuit: true };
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
    return reply.data;
  };
  await send('LOAD_DATASET', { bytes, manifestEntry });
  const execute = (sql, maxRows) => send('EXECUTE', { sql, maxRows });

  const smoke = await execute('SELECT 1 AS FirstResult; SELECT 2 AS SecondResult;');
  assert.deepEqual(smoke.resultSets.map(({ columns, rows }) => [columns, rows]), [
    [['FirstResult'], [[1]]],
    [['SecondResult'], [[2]]],
  ]);

  assert.deepEqual(exercise.questions.map(({ id }) => id), [
    'db-ex1-q01', 'db-ex1-q02', 'db-ex1-q03', 'db-ex1-q04',
    'db-ex1-q05', 'db-ex1-q06', 'db-ex1-q07-v2',
  ]);

  const cases = [
    { equivalent: 'SELECT Title, FirstName, MiddleName, LastName, Suffix FROM SalesLT.Customer ORDER BY CustomerID DESC;',
      wrong: ['SELECT DISTINCT Title, FirstName, MiddleName, LastName, Suffix FROM SalesLT.Customer;', 'SELECT Title, FirstName, MiddleName, LastName, Suffix FROM SalesLT.Customer WHERE MiddleName IS NOT NULL;'] },
    { equivalent: "SELECT SalesPerson, CONCAT_WS(' ', Title, LastName) AS CustomerName, Phone FROM SalesLT.Customer;",
      wrong: ["SELECT DISTINCT SalesPerson, CONCAT(Title, ' ', LastName) AS CustomerName, Phone FROM SalesLT.Customer;", 'SELECT SalesPerson, FirstName AS CustomerName, Phone FROM SalesLT.Customer;'] },
    { equivalent: "SELECT CONCAT(CustomerID, ':', ' ', CompanyName) AS CustomerCompany FROM SalesLT.Customer;",
      wrong: ["SELECT CONCAT(CustomerID, ':', CompanyName) AS CustomerCompany FROM SalesLT.Customer;", "SELECT CONCAT(CompanyName, ': ', CustomerID) AS CustomerCompany FROM SalesLT.Customer;"] },
    { equivalent: "SELECT CONCAT(SalesOrderNumber, ' (', RevisionNumber, ')') AS OrderRevision, REPLACE(LEFT(OrderDate, 10), '-', '.') AS OrderDate FROM SalesLT.SalesOrderHeader;",
      wrong: ['SELECT SalesOrderNumber AS OrderRevision, CONVERT(NVARCHAR(30), OrderDate, 102) AS OrderDate FROM SalesLT.SalesOrderHeader;', "SELECT CONCAT(SalesOrderNumber, ' (', RevisionNumber, ')') AS OrderRevision, OrderDate FROM SalesLT.SalesOrderHeader;"] },
    { equivalent: "SELECT CASE WHEN MiddleName IS NULL THEN CONCAT(FirstName, ' ', LastName) ELSE CONCAT(FirstName, ' ', MiddleName, ' ', LastName) END AS CustomerName FROM SalesLT.Customer;",
      wrong: ["SELECT CONCAT(FirstName, ' ', LastName) AS CustomerName FROM SalesLT.Customer;", "SELECT DISTINCT CONCAT_WS(' ', FirstName, MiddleName, LastName) AS CustomerName FROM SalesLT.Customer;"] },
    { equivalent: 'SELECT CustomerID, CASE WHEN EmailAddress IS NOT NULL THEN EmailAddress ELSE Phone END AS PrimaryContact FROM SalesLT.Customer;',
      wrong: ['SELECT CustomerID, COALESCE(Phone, EmailAddress) AS PrimaryContact FROM SalesLT.Customer;', 'SELECT CustomerID, COALESCE(EmailAddress, Phone) AS Contact FROM SalesLT.Customer;'] },
    { equivalent: "SELECT SalesOrderID, OrderDate, CASE WHEN ShipDate IS NOT NULL THEN 'Shipped' ELSE 'Awaiting Shipment' END AS ShippingStatus FROM SalesLT.SalesOrderHeader; SELECT 'Shipped' AS ShippingStatus, COUNT(ShipDate) AS OrderCount FROM SalesLT.SalesOrderHeader HAVING COUNT(ShipDate) > 0 UNION ALL SELECT 'Awaiting Shipment', COUNT(*) - COUNT(ShipDate) FROM SalesLT.SalesOrderHeader HAVING COUNT(*) > COUNT(ShipDate);" },
  ];
  const grade = (question, result) => {
    assert.equal(result.ok, true, result.error);
    return comparator.compareSqlResultSequence(result.resultSets, question.expectedResultSets);
  };

  for (const [index, question] of exercise.questions.entries()) {
    assert.equal(question.mode, undefined);
    assert.equal(question.keyStatus, 'verified-key');
    assert.equal(question.databaseId, 'adventureworks');
    assert.ok(question.promptVn && question.promptEn);
    const { sql, missing } = await loadDatabaseTestAnswer({ examId: exercise.id, questionId: question.id });
    assert.equal(missing, false);
    const result = await execute(sql);
    assert.deepEqual(result.resultSets.map(({ rows }) => rows.length), [[847], [847], [847], [32], [847], [847], [32, 2]][index]);
    assert.ok(grade(question, result).pass, question.id);
    assert.deepEqual(question.examples.map(({ rows, columns }) => ({ rows, columns })),
      question.expectedResultSets.map(({ rows, columns }) => ({ rows: rows.slice(0, 5), columns })));
    assert.ok(grade(question, await execute(cases[index].equivalent)).pass, question.id);
    for (const wrong of cases[index].wrong || []) assert.equal(grade(question, await execute(wrong)).pass, false, question.id);
  }

  const pilot = exercise.questions.at(-1);
  const { sql } = await loadDatabaseTestAnswer({ examId: exercise.id, questionId: pilot.id });
  const [details, summary] = sql.split(';').filter((part) => part.trim());
  assert.equal(pilot.hasDiscussion, true);
  assert.deepEqual(pilot.expectedResultSets[1].rows, [['Awaiting Shipment', 9], ['Shipped', 23]]);
  assert.match(grade(pilot, await execute(summary)).reason, /Expected 2 result sets/);
  assert.match(grade(pilot, await execute(`${summary}; ${details};`)).reason, /^Result 1:/);
  assert.match(grade(pilot, await execute(`${details}; ${summary.replace('COUNT(*)', 'COUNT(ShipDate)')};`)).reason, /^Result 2:/);
  assert.match(grade(pilot, await execute(`${sql}\nSELECT 1;`)).reason, /Expected 2 result sets/);
  assert.equal(grade(pilot, await execute(sql, 32)).pass, true, 'Exactly at the row cap is complete');
  assert.match(grade(pilot, await execute(sql, 31)).reason, /Result 1:.*truncated/);
  assert.equal((await execute(`${details}; SELECT MissingColumn FROM SalesLT.SalesOrderHeader;`)).ok, false);
});
