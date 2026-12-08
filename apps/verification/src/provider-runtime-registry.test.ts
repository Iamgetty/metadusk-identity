import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeProviderAdapterRegistry, type RuntimeProviderAdapter } from './provider-runtime-registry.js';

function adapter(overrides: Partial<RuntimeProviderAdapter> = {}): RuntimeProviderAdapter {
  const base: RuntimeProviderAdapter = {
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
  return { ...base, ...overrides };
}

test('empty registry remains empty and immutable', () => {
  const result = normalizeProviderAdapterRegistry([]);
  assert.deepEqual(result, []);
  assert.equal(Object.isFrozen(result), true);
});

test('snapshots metadata and preserves disabled state', () => {
  const source = adapter();
  const result = normalizeProviderAdapterRegistry([source]);
  assert.equal(result.length, 1);
  assert.equal(result[0]?.status, 'disabled');
  assert.equal(Object.isFrozen(result[0]?.countryCodes), true);
  assert.equal(Object.isFrozen(result[0]?.capabilities), true);
  (source.countryCodes as string[]).push('KE');
  assert.deepEqual(result[0]?.countryCodes, ['NG']);
});

test('rejects duplicate adapter keys', () => {
  assert.throws(() => normalizeProviderAdapterRegistry([adapter(), adapter()]));
});

test('rejects adapter key mismatch', () => {
  assert.throws(() => normalizeProviderAdapterRegistry([adapter({ adapterKey: 'other-provider' })]));
});

test('rejects unsupported countries and products', () => {
  assert.throws(() => normalizeProviderAdapterRegistry([adapter({ countryCodes: ['XX' as never] })]));
  assert.throws(() => normalizeProviderAdapterRegistry([adapter({ productIds: ['Not Valid'] })]));
});

test('rejects duplicate capability metadata', () => {
  assert.throws(() => normalizeProviderAdapterRegistry([adapter({ countryCodes: ['NG', 'NG'] })]));
  assert.throws(() => normalizeProviderAdapterRegistry([adapter({
    capabilities: { countryCodes: ['NG'], verificationKinds: ['government_id', 'government_id'] },
  })]));
});

test('capability countries must be a subset of approved countries', () => {
  assert.throws(() => normalizeProviderAdapterRegistry([adapter({
    capabilities: { countryCodes: ['KE'], verificationKinds: ['government_id'] },
  })]));
});

test('rejects unknown verification kinds and invalid status', () => {
  assert.throws(() => normalizeProviderAdapterRegistry([adapter({
    capabilities: { countryCodes: ['NG'], verificationKinds: ['made-up' as never] },
  })]));
  assert.throws(() => normalizeProviderAdapterRegistry([adapter({ status: 'pending' as never })]));
});

test('rejects oversized registries', () => {
  const tooMany = Array.from({ length: 257 }, (_, index) => adapter({
    key: `provider-${index}`,
    adapterKey: `provider-${index}`,
  }));
  assert.throws(() => normalizeProviderAdapterRegistry(tooMany));
});
