import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AFRICAN_ISO2_CODES, CoverageUnavailableError, isAfricanCountryCode,
  resolveCountryCoverage, validateCoverageRegistry,
} from '../dist/country-coverage.js';

const approvals = { legal: true, providerContract: true, security: true, operations: true, privacyAndTransfer: true };
const live = {
  countryCode: 'NG', productId: 'kyc', status: 'live',
  supportedSubjectTypes: ['person'], assuranceLevels: ['standard'],
  approvedAdapterKeys: ['provider-ng-kyc'], policyVersion: 'ng-kyc-1',
  effectiveFrom: '2026-01-01T00:00:00.000Z', reviewedAt: '2026-11-01T00:00:00.000Z',
  approvals,
};
const adapter = {
  adapterKey: 'provider-ng-kyc', countryCodes: ['NG'], productIds: ['kyc'],
  assuranceLevels: ['standard'], status: 'enabled',
};
const now = new Date('2026-11-28T12:00:00.000Z');

test('African ISO country list contains 54 unique country codes', () => {
  assert.equal(AFRICAN_ISO2_CODES.length, 54);
  assert.equal(new Set(AFRICAN_ISO2_CODES).size, 54);
  assert.equal(isAfricanCountryCode('NG'), true);
  assert.equal(isAfricanCountryCode('US'), false);
});

test('live country/product resolves only an explicitly approved compatible adapter', () => {
  const result = resolveCountryCoverage({ version: '1', entries: [live] }, [adapter], {
    countryCode: 'NG', productId: 'kyc', subjectType: 'person', assuranceLevel: 'standard', now,
  });
  assert.equal(result.adapter.adapterKey, 'provider-ng-kyc');
});

test('planned, suspended, future-effective and unapproved live routes fail closed', () => {
  const request = { countryCode: 'NG', productId: 'kyc', subjectType: 'person', assuranceLevel: 'standard', now };
  for (const status of ['planned', 'suspended', 'degraded']) {
    assert.throws(() => resolveCountryCoverage({ version: '1', entries: [{ ...live, status }] }, [adapter], request), CoverageUnavailableError);
  }
  assert.throws(() => resolveCountryCoverage({ version: '1', entries: [{ ...live, effectiveFrom: '2027-01-01T00:00:00.000Z' }] }, [adapter], request), CoverageUnavailableError);
  assert.throws(() => resolveCountryCoverage({ version: '1', entries: [{ ...live, approvals: { ...approvals, legal: false } }] }, [adapter], request));
});

test('rejects non-canonical, future-dated and stale coverage reviews', () => {
  const registry = { version: '1', entries: [live] };
  assert.throws(() => validateCoverageRegistry({
    version: '1', entries: [{ ...live, reviewedAt: '2026-11-01' }],
  }));
  assert.throws(() => resolveCountryCoverage({
    version: '1', entries: [{ ...live, reviewedAt: '2026-12-01T00:00:00.000Z' }],
  }, [adapter], { countryCode: 'NG', productId: 'kyc', subjectType: 'person', assuranceLevel: 'standard', now }));
  assert.throws(() => resolveCountryCoverage({
    version: '1', entries: [{ ...live, reviewedAt: '2025-01-01T00:00:00.000Z' }],
  }, [adapter], { countryCode: 'NG', productId: 'kyc', subjectType: 'person', assuranceLevel: 'standard', now }));
  assert.doesNotThrow(() => resolveCountryCoverage(registry, [adapter], {
    countryCode: 'NG', productId: 'kyc', subjectType: 'person', assuranceLevel: 'standard', now,
  }));
});

test('wrong country, product, subject, assurance or disabled adapter cannot route', () => {
  const registry = { version: '1', entries: [live] };
  assert.throws(() => resolveCountryCoverage(registry, [adapter], { countryCode: 'GH', productId: 'kyc', subjectType: 'person', assuranceLevel: 'standard', now }), CoverageUnavailableError);
  assert.throws(() => resolveCountryCoverage(registry, [adapter], { countryCode: 'NG', productId: 'kyc', subjectType: 'business', assuranceLevel: 'standard', now }), CoverageUnavailableError);
  assert.throws(() => resolveCountryCoverage(registry, [{ ...adapter, status: 'disabled' }], { countryCode: 'NG', productId: 'kyc', subjectType: 'person', assuranceLevel: 'standard', now }), CoverageUnavailableError);
});

test('rejects malformed runtime approval and capability metadata', () => {
  assert.throws(() => validateCoverageRegistry({
    version: '1', entries: [{ ...live, approvals: { ...approvals, legal: 'false' } }],
  }));
  assert.throws(() => validateCoverageRegistry({
    version: '1', entries: [{ ...live, supportedSubjectTypes: ['unknown'] }],
  }));
  assert.throws(() => validateCoverageRegistry({
    version: '1', entries: [{ ...live, status: 'enabled' }],
  }));
  assert.throws(() => validateCoverageRegistry({
    version: '1', entries: [{ ...live, assuranceLevels: ['standard', 'standard'] }],
  }));
  assert.throws(() => validateCoverageRegistry({
    version: '1', entries: [{ ...live, approvedAdapterKeys: ['bad key'] }],
  }));
  assert.throws(() => validateCoverageRegistry({ version: 123, entries: [] }));
});

