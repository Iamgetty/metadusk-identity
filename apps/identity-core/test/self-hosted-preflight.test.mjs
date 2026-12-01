import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { validateSelfHostedEnvironment } from '../scripts/self-hosted-preflight.mjs';

const root = resolve(new URL('..', import.meta.url).pathname, '..');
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

test('self-hosted preflight rejects missing or world-writable module paths', () => {
  const result = validateSelfHostedEnvironment(validEnvironment({
    IDENTITY_SIGNING_KEY_PROVIDER_MODULE: '/does/not/exist.mjs',
  }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('IDENTITY_SIGNING_KEY_PROVIDER_MODULE')));
});
