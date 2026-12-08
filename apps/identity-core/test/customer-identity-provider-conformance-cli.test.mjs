import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('customer identity conformance CLI refuses production and writes without explicit authorization', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-identity-provider-conformance-'));
  const modulePath = join(directory, 'provider.mjs');
  const credentialsPath = join(directory, 'credentials.json');
  const scriptPath = fileURLToPath(new URL('../scripts/run-customer-identity-provider-conformance.mjs', import.meta.url));
  writeFileSync(modulePath, 'throw new Error("provider module must not load before safety gates");');
  writeFileSync(credentialsPath, JSON.stringify({
    credentials: { username: 'synthetic', password: 'synthetic-only' },
    invalidCredentials: { username: 'synthetic', password: 'invalid-only' },
  }), { mode: 0o600 });
  const base = {
    ...process.env,
    NODE_ENV: 'staging',
    IDENTITY_CONFORMANCE_PROVIDER_MODULE: modulePath,
    IDENTITY_CONFORMANCE_TENANT_ID: 'mdi-conformance-cli',
    IDENTITY_CONFORMANCE_EXPECTED_SUBJECT: 'synthetic-user',
    IDENTITY_CONFORMANCE_CREDENTIALS_FILE: credentialsPath,
    IDENTITY_ALLOW_CONFORMANCE_WRITES: 'false',
  };
  try {
    const denied = spawnSync(process.execPath, [scriptPath], { env: base, encoding: 'utf8' });
    assert.equal(denied.status, 1);
    assert.match(denied.stderr, /conformance failed/);
    const production = spawnSync(process.execPath, [scriptPath], {
      env: { ...base, NODE_ENV: 'production', IDENTITY_ALLOW_CONFORMANCE_WRITES: 'true' },
      encoding: 'utf8',
    });
    assert.equal(production.status, 1);
    assert.match(production.stderr, /conformance failed/);
    const invalidTenant = spawnSync(process.execPath, [scriptPath], {
      env: { ...base, IDENTITY_ALLOW_CONFORMANCE_WRITES: 'true', IDENTITY_CONFORMANCE_TENANT_ID: 'customer-production' },
      encoding: 'utf8',
    });
    assert.equal(invalidTenant.status, 1);
    assert.match(invalidTenant.stderr, /conformance failed/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
