import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { SmileIdIdTypeRegistry } from './smile-id-id-types.js';
import { createSmileIdBasicKycAdapter } from './smile-id-basic-kyc-adapter.js';
import { ProviderEvidenceValidationError } from './provider-adapter.js';

const now = new Date('2026-12-05T00:00:00.000Z');
const registry = new SmileIdIdTypeRegistry([{
  countryCode: 'NG',
  idTypes: ['NIN'],
  partnerActivationConfirmed: true,
  partnerEvidenceRef: 'partner-ticket-12345',
  partnerConfirmedAt: '2026-12-04T00:00:00.000Z',
  partnerConfirmedBy: 'partner_admin',
}], now);

function createFixture() {
  const keys = generateKeyPairSync('ed25519');
  const resolverRuntime = {
    signing: { requestSigningKey: keys.privateKey },
    tenants: new Map(),
    allowedEndpoints: ['https://resolver.customer.example/v1/mts/source'],
  };
  const transport = { async post() { throw new Error('must not be called'); } };
  const adapter = createSmileIdBasicKycAdapter({
    partnerId: 'synthetic-partner',
    apiKey: 'synthetic-api-key',
    environment: 'sandbox',
  }, registry, resolverRuntime, transport);
  return adapter;
}

test('Basic KYC adapter is disabled unless explicitly enabled in sandbox', () => {
  const adapter = createFixture();
  assert.ok(adapter);
  assert.equal(adapter.status, 'disabled');
  assert.deepEqual(adapter.countryCodes, ['NG']);
});

test('Basic KYC adapter rejects evidence uploads because this route resolves source attributes', async () => {
  const adapter = createFixture();
  assert.ok(adapter);
  await assert.rejects(adapter.validateEvidence({
    kind: 'government_id',
    countryCode: 'NG',
    subject: { type: 'individual', reference: 'subject-opaque-123' },
    consent: { captured: true, capturedAt: now.toISOString(), noticeVersion: 'v1' },
    evidence: [{ type: 'government_id_front', mediaType: 'image/jpeg', data: 'c3ludGhldGlj' }],
  }), ProviderEvidenceValidationError);
});

test('Basic KYC adapter fails closed when the tenant resolver is not registered', async () => {
  const adapter = createFixture();
  assert.ok(adapter);
  await assert.rejects(adapter.verify({
    kind: 'government_id',
    countryCode: 'NG',
    subject: { type: 'individual', reference: 'subject-opaque-123' },
    consent: { captured: true, capturedAt: now.toISOString(), noticeVersion: 'v1' },
    evidence: [],
  }, {
    tenantId: 'tenant-not-configured',
    verificationId: 'verification-synthetic',
    policyVersion: 'test-v1',
    requestedAt: now.toISOString(),
  }));
});
