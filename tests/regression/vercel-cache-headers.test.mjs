import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

test('G4: vercel.json caches hashed /assets/ bundles immutably while preserving BL-08 rewrites and excluding unhashed files', () => {
  const vercel = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8'));

  assert.deepEqual(vercel.rewrites, [
    {
      source: '/((?!assets/).*)',
      destination: '/index.html',
    },
  ], 'BL-08 SPA rewrite rule must remain intact');

  assert.ok(Array.isArray(vercel.headers) && vercel.headers.length >= 1, 'vercel.json must define headers rules');
  const assetRule = vercel.headers.find((entry) =>
    Array.isArray(entry.headers) &&
    entry.headers.some((h) => h.key === 'Cache-Control' && /immutable/i.test(h.value))
  );
  assert.ok(assetRule, 'vercel.json must include an immutable Cache-Control rule for hashed assets');

  const ccHeader = assetRule.headers.find((h) => h.key === 'Cache-Control');
  assert.equal(ccHeader.value, 'public, max-age=31536000, immutable');

  const sourceRegex = new RegExp(`^${assetRule.source}$`);

  // Hashed Vite assets MUST match
  for (const hashedAsset of [
    '/assets/index-B5rgpD3J.js',
    '/assets/DatabaseTestsView-CfW_nqGp.js',
    '/assets/index-Bj1CGNu9.css',
    '/assets/sqlite3-k2cTanUO.wasm',
    '/assets/KaTeX_Main-Bold-Cx986IdX.woff2',
    '/assets/AiFixReviewBar-DJrJdQOg.js',
  ]) {
    assert.equal(sourceRegex.test(hashedAsset), true, `Expected immutable cache match for ${hashedAsset}`);
  }

  // HTML, root static files, and unhashed /assets/ MUST NOT match
  for (const nonHashedPath of [
    '/',
    '/index.html',
    '/problems.json',
    '/favicon.ico',
    '/sql-wasm.wasm',
    '/assets/unhashed.js',
    '/assets/style.css',
    '/assets/foo-1234.js',
    '/assets/index.js',
  ]) {
    assert.equal(sourceRegex.test(nonHashedPath), false, `Expected NO immutable cache match for ${nonHashedPath}`);
  }
});
