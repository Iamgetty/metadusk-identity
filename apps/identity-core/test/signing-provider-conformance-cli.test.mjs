import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('signing conformance CLI requires synthetic tenant and matching key namespace before provider import', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-signing-cli-'));
  const modulePath = join(directory, 'provider.mjs');
  const markerPath = join(directory, 'loaded');
  const scriptPath = fileURLToPath(new URL('../scripts/run-signing-key-conformance.mjs', import.meta.url));
  writeFileSync(modulePath, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(markerPath)}, 'loaded'); export function createSigningKeyProvider(){ return {}; }`);
  const base = {
    ...process.env,
    NODE_ENV: 'staging',
    IDENTITY_SIGNING_KEY_PROVIDER_MODULE: modulePath,
    IDENTITY_CONFORMANCE_TENANT_ID: 'mdi-conformance-cli',
    IDENTITY_CONFORMANCE_SIGNING_KEY_NAMESPACE: 'mdi-conformance-cli',
    IDENTITY_ALLOW_CONFORMANCE_SIGNING: 'true',
    IDENTITY_ALLOW_CONFORMANCE_ROTATION: 'true',
  };
  try {
    const mismatch = spawnSync(process.execPath, [scriptPath], {
      env: { ...base, IDENTITY_CONFORMANCE_SIGNING_KEY_NAMESPACE: 'mdi-conformance-other' }, encoding: 'utf8',
    });
    assert.equal(mismatch.status, 1);
    assert.equal(existsSync(markerPath), false);

    const production = spawnSync(process.execPath, [scriptPath], {
      env: { ...base, NODE_ENV: 'production' }, encoding: 'utf8',
    });
    assert.equal(production.status, 1);
    assert.equal(existsSync(markerPath), false);

    const noAuthorization = spawnSync(process.execPath, [scriptPath], {
      env: { ...base, IDENTITY_ALLOW_CONFORMANCE_ROTATION: 'false' }, encoding: 'utf8',
    });
    assert.equal(noAuthorization.status, 1);
    assert.equal(existsSync(markerPath), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
