import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const entrypoint = resolve(here, '../src/index.mjs');

test('identity runtime refuses production startup before binding an HTTP listener', () => {
  const result = spawnSync(process.execPath, [entrypoint], {
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'false',
      PORT: '0',
    },
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Metadusk Identity startup failed/);
  assert.doesNotMatch(result.stdout, /listening/);
});
