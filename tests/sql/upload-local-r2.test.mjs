import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLocalOnlyEnv,
  buildLocalWranglerR2Args,
  LOCAL_SQL_R2_BUCKET,
  LOCAL_WRANGLER_CONFIG,
} from '../../tools/sql/upload-local-r2.mjs';

test('buildLocalWranglerR2Args always emits --local, --persist-to, and wrangler.local.jsonc', () => {
  const args = buildLocalWranglerR2Args({
    key: 'sql-dbs/adventureworks.sqlite',
    filePath: '.local/sql-dbs/adventureworks.sqlite',
    persistTo: '.local/tmp-persist',
  });
  assert.ok(args.includes('--local'));
  assert.equal(args[args.indexOf('--persist-to') + 1], '.local/tmp-persist');
  assert.equal(args[args.indexOf('-c') + 1], LOCAL_WRANGLER_CONFIG);
  assert.equal(args[3], `${LOCAL_SQL_R2_BUCKET}/sql-dbs/adventureworks.sqlite`);
});

test('buildLocalWranglerR2Args refuses --remote, --env, non-local config, and non-local bucket', () => {
  assert.throws(
    () =>
      buildLocalWranglerR2Args({
        key: 'sql-dbs/a.sqlite',
        filePath: 'a.sqlite',
        persistTo: '.local/tmp',
        extraArgs: ['--remote'],
      }),
    /Forbidden/i
  );

  assert.throws(
    () =>
      buildLocalWranglerR2Args({
        key: 'sql-dbs/a.sqlite',
        filePath: 'a.sqlite',
        persistTo: '.local/tmp',
        extraArgs: ['--env'],
      }),
    /Forbidden/i
  );

  assert.throws(
    () =>
      buildLocalWranglerR2Args({
        key: 'sql-dbs/a.sqlite',
        filePath: 'a.sqlite',
        persistTo: '.local/tmp',
        configPath: 'workers/images/wrangler.toml',
      }),
    /non-local Wrangler config/i
  );

  assert.throws(
    () =>
      buildLocalWranglerR2Args({
        bucket: 'zerocoder-images-private',
        key: 'sql-dbs/a.sqlite',
        filePath: 'a.sqlite',
        persistTo: '.local/tmp',
      }),
    /non-local R2 bucket/i
  );
});

test('assertLocalOnlyEnv refuses CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID', () => {
  assert.doesNotThrow(() => assertLocalOnlyEnv({ PATH: 'C:\\Windows' }));
  assert.throws(
    () => assertLocalOnlyEnv({ CLOUDFLARE_API_TOKEN: 'dummy-secret-token' }),
    /CLOUDFLARE_API_TOKEN/
  );
  assert.throws(
    () => assertLocalOnlyEnv({ CLOUDFLARE_ACCOUNT_ID: 'dummy-account-id' }),
    /CLOUDFLARE_ACCOUNT_ID/
  );
});
