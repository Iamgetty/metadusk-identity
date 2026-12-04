import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureStagingSecrets } from '../deploy/staging/bootstrap-staging-secrets.mjs';

test('DII staging bootstrap creates protected secrets once and never rotates them on restart', () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-dii-secrets-'));
  chmodSync(directory, 0o700);
  try {
    const first = ensureStagingSecrets({ directory, env: { NODE_ENV: 'staging' } });
    const paths = first.files.map(name => join(directory, name));
    const before = paths.map(path => readFileSync(path));
    for (const path of paths) {
      const stat = statSync(path);
      assert.equal(stat.mode & 0o777, 0o400);
    }
    ensureStagingSecrets({ directory, env: { NODE_ENV: 'staging' } });
    const after = paths.map(path => readFileSync(path));
    for (let index = 0; index < paths.length; index += 1) assert.deepEqual(after[index], before[index]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('DII staging secret bootstrap refuses production mode', () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-dii-secrets-'));
  chmodSync(directory, 0o700);
  try {
    assert.throws(() => ensureStagingSecrets({ directory, env: { NODE_ENV: 'production' } }), /disabled outside/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
