import assert from 'node:assert/strict';
import test from 'node:test';
import { loadVerificationRuntimeFromEnv } from './runtime-config.js';
import type { RuntimeProviderAdapter } from './provider-runtime-registry.js';

const env = {
  NODE_ENV: 'test',
  METADUSK_OIDC_ISSUERS_JSON: JSON.stringify([{
    issuer: 'https://issuer.example.test',
    audience: 'metadusk-identity-test',
    jwksUri: 'https://issuer.example.test/.well-known/jwks.json',
  }]),
  METADUSK_COVERAGE_REGISTRY_JSON: JSON.stringify({ version: 'test-v1', entries: [] }),
};

function syntheticAdapter(): RuntimeProviderAdapter {
  return {
    key: 'synthetic-provider',
    adapterKey: 'synthetic-provider',
    status: 'disabled',
    countryCodes: ['NG'],
    productIds: ['identity'],
    assuranceLevels: ['standard'],
    capabilities: { countryCodes: ['NG'], verificationKinds: ['government_id'] },
    async validateEvidence() {},
    async verify() {
      return {
        check: 'government_id',
        outcome: 'inconclusive',
        reasonCodes: ['SOURCE_UNAVAILABLE'],
        checkedAt: '2026-01-01T00:00:00.000Z',
        source: { provider: 'synthetic-provider' },
      };
    },
  };
}

test('runtime configuration defaults to no provider adapters', () => {
  const runtime = loadVerificationRuntimeFromEnv(env);
  assert.ok(runtime);
  assert.deepEqual(runtime.providerAdapters, []);
});

test('runtime configuration accepts separately injected reviewed adapters', () => {
  const runtime = loadVerificationRuntimeFromEnv(env, { providerAdapters: [syntheticAdapter()] });
  assert.ok(runtime);
  assert.equal(runtime.providerAdapters.length, 1);
  assert.equal(runtime.providerAdapters[0]?.status, 'disabled');
});

test('runtime configuration accepts only separately injected tenant callback registrations', () => {
  const tenantCallbackRegistry = {
    'tenant-123': {
      callbackUrl: 'https://hooks.customer.example/events',
      callbackSecret: 'customer-webhook-secret-with-at-least-32-bytes',
      allowedHosts: ['hooks.customer.example'],
    },
  };
  const runtime = loadVerificationRuntimeFromEnv(env, { tenantCallbackRegistry });
  assert.ok(runtime);
  assert.equal(runtime.tenantCallbackRegistry, tenantCallbackRegistry);
  const fromEnvironment = loadVerificationRuntimeFromEnv({
    ...env,
    METADUSK_TENANT_CALLBACKS_JSON: JSON.stringify(tenantCallbackRegistry),
  });
  assert.ok(fromEnvironment);
  assert.equal(fromEnvironment.tenantCallbackRegistry, undefined);
});

test('runtime configuration does not treat environment values as adapter module names', () => {
  const runtime = loadVerificationRuntimeFromEnv({
    ...env,
    METADUSK_PROVIDER_ADAPTERS: 'smile-id',
  });
  assert.ok(runtime);
  assert.deepEqual(runtime.providerAdapters, []);
});

test('runtime configuration rejects malformed injected adapters', () => {
  assert.throws(() => loadVerificationRuntimeFromEnv(env, {
    providerAdapters: [syntheticAdapter(), syntheticAdapter()],
  }));
});

test('runtime configuration rejects an incomplete OIDC and coverage pair', () => {
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: env.METADUSK_OIDC_ISSUERS_JSON,
  }));
});

test('runtime configuration remains absent when no runtime environment is supplied', () => {
  assert.equal(loadVerificationRuntimeFromEnv({}), undefined);
});
