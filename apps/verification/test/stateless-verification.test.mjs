import test from 'node:test';
import { createSyntheticPdf } from './synthetic-pdf.mjs';
import assert from 'node:assert/strict';
import { executeStatelessVerification } from '../dist/stateless-verification.js';
import { CoverageUnavailableError } from '../dist/country-coverage.js';
import { AsyncCallbackUnavailableError } from '../dist/provider-execution.js';
import { VerificationRequestValidationError } from '../dist/request-validation.js';
import { createSyntheticMrzPng } from './synthetic-mrz-png.mjs';
import { createSyntheticJpeg } from './synthetic-jpeg.mjs';

const validPng = createSyntheticMrzPng().toString('base64');
const validPdf = createSyntheticPdf().toString('base64');
const validJpeg = createSyntheticJpeg().toString('base64');

const fixed = new Date('2026-11-29T10:00:00.000Z');
const approvals = { legal: true, providerContract: true, security: true, operations: true, privacyAndTransfer: true };
const coverage = {
  version: 'test-v1',
  entries: [{
    countryCode: 'NG', productId: 'kyc', status: 'live',
    supportedSubjectTypes: ['person'], assuranceLevels: ['standard'],
    approvedAdapterKeys: ['approved-ng-kyc'], policyVersion: 'ng-kyc-v1',
    effectiveFrom: '2026-01-01T00:00:00.000Z', reviewedAt: '2026-11-01T00:00:00.000Z',
    approvals,
  }],
};
let request;
test.beforeEach(() => {
  request = {
    kind: 'government_id', countryCode: 'NG',
    subject: { reference: 'integrator-customer-reference', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [{ type: 'government_id_front', mediaType: 'application/pdf', data: validPdf }],
  };
});

function setup(verify = async () => ({
  check: 'government_id', outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'],
  checkedAt: '2026-11-29T10:00:01.000Z', source: { provider: 'approved-ng-kyc' },
})) {
  let calls = 0;
  const adapter = {
    adapterKey: 'approved-ng-kyc', countryCodes: ['NG'], productIds: ['kyc'],
    assuranceLevels: ['standard'], status: 'enabled',
    key: 'approved-ng-kyc',
    capabilities: { countryCodes: ['NG'], verificationKinds: ['government_id'] },
    validateEvidence: async () => {},
    verify: async (...args) => { calls += 1; return verify(...args); },
  };
  return { adapter, calls: () => calls };
}

test('submits async-capable adapters using trusted tenant callback configuration and returns accepted only', async () => {
  const { adapter, calls } = setup();
  let submittedContext;
  adapter.submitAsync = async (_request, context) => { submittedContext = context; };
  request.correlationId = 'opaque-customer-attempt-789';
  const tenantCallbackRegistry = {
    'tenant-1': {
      callbackUrl: 'https://hooks.customer.example/events',
      callbackSecret: 'customer-webhook-secret-with-at-least-32-bytes',
      allowedHosts: ['hooks.customer.example'],
    },
  };
  const result = await executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry: coverage, adapters: [adapter], now: () => new Date(fixed),
    asyncCallback: {
      stateEncryptionKey: Buffer.alloc(32, 4),
      mtsCallbackBaseUrl: 'https://mts.example.com',
      allowedMtsCallbackHosts: ['mts.example.com'],
      tenantCallbackRegistry,
      expiresAt: fixed.getTime() + 60_000,
    },
  });
  assert.equal(result.status, 'accepted');
  assert.equal(result.outcome, undefined);
  assert.deepEqual(result.checks, []);
  assert.equal(calls(), 0, 'the synchronous adapter method must not run');
  assert.equal(submittedContext.tenantId, 'tenant-1');
  assert.equal(submittedContext.callback.correlationId, 'opaque-customer-attempt-789');
  assert.equal(submittedContext.callback.tenantCallbackRegistry, tenantCallbackRegistry);
  assert.equal(JSON.stringify(result).includes('approved-ng-kyc'), false);
  assert.equal(JSON.stringify(result).includes('customer-webhook-secret'), false);
});

