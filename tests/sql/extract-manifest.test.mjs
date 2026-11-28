import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');

function validateManifestContract(manifest) {
  assert.equal(manifest.schemaVersion, 1);
  assert.ok(Array.isArray(manifest.databases) && manifest.databases.length === 3);
  for (const db of manifest.databases) {
    assert.ok(typeof db.id === 'string' && db.id.length > 0);
    assert.ok(typeof db.filename === 'string' && db.filename.endsWith('.sqlite'));
    assert.match(db.sha256, /^[A-F0-9]{64}$/);
    assert.ok(Number.isInteger(db.rawBytes) && db.rawBytes > 0);
    assert.ok(Number.isInteger(db.gzipEstimateBytes) && db.gzipEstimateBytes > 0);
    assert.ok(['Green', 'Yellow', 'Red'].includes(db.sizeTier));
    assert.equal(db.integrityCheck, 'ok');
    assert.equal(db.foreignKeyCheckViolations, 0);
    assert.ok(Array.isArray(db.tables) && db.tables.length > 0);
    for (const t of db.tables) {
      assert.ok(typeof t.name === 'string' && t.name.length > 0);
      assert.ok(Array.isArray(t.columns) && t.columns.length > 0);
    }
  }
}

test('validateManifestContract accepts deterministic fixture', () => {
  validateManifestContract({
    schemaVersion: 1,
    databases: [
      {
        id: 'db1',
        filename: 'db1.sqlite',
        sha256: 'A'.repeat(64),
        rawBytes: 1024,
        gzipEstimateBytes: 512,
        sizeTier: 'Green',
        integrityCheck: 'ok',
        foreignKeyCheckViolations: 0,
        tables: [{ name: 'Product', columns: [{ name: 'ProductID', sqliteType: 'INTEGER' }] }],
      },
      {
        id: 'db2',
        filename: 'db2.sqlite',
        sha256: 'B'.repeat(64),
        rawBytes: 2048,
        gzipEstimateBytes: 1024,
        sizeTier: 'Green',
        integrityCheck: 'ok',
        foreignKeyCheckViolations: 0,
        tables: [{ name: 'DimDate', columns: [{ name: 'DateKey', sqliteType: 'INTEGER' }] }],
      },
      {
        id: 'db3',
        filename: 'db3.sqlite',
        sha256: 'C'.repeat(64),
        rawBytes: 4096,
        gzipEstimateBytes: 2048,
        sizeTier: 'Green',
        integrityCheck: 'ok',
        foreignKeyCheckViolations: 0,
        tables: [{ name: 'DimProduct', columns: [{ name: 'ProductKey', sqliteType: 'INTEGER' }] }],
      },
    ],
  });
});

test('benchmark-queries.json covers >= 10 queries across all 3 DBs with zero PII columns', () => {
  const specPath = resolve(ROOT, 'tools/sql/benchmark-queries.json');
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  assert.ok(Array.isArray(spec.queries) && spec.queries.length >= 10);
  const dbs = new Set(spec.queries.map((q) => q.dbId));
  assert.deepEqual([...dbs].sort(), ['adventureworks', 'adventureworksdw2019', 'adventureworksdw2020']);
  const forbiddenPii = /\b(EmailAddress|Phone|EmergencyContactPhone|AddressLine1|AddressLine2|PasswordHash|PasswordSalt|BirthDate|NationalID)\b/i;
  for (const q of spec.queries) {
    assert.ok(typeof q.tsql === 'string' && q.tsql.length > 0);
    assert.ok(typeof q.sqlite === 'string' && q.sqlite.length > 0);
    assert.equal(forbiddenPii.test(q.tsql), false, `Forbidden PII column in ${q.id}`);
    assert.equal(forbiddenPii.test(q.sqlite), false, `Forbidden PII column in ${q.id}`);
  }
});

test('live .local/sql-dbs/manifest.json satisfies contract when present locally', (t) => {
  const manifestPath = resolve(ROOT, '.local/sql-dbs/manifest.json');
  if (!existsSync(manifestPath)) {
    t.skip('Local .local/sql-dbs/manifest.json not generated in this environment');
    return;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  validateManifestContract(manifest);
});
