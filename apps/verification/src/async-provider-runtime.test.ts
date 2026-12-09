import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadAsyncProviderRuntimeFromEnv, loadPersonaDatabaseAdaptersFromEnv } from './async-provider-runtime.js';
import { loadVerificationRuntimeFromEnv } from './runtime-config.js';
import { normalizeProviderAdapterRegistry } from './provider-runtime-registry.js';

const sandbox = { partnerId: 'partner-test', apiKey: 'sandbox-test-secret', environment: 'sandbox' as const };
const adapterConfig = {
  adapterKey: 'sandbox-async-route',
  countryCodes: ['NG'],
  productIds: ['kyc'],
  assuranceLevels: ['standard'],
  verificationKinds: ['government_id'],
  jobType: 4,
  imageTypeIds: { government_id_front: 0 },
};
const tenantConfig = {
  'tenant-123': {
    callbackUrl: 'https://hooks.customer.example/events',
    callbackSecret: 'customer-webhook-secret-with-at-least-32-bytes',
    allowedHosts: ['hooks.customer.example'],
  },
};

function withConfig(callback: (env: NodeJS.ProcessEnv) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'mts-async-runtime-'));
  try {
    const adapterPath = join(directory, 'adapter.json');
    const tenantPath = join(directory, 'tenants.json');
    writeFileSync(adapterPath, JSON.stringify(adapterConfig), { mode: 0o600 });
    writeFileSync(tenantPath, JSON.stringify(tenantConfig), { mode: 0o600 });
    chmodSync(adapterPath, 0o600);
    chmodSync(tenantPath, 0o600);
    callback({
      METADUSK_ASYNC_ADAPTER_CONFIG_FILE: adapterPath,
      METADUSK_TENANT_CALLBACKS_FILE: tenantPath,
      METADUSK_CALLBACK_BASE_URL: 'https://mts.example.com',
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('loads tenant-bound sandbox async composition but never enables its provider adapter', () => {
  withConfig(env => {
    const runtime = loadAsyncProviderRuntimeFromEnv(env, sandbox);
    assert.ok(runtime);
    assert.equal(runtime.providerAdapters.length, 1);
    assert.equal(runtime.providerAdapters[0]?.status, 'disabled');
    assert.equal(runtime.providerAdapters[0]?.adapterKey, 'sandbox-async-route');
    assert.equal(runtime.tenantCallbackRegistry['tenant-123']?.callbackUrl, tenantConfig['tenant-123'].callbackUrl);
    assert.equal(runtime.mtsCallbackBaseUrl, 'https://mts.example.com');
    assert.deepEqual(runtime.allowedMtsCallbackHosts, ['mts.example.com']);
  });
});

test('passes protected adapter and tenant settings into the authenticated service runtime', () => {
  withConfig(env => {
    const asyncRuntime = loadAsyncProviderRuntimeFromEnv(env, sandbox);
    assert.ok(asyncRuntime);
    const runtime = loadVerificationRuntimeFromEnv({
      NODE_ENV: 'test',
      METADUSK_OIDC_ISSUERS_JSON: JSON.stringify([{
        issuer: 'https://issuer.example.test',
        audience: 'mts-test',
        jwksUri: 'https://issuer.example.test/.well-known/jwks.json',
      }]),
      METADUSK_COVERAGE_REGISTRY_JSON: JSON.stringify({ version: 'test-v1', entries: [] }),
    }, {
      providerAdapters: asyncRuntime.providerAdapters,
      tenantCallbackRegistry: asyncRuntime.tenantCallbackRegistry,
    });
    assert.ok(runtime);
    assert.equal(runtime.providerAdapters.length, 1);
    assert.equal(runtime.providerAdapters[0]?.status, 'disabled');
    assert.equal(runtime.tenantCallbackRegistry?.['tenant-123']?.callbackUrl, tenantConfig['tenant-123'].callbackUrl);
  });
});

test('does not activate or compose a provider without the complete trusted configuration', () => {
  assert.equal(loadAsyncProviderRuntimeFromEnv({}, sandbox), undefined);
  assert.throws(() => loadAsyncProviderRuntimeFromEnv({
    METADUSK_ASYNC_ADAPTER_CONFIG_FILE: '/tmp/adapter.json',
  }, sandbox));
  assert.throws(() => loadAsyncProviderRuntimeFromEnv({
    METADUSK_ASYNC_ADAPTER_CONFIG_FILE: '/tmp/adapter.json',
    METADUSK_TENANT_CALLBACKS_FILE: '/tmp/tenants.json',
    METADUSK_CALLBACK_BASE_URL: 'https://mts.example.com',
  }, undefined));
});

test('rejects non-HTTPS MTS callback origins', () => {
  withConfig(env => {
    assert.throws(() => loadAsyncProviderRuntimeFromEnv({
      ...env,
      METADUSK_CALLBACK_BASE_URL: 'http://mts.example.com',
    }, sandbox));
  });
});

test('rejects world-readable protected tenant configuration', () => {
  withConfig(env => {
    chmodSync(env.METADUSK_TENANT_CALLBACKS_FILE!, 0o644);
    assert.throws(() => loadAsyncProviderRuntimeFromEnv(env, sandbox));
  });
});

test('rejects unknown adapter configuration keys and unapproved job types', () => {
  withConfig(env => {
    const path = env.METADUSK_ASYNC_ADAPTER_CONFIG_FILE!;
    writeFileSync(path, JSON.stringify({ ...adapterConfig, provider: 'smile-id' }), { mode: 0o600 });
    chmodSync(path, 0o600);
    assert.throws(() => loadAsyncProviderRuntimeFromEnv(env, sandbox));
    writeFileSync(path, JSON.stringify({ ...adapterConfig, jobType: 99 }), { mode: 0o600 });
    chmodSync(path, 0o600);
    assert.throws(() => loadAsyncProviderRuntimeFromEnv(env, sandbox));
  });
});


test('keeps async adapter disabled unless an explicit sandbox enable flag is set', () => {
  withConfig(env => {
    const runtime = loadAsyncProviderRuntimeFromEnv(env, sandbox);
    assert.equal(runtime?.providerAdapters[0]?.status, 'disabled');
  });
});

test('requires complete current partner-admin evidence before enabling the async adapter', () => {
  withConfig(env => {
    assert.throws(() => loadAsyncProviderRuntimeFromEnv({
      ...env,
      METADUSK_ASYNC_ADAPTER_ENABLED: 'true',
    }, sandbox));
  });
});

test('enables only with explicit flag and current partner-admin evidence', () => {
  withConfig(env => {
    const path = env.METADUSK_ASYNC_ADAPTER_CONFIG_FILE!;
    writeFileSync(path, JSON.stringify({
      ...adapterConfig,
      partnerActivationConfirmed: true,
      partnerEvidenceRef: 'partner-ticket-2026-12',
      partnerConfirmedAt: new Date().toISOString(),
      partnerConfirmedBy: 'partner_admin',
    }), { mode: 0o600 });
    chmodSync(path, 0o600);
    const runtime = loadAsyncProviderRuntimeFromEnv({
      ...env,
      METADUSK_ASYNC_ADAPTER_ENABLED: 'true',
    }, sandbox);
    assert.equal(runtime?.providerAdapters[0]?.status, 'enabled');
  });
});

test('rejects stale, future-dated and noncanonical partner evidence when activation is requested', () => {
  withConfig(env => {
    const path = env.METADUSK_ASYNC_ADAPTER_CONFIG_FILE!;
    const evidence = {
      partnerActivationConfirmed: true,
      partnerEvidenceRef: 'partner-ticket-2026-12',
      partnerConfirmedAt: '2026-12-04T10:00:00.000Z',
      partnerConfirmedBy: 'partner_admin',
    };
    for (const partnerConfirmedAt of [
      '2024-01-01T00:00:00.000Z',
      '2099-01-01T00:00:00.000Z',
      '2026-12-04',
    ]) {
      writeFileSync(path, JSON.stringify({ ...adapterConfig, ...evidence, partnerConfirmedAt }), { mode: 0o600 });
      chmodSync(path, 0o600);
      assert.throws(() => loadAsyncProviderRuntimeFromEnv({
        ...env,
        METADUSK_ASYNC_ADAPTER_ENABLED: 'true',
      }, sandbox));
    }
  });
});

test('rejects invalid async activation flag values', () => {
  withConfig(env => {
    assert.throws(() => loadAsyncProviderRuntimeFromEnv({
      ...env,
      METADUSK_ASYNC_ADAPTER_ENABLED: 'yes',
    }, sandbox));
  });
});


test('composes eight country-specific Persona adapters but keeps every route disabled', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mts-persona-runtime-'));
  const path = join(directory, 'persona.json');
  const countries = ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN'].map(countryCode => ({
    countryCode,
    transactionTypeId: 'sandbox-' + countryCode,
    fields: { givenName: 'first_name', familyName: 'last_name', dateOfBirth: 'birthdate' },
    required: ['givenName', 'familyName', 'dateOfBirth'],
    qualification: { state: 'not_assessed' },
  }));
  try {
    writeFileSync(path, JSON.stringify({
      environment: 'sandbox',
      enabled: false,
      apiKey: 'persona_sandbox_placeholder-key-0001',
      countries,
    }), { mode: 0o600 });
    chmodSync(path, 0o600);
    const adapters = loadPersonaDatabaseAdaptersFromEnv({
      METADUSK_PERSONA_SANDBOX_CONFIG_FILE: path,
    });
    assert.equal(adapters.length, 8);
    assert.deepEqual(adapters.map(adapter => adapter.countryCodes[0]), ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN']);
    assert.deepEqual(adapters.map(adapter => adapter.status), Array(8).fill('disabled'));
    assert.equal(new Set(adapters.map(adapter => adapter.adapterKey)).size, 8);
    assert.equal(adapters.every(adapter => adapter.productIds.includes('kyc')), true);
    const normalized = normalizeProviderAdapterRegistry(adapters);
    assert.equal(normalized.length, 8);
    assert.equal(normalized.every(adapter => adapter.status === 'disabled'), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('does not construct Persona adapters without an explicit protected configuration path', () => {
  assert.deepEqual(loadPersonaDatabaseAdaptersFromEnv({}), []);
});

test('builds eight disabled Persona sandbox adapters from protected API transaction-type configuration', () => {
  const adapters = loadPersonaDatabaseAdaptersFromEnv({
    METADUSK_PERSONA_SANDBOX_TRANSACTION_TYPE_ID: 'txntp_sandbox_shared_workflow',
  }, 'persona_sandbox_test-key-123456789');
  assert.equal(adapters.length, 8);
  assert.deepEqual(adapters.map(adapter => adapter.countryCodes[0]), ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN']);
  assert.deepEqual(adapters.map(adapter => adapter.status), Array(8).fill('disabled'));
  assert.equal(new Set(adapters.map(adapter => adapter.adapterKey)).size, 8);
});

test('requires the sandbox API key from protected secret storage for default Persona routes', () => {
  assert.throws(() => loadPersonaDatabaseAdaptersFromEnv({
    METADUSK_PERSONA_SANDBOX_TRANSACTION_TYPE_ID: 'txntp_sandbox_shared_workflow',
  }), /protected secret storage/);
});



test('enables all eight Persona sandbox routes when every country is sandbox-qualified and enabled', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mts-persona-qualified-runtime-'));
  const path = join(directory, 'persona.json');
  const countries = ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN'].map(countryCode => ({
    countryCode,
    transactionTypeId: 'sandbox-' + countryCode,
    fields: { givenName: 'first_name', familyName: 'last_name', dateOfBirth: 'birthdate' },
    required: ['givenName', 'familyName', 'dateOfBirth'],
    qualification: {
      state: 'sandbox_qualified',
      evidenceRef: 'provider-coverage-evidence-' + countryCode,
      confirmedAt: '2026-12-07T12:00:00.000Z',
      confirmedBy: 'provider_admin',
    },
  }));
  try {
    writeFileSync(path, JSON.stringify({
      environment: 'sandbox',
      enabled: true,
      apiKey: 'persona_sandbox_placeholder-key-0001',
      countries,
    }), { mode: 0o600 });
    chmodSync(path, 0o600);
    const adapters = loadPersonaDatabaseAdaptersFromEnv({
      METADUSK_PERSONA_SANDBOX_CONFIG_FILE: path,
    });
    assert.equal(adapters.length, 8);
    assert.equal(adapters.every(adapter => adapter.status === 'enabled'), true);
    const normalized = normalizeProviderAdapterRegistry(adapters);
    assert.equal(normalized.length, 8);
    assert.equal(normalized.every(adapter => adapter.status === 'enabled'), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