test('async adapters fail closed when callback configuration or customer correlation is missing', async () => {
  const { adapter, calls } = setup();
  adapter.submitAsync = async () => { throw new Error('must not submit'); };
  request.correlationId = 'opaque-customer-attempt-789';
  await assert.rejects(() => executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry: coverage, adapters: [adapter], now: () => new Date(fixed),
  }), AsyncCallbackUnavailableError);
  assert.equal(calls(), 0);

  request.correlationId = undefined;
  await assert.rejects(() => executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry: coverage, adapters: [adapter], now: () => new Date(fixed),
    asyncCallback: {
      stateEncryptionKey: Buffer.alloc(32, 4),
      mtsCallbackBaseUrl: 'https://mts.example.com',
      allowedMtsCallbackHosts: ['mts.example.com'],
      tenantCallbackRegistry: {},
      expiresAt: fixed.getTime() + 60_000,
    },
  }), VerificationRequestValidationError);
  assert.equal(calls(), 0);
});

test('selects a later approved adapter when the first lacks the requested kind', async () => {
  const first = setup().adapter;
  first.adapterKey = 'first';
  first.key = 'first';
  first.capabilities = { countryCodes: ['NG'], verificationKinds: ['business_registry'] };
  const second = setup().adapter;
  second.adapterKey = 'second';
  second.key = 'second';
  second.capabilities = { countryCodes: ['NG'], verificationKinds: ['government_id'] };
  second.verify = async () => ({
    check: 'government_id', outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'],
    checkedAt: '2026-11-29T10:00:01.000Z', source: { provider: 'second' },
  });
  const registry = structuredClone(coverage);
  registry.entries[0].approvedAdapterKeys = ['first', 'second'];
  const result = await executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry, adapters: [first, second], now: () => new Date(fixed),
  });
  assert.equal(result.checks[0].source.provider, 'metadusk-identity');
});

test('executes one approved verification in memory and returns a normalized result without subject evidence', async () => {
  const submittedEvidence = request.evidence[0].data;
  const { adapter, calls } = setup(async () => ({
    check: 'government_id', outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'],
    checkedAt: '2026-11-29T10:00:01.000Z',
    source: { provider: 'approved-ng-kyc', reference: 'opaque-ref' },
    rawPayload: { nationalId: 'must-not-escape' },
  }));
  const result = await executeStatelessVerification({
    tenantId: 'tenant-from-validated-claims', productId: 'kyc', request,
    registry: coverage, adapters: [adapter], now: () => new Date(fixed),
  });
  assert.equal(calls(), 1);
  assert.equal(result.status, 'completed');
  assert.equal(result.outcome, 'verified');
  assert.equal(result.countryCode, 'NG');
  assert.equal(result.policyVersion, 'ng-kyc-v1');
  assert.equal(result.checks[0].source.provider, 'metadusk-identity');
  assert.equal(JSON.stringify(result).includes('approved-ng-kyc'), false);
  assert.equal('reference' in result.checks[0].source, false);
  assert.equal(JSON.stringify(result).includes('integrator-customer-reference'), false);
  assert.equal(JSON.stringify(result).includes('must-not-escape'), false);
  assert.equal(JSON.stringify(result).includes(submittedEvidence), false);
});

test('fails closed when country/product coverage is not live', async () => {
  const { adapter, calls } = setup();
  await assert.rejects(() => executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry: { version: 'empty-v1', entries: [] }, adapters: [adapter], now: () => new Date(fixed),
  }), CoverageUnavailableError);
  assert.equal(calls(), 0);
});


test('native verification cannot bypass the live country/product approval gate', async () => {
  request.kind = 'face_match';
  request.evidence.push({ type: 'selfie', mediaType: 'image/png', data: validPng });
  let stageCalls = 0;
  const nativeVerificationStages = ['document_detection', 'document_authenticity', 'face_match', 'liveness'].map(key => ({
    key,
    async run() {
      stageCalls += 1;
      return { outcome: 'inconclusive', reasonCodes: ['SOURCE_UNAVAILABLE'] };
    },
  }));
  const { adapter } = setup();
  await assert.rejects(() => executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry: { version: 'empty-v1', entries: [] }, adapters: [adapter],
    nativeVerificationStages, now: () => new Date(fixed),
  }), CoverageUnavailableError);
  assert.equal(stageCalls, 0);
  assert.equal(request.subject.reference, '');
  assert.ok(request.evidence.every(item => item.data === ''));
});