test('routes only to an approved adapter that supports the exact requested verification kind', () => {
  const unsupported = {
    ...adapter,
    adapterKey: 'adapter-unsupported',
    capabilities: { countryCodes: ['NG'], verificationKinds: ['business_registry'] },
  };
  const supported = {
    ...adapter,
    adapterKey: 'adapter-supported',
    capabilities: { countryCodes: ['NG'], verificationKinds: ['government_id'] },
  };
  const coverageWithBoth = {
    ...live,
    approvedAdapterKeys: ['adapter-unsupported', 'adapter-supported'],
  };
  const result = resolveCountryCoverage({ version: '1', entries: [coverageWithBoth] }, [unsupported, supported], {
    countryCode: 'NG', productId: 'kyc', subjectType: 'person',
    assuranceLevel: 'standard', verificationKind: 'government_id', now,
  });
  assert.equal(result.adapter.adapterKey, 'adapter-supported');
  assert.throws(() => resolveCountryCoverage({ version: '1', entries: [live] }, [{
    ...adapter, capabilities: { countryCodes: ['NG'], verificationKinds: ['business_registry'] },
  }], {
    countryCode: 'NG', productId: 'kyc', subjectType: 'person',
    assuranceLevel: 'standard', verificationKind: 'government_id', now,
  }), CoverageUnavailableError);
});

test('registry rejects duplicate country/product records', () => {
  assert.throws(() => validateCoverageRegistry({ version: '1', entries: [live, live] }));
});


test('transaction routes require explicit transaction subject approval', () => {
  const transactionCoverage = { ...live, productId: 'travel-rule', supportedSubjectTypes: ['transaction'], approvedAdapterKeys: ['provider-travel-rule'] };
  const transactionAdapter = {
    ...adapter, adapterKey: 'provider-travel-rule', productIds: ['travel-rule'],
    capabilities: { countryCodes: ['NG'], verificationKinds: ['travel_rule'] },
  };
  const result = resolveCountryCoverage({ version: '1', entries: [transactionCoverage] }, [transactionAdapter], {
    countryCode: 'NG', productId: 'travel-rule', subjectType: 'transaction',
    assuranceLevel: 'standard', verificationKind: 'travel_rule', now,
  });
  assert.equal(result.adapter.adapterKey, 'provider-travel-rule');
});


test('provider priority follows the country policy, not adapter registration order', () => {
  const preferred = {
    ...adapter,
    adapterKey: 'provider-preferred',
    capabilities: { countryCodes: ['NG'], verificationKinds: ['government_id'] },
  };
  const secondary = {
    ...adapter,
    adapterKey: 'provider-secondary',
    capabilities: { countryCodes: ['NG'], verificationKinds: ['government_id'] },
  };
  const policy = { ...live, approvedAdapterKeys: ['provider-preferred', 'provider-secondary'] };
  const result = resolveCountryCoverage({ version: '1', entries: [policy] }, [secondary, preferred], {
    countryCode: 'NG', productId: 'kyc', subjectType: 'person',
    assuranceLevel: 'standard', verificationKind: 'government_id', now,
  });
  assert.equal(result.adapter.adapterKey, 'provider-preferred');
});


test('malformed runtime requests fail closed with the coverage error', () => {
  const registry = { version: '1', entries: [live] };
  assert.throws(() => resolveCountryCoverage(registry, [adapter], {
    countryCode: 'NG', productId: 'kyc', subjectType: 'person',
    assuranceLevel: 'standard', now: '2026-11-28T12:00:00.000Z',
  }), CoverageUnavailableError);
  assert.throws(() => resolveCountryCoverage(registry, [adapter], {
    countryCode: 'NG', productId: 'kyc', subjectType: 'person',
    assuranceLevel: 'standard', verificationKind: 'not-a-real-kind', now,
  }), CoverageUnavailableError);
  assert.throws(() => resolveCountryCoverage(registry, [adapter], {
    countryCode: 'NG', productId: 'kyc', subjectType: 'person',
    assuranceLevel: 'INVALID VALUE', now,
  }), CoverageUnavailableError);
});

test('verification-kind routing requires the adapter capability country allowlist', () => {
  const adapterWithoutCountryCapability = {
    ...adapter,
    capabilities: { countryCodes: ['GH'], verificationKinds: ['government_id'] },
  };
  assert.throws(() => resolveCountryCoverage({ version: '1', entries: [live] }, [adapterWithoutCountryCapability], {
    countryCode: 'NG', productId: 'kyc', subjectType: 'person',
    assuranceLevel: 'standard', verificationKind: 'government_id', now,
  }), CoverageUnavailableError);
});

test('coverage registry bounds assurance-level metadata', () => {
  assert.throws(() => validateCoverageRegistry({
    version: '1', entries: [{ ...live, assuranceLevels: Array.from({ length: 33 }, (_, i) => 'level-' + i) }],
  }));
});


test('malformed adapter registry entries fail closed without crashing provider selection',()=>{
 const registry={version:'1',entries:[live]};
 assert.equal(resolveCountryCoverage(registry,[null,undefined,adapter],{countryCode:'NG',productId:'kyc',subjectType:'person',assuranceLevel:'standard',now}).adapter.adapterKey,adapter.adapterKey);
 assert.throws(()=>resolveCountryCoverage(registry,[null,undefined],{countryCode:'NG',productId:'kyc',subjectType:'person',assuranceLevel:'standard',now}),CoverageUnavailableError);
});
