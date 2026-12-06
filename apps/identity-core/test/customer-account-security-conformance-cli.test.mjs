import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('customer account-security conformance CLI refuses production and unauthorized writes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-account-security-conformance-'));
  const modulePath = join(directory, 'fixture.mjs');
  const scriptPath = fileURLToPath(new URL('../scripts/run-customer-account-security-conformance.mjs', import.meta.url));
  writeFileSync(modulePath, 'throw new Error("fixture module must not load before safety gates");');
  const base = {
    ...process.env,
    NODE_ENV: 'staging',
    IDENTITY_ACCOUNT_SECURITY_CONFORMANCE_MODULE: modulePath,
    IDENTITY_CONFORMANCE_TENANT_ID: 'mdi-conformance-cli',
    IDENTITY_ALLOW_ACCOUNT_SECURITY_CONFORMANCE_WRITES: 'false',
  };
  try {
    const denied = spawnSync(process.execPath, [scriptPath], { env: base, encoding: 'utf8' });
    assert.equal(denied.status, 1);
    assert.match(denied.stderr, /conformance failed/);
    const production = spawnSync(process.execPath, [scriptPath], {
      env: { ...base, NODE_ENV: 'production', IDENTITY_ALLOW_ACCOUNT_SECURITY_CONFORMANCE_WRITES: 'true' },
      encoding: 'utf8',
    });
    assert.equal(production.status, 1);
    assert.match(production.stderr, /conformance failed/);
    const invalidTenant = spawnSync(process.execPath, [scriptPath], {
      env: { ...base, IDENTITY_ALLOW_ACCOUNT_SECURITY_CONFORMANCE_WRITES: 'true', IDENTITY_CONFORMANCE_TENANT_ID: 'customer-production' },
      encoding: 'utf8',
    });
    assert.equal(invalidTenant.status, 1);
    assert.match(invalidTenant.stderr, /conformance failed/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