test('production native pipeline requires complete independent engine qualification before invoking stages', async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  request.kind = 'face_match';
  request.evidence.push({ type: 'selfie', mediaType: 'image/jpeg', data: validJpeg });
  let stageCalls = 0;
  const nativeVerificationStages = ['document_detection', 'document_authenticity', 'face_match', 'liveness'].map(key => ({
    key, engineId: key + '-engine', engineVersion: '1.0.0', artifactSha256: 'a'.repeat(64),
    async run() { stageCalls += 1; return { outcome: 'inconclusive', reasonCodes: ['SOURCE_UNAVAILABLE'] }; },
  }));
  const { adapter } = setup();
  try {
    await assert.rejects(() => executeStatelessVerification({
      tenantId: 'tenant-1', productId: 'kyc', request,
      registry: coverage, adapters: [adapter], nativeVerificationStages,
      // Scope metadata alone is not independent qualification evidence.
      nativeEngineQualifications: [], now: () => new Date(fixed),
    }), /four distinct independently qualified stages/);
    assert.equal(stageCalls, 0);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test('native verification inherits the approved country policy version', async () => {
  request.kind = 'face_match';
  request.evidence.push({ type: 'selfie', mediaType: 'image/jpeg', data: validJpeg });
  const nativeVerificationStages = ['document_detection', 'document_authenticity', 'face_match', 'liveness'].map(key => ({
    key,
    async run() { return { outcome: 'inconclusive', reasonCodes: ['SOURCE_UNAVAILABLE'] }; },
  }));
  const { adapter, calls } = setup();
  const result = await executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry: coverage, adapters: [adapter], nativeVerificationStages,
    now: () => new Date(fixed),
  });
  assert.equal(calls(), 0);
  assert.equal(result.countryCode, 'NG');
  assert.equal(result.policyVersion, 'ng-kyc-v1');
  assert.equal(result.outcome, 'inconclusive');
});

test('does not expose provider exceptions or raw provider payloads', async () => {
  const { adapter } = setup(async () => { throw new Error('provider secret and identity payload'); });
  await assert.rejects(() => executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry: coverage, adapters: [adapter], now: () => new Date(fixed),
  }), (error) => error.message === 'The verification provider could not complete this check.' &&
    !error.message.includes('identity payload'));
});

test('requires a validated tenant context and captured consent', async () => {
  const { adapter, calls } = setup();
  await assert.rejects(() => executeStatelessVerification({
    tenantId: '', productId: 'kyc', request, registry: coverage, adapters: [adapter],
    now: () => new Date(fixed),
  }), TypeError);
  await assert.rejects(() => executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc',
    request: { ...request, consent: { ...request.consent, captured: false } },
    registry: coverage, adapters: [adapter], now: () => new Date(fixed),
  }), VerificationRequestValidationError);
  assert.equal(calls(), 0);
});


test('clears subject references and evidence from provider-retained request objects', async () => {
  let retainedRequest;
  const { adapter } = setup(async (providerRequest) => {
    retainedRequest = providerRequest;
    return {
      check: 'government_id', outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'],
      checkedAt: '2026-11-29T10:00:01.000Z', source: { provider: 'approved-ng-kyc' },
    };
  });
  await executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry: coverage, adapters: [adapter], now: () => new Date(fixed),
  });
  assert.ok(retainedRequest);
  assert.equal(retainedRequest.subject.reference, '');
  assert.equal(retainedRequest.evidence[0].data, '');
});

test('clears provider-retained request objects when provider execution fails', async () => {
  let retainedRequest;
  const { adapter } = setup(async (providerRequest) => {
    retainedRequest = providerRequest;
    throw new Error('provider failure');
  });
  await assert.rejects(() => executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'kyc', request,
    registry: coverage, adapters: [adapter], now: () => new Date(fixed),
  }));
  assert.ok(retainedRequest);
  assert.equal(retainedRequest.subject.reference, '');
  assert.equal(retainedRequest.evidence[0].data, '');
});


