import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { validateSelfHostedEnvironment } from '../scripts/self-hosted-preflight.mjs';

const root = resolve(new URL('..', import.meta.url).pathname);
const provider = resolve(root, 'src/customer-identity-provider.mjs');
const metadata = resolve(root, 'src/customer-metadata-store.mjs');
const signing = resolve(root, 'src/managed-signing-key-store.mjs');
const limiter = resolve(root, 'src/runtime-readiness.mjs');

function validEnvironment(overrides = {}) {
  return {
    NODE_ENV: 'staging',
    PORT: '8788',
    IDENTITY_ISSUER: 'https://identity.customer.example',
    IDENTITY_TOKEN_AUDIENCES: 'https://api.customer.example',
    IDENTITY_PERSISTENCE: 'memory',
    IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'true',
    IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'true',
    IDENTITY_CUSTOMER_TENANT_ID: 'tenant-a',
    IDENTITY_CUSTOMER_PROVIDER_MODULE: provider,
    IDENTITY_CUSTOMER_METADATA_STORE_MODULE: metadata,
    IDENTITY_SIGNING_KEY_PROVIDER_MODULE: signing,
    IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE: limiter,
    ...overrides,
  };
}

test('self-hosted preflight accepts complete delegated staging configuration', () => {
  const result = validateSelfHostedEnvironment(validEnvironment(), '24.0.0');
  assert.deepEqual(result, { ok: true, errors: [] });
});

test('self-hosted preflight rejects production while the release gate is active', () => {
  const result = validateSelfHostedEnvironment(validEnvironment({ NODE_ENV: 'production' }), '24.0.0');
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('release-gated')));
});

test('self-hosted preflight requires absolute provider paths and all delegated adapters', () => {
  const result = validateSelfHostedEnvironment(validEnvironment({
    IDENTITY_CUSTOMER_PROVIDER_MODULE: './provider.mjs',
    IDENTITY_CUSTOMER_METADATA_STORE_MODULE: '',
  }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('absolute path')));
  assert.ok(result.errors.some(error => error.includes('IDENTITY_CUSTOMER_METADATA_STORE_MODULE')));
});

test('self-hosted preflight rejects weak runtime and persistence configuration', () => {
  const result = validateSelfHostedEnvironment(validEnvironment({
    IDENTITY_PERSISTENCE: 'postgres',
    IDENTITY_AUTO_MIGRATE: 'true',
    IDENTITY_ISSUER: 'http://identity.customer.example',
    IDENTITY_TOKEN_AUDIENCES: '',
    PORT: '70000',
  }), '20.0.0');
  assert.equal(result.ok, false);
  assert.equal(result.errors.length >= 6, true);
});

test('self-hosted preflight rejects missing provider module paths', () => {
  const result = validateSelfHostedEnvironment(validEnvironment({
    IDENTITY_SIGNING_KEY_PROVIDER_MODULE: '/does/not/exist.mjs',
  }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('IDENTITY_SIGNING_KEY_PROVIDER_MODULE')));
});


test('self-hosted preflight rejects world-writable provider modules and invalid bind addresses', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-preflight-'));
  const modulePath = join(directory, 'provider.mjs');
  try {
    writeFileSync(modulePath, 'export default {};');
    chmodSync(modulePath, 0o666);
    const result = validateSelfHostedEnvironment(validEnvironment({
      IDENTITY_CUSTOMER_PROVIDER_MODULE: modulePath,
      HOST: 'not-an-ip-address',
    }), '24.0.0');
    assert.ok(result.errors.some(error => error.includes('world-writable')));
    assert.ok(result.errors.some(error => error.includes('HOST')));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});


test('self-hosted preflight validates the configured private bind address', () => {
  assert.equal(validateSelfHostedEnvironment(validEnvironment({ HOST: '127.0.0.1' }), '24.0.0').ok, true);
  const invalid = validateSelfHostedEnvironment(validEnvironment({ HOST: '0.0.0.0;curl evil' }), '24.0.0');
  assert.ok(invalid.errors.some(error => error.includes('HOST')));
});


test('self-hosted preflight requires explicit dependency health checks', () => {
  const result = validateSelfHostedEnvironment(validEnvironment({
    IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'false',
  }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK')));
});


test('self-hosted preflight rejects non-loopback listener addresses', () => {
  const result = validateSelfHostedEnvironment(validEnvironment({ HOST: '0.0.0.0' }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('HOST must be loopback')));
});


test('container preflight allows wildcard bind only with explicit container network mode', () => {
  const valid = validateSelfHostedEnvironment(validEnvironment({
    HOST: '0.0.0.0',
    IDENTITY_SELF_HOSTED_NETWORK_MODE: 'container',
  }), '24.0.0');
  assert.deepEqual(valid, { ok: true, errors: [] });
  const invalid = validateSelfHostedEnvironment(validEnvironment({
    HOST: '0.0.0.0',
    IDENTITY_SELF_HOSTED_NETWORK_MODE: 'systemd',
  }), '24.0.0');
  assert.ok(invalid.errors.some(error => error.includes('loopback')));
});
