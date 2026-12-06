import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('metadata conformance CLI rejects unsafe modes and fixtures before importing provider code', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-metadata-cli-'));
  const modulePath = join(directory, 'provider.mjs');
  const markerPath = join(directory, 'loaded');
  const scriptPath = fileURLToPath(new URL('../scripts/run-customer-metadata-conformance.mjs', import.meta.url));
  writeFileSync(modulePath, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(markerPath)}, 'loaded'); export function createCustomerMetadataStore(){ return {}; }`);
  const tenantId = 'mdi-conformance-cli';
  const identityId = 'mdi_ext_' + Buffer.from(tenantId).toString('base64url') + '.' + Buffer.from('synthetic-user').toString('base64url');
  const base = {
    ...process.env,
    NODE_ENV: 'staging',
    IDENTITY_CUSTOMER_METADATA_STORE_MODULE: modulePath,
    IDENTITY_CUSTOMER_TENANT_ID: tenantId,
    IDENTITY_CONFORMANCE_TEST_IDENTITY_ID: identityId,
    IDENTITY_CONFORMANCE_TEST_CLIENT_ID: 'mdi_app_conformance_cli123',
    IDENTITY_ALLOW_CONFORMANCE_WRITES: 'false',
  };
  try {
    const denied = spawnSync(process.execPath, [scriptPath], { env: base, encoding: 'utf8' });
    assert.equal(denied.status, 1);
    assert.equal(denied.stderr.includes('Customer metadata conformance failed.'), true);
    assert.equal(denied.stdout.includes('mdi-conformance-cli'), false);
    assert.equal((await import('node:fs')).existsSync(markerPath), false);

    const production = spawnSync(process.execPath, [scriptPath], {
      env: { ...base, NODE_ENV: 'production', IDENTITY_ALLOW_CONFORMANCE_WRITES: 'true' }, encoding: 'utf8',
    });
    assert.equal(production.status, 1);
    assert.equal((await import('node:fs')).existsSync(markerPath), false);

    const invalidTenant = spawnSync(process.execPath, [scriptPath], {
      env: { ...base, IDENTITY_ALLOW_CONFORMANCE_WRITES: 'true', IDENTITY_CUSTOMER_TENANT_ID: 'customer-live' }, encoding: 'utf8',
    });
    assert.equal(invalidTenant.status, 1);
    assert.equal((await import('node:fs')).existsSync(markerPath), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