test('cross-border Travel Rule requires live origin and destination routes on the same adapter', async () => {
  const transactionRequest = {
    kind: 'travel_rule', countryCode: 'NG',
    subject: { reference: 'transaction-ref-01', type: 'transaction' },
    consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [],
    transaction: {
      assetCode: 'USDC', assetType: 'virtual_asset', amount: '1250.50',
      originCountry: 'NG', destinationCountry: 'GH',
      originatorReference: 'originator-ref-01', beneficiaryReference: 'beneficiary-ref-01',
    },
  };
  const entries = ['NG', 'GH'].map(countryCode => ({
    countryCode, productId: 'travel-rule', status: 'live',
    supportedSubjectTypes: ['transaction'], assuranceLevels: ['standard'],
    approvedAdapterKeys: ['approved-cross-border-travel'], policyVersion: countryCode.toLowerCase() + '-travel-v1',
    effectiveFrom: '2026-01-01T00:00:00.000Z', reviewedAt: '2026-11-01T00:00:00.000Z', approvals,
  }));
  const adapter = {
    adapterKey: 'approved-cross-border-travel', countryCodes: ['NG', 'GH'],
    productIds: ['travel-rule'], assuranceLevels: ['standard'], status: 'enabled',
    key: 'approved-cross-border-travel',
    capabilities: { countryCodes: ['NG', 'GH'], verificationKinds: ['travel_rule'] },
    validateEvidence: async () => {},
    async verify() {
      return { check: 'travel_rule', outcome: 'verified', reasonCodes: ['TRAVEL_RULE_DATA_COMPLETE'],
        checkedAt: '2026-11-29T10:00:01.000Z', source: { provider: 'approved-cross-border-travel' } };
    },
  };
  const result = await executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'travel-rule', request: transactionRequest,
    registry: { version: 'cross-border-v1', entries }, adapters: [adapter], now: () => new Date(fixed),
  });
  assert.equal(result.policyVersion, 'ng-travel-v1+gh-travel-v1');
  assert.equal(result.outcome, 'verified');
});

test('cross-border Travel Rule fails closed when destination approval is absent or adapter differs', async () => {
  const transactionRequest = {
    kind: 'travel_rule', countryCode: 'NG',
    subject: { reference: 'transaction-ref-01', type: 'transaction' },
    consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [],
    transaction: {
      assetCode: 'USDC', assetType: 'virtual_asset', amount: '1250.50',
      originCountry: 'NG', destinationCountry: 'GH',
      originatorReference: 'originator-ref-01', beneficiaryReference: 'beneficiary-ref-01',
    },
  };
  const origin = {
    countryCode: 'NG', productId: 'travel-rule', status: 'live',
    supportedSubjectTypes: ['transaction'], assuranceLevels: ['standard'],
    approvedAdapterKeys: ['origin-adapter'], policyVersion: 'ng-v1',
    effectiveFrom: '2026-01-01T00:00:00.000Z', reviewedAt: '2026-11-01T00:00:00.000Z', approvals,
  };
  const adapter = {
    adapterKey: 'origin-adapter', countryCodes: ['NG'], productIds: ['travel-rule'],
    assuranceLevels: ['standard'], status: 'enabled', key: 'origin-adapter',
    capabilities: { countryCodes: ['NG'], verificationKinds: ['travel_rule'] },
    validateEvidence: async () => {},
    async verify() { throw new Error('must not run'); },
  };
  await assert.rejects(() => executeStatelessVerification({
    tenantId: 'tenant-1', productId: 'travel-rule', request: transactionRequest,
    registry: { version: 'origin-only', entries: [origin] }, adapters: [adapter], now: () => new Date(fixed),
  }), CoverageUnavailableError);
});


test('provider execution fails closed when the runtime adapter key differs from the approved route key',async()=>{
 const configured=setup(),registry=structuredClone(coverage);
 configured.adapter.key='unapproved-provider-alias';
 await assert.rejects(executeStatelessVerification({tenantId:'tenant-a',request,productId:'kyc',registry,adapters:[configured.adapter],now:()=>fixed}),CoverageUnavailableError);
 assert.equal(configured.calls(),0);
});
