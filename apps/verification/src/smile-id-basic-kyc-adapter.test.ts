import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import test from 'node:test';
import { SmileIdIdTypeRegistry } from './smile-id-id-types.js';
import { createSmileIdBasicKycAdapter, SMILE_ID_BASIC_KYC_ADAPTER_KEY } from './smile-id-basic-kyc-adapter.js';
import { ProviderEvidenceValidationError } from './provider-adapter.js';
import { createSmileIdSignature } from './smile-id-auth.js';
import type { CustomerSourceResolverTransport } from './customer-source-resolver.js';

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


function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const record = value as Record<string, unknown>;
  return '{' + Object.keys(record).sort().map(key =>
    JSON.stringify(key) + ':' + canonicalJson(record[key])).join(',') + '}';
}

test('runs an end-to-end synthetic customer resolution and Smile ID Basic KYC check', async () => {
  const requestKeys = generateKeyPairSync('ed25519');
  const responseKeys = generateKeyPairSync('ed25519');
  const configuration = {
    partnerId: 'synthetic-partner',
    apiKey: 'synthetic-api-key',
    environment: 'sandbox' as const,
  };
  const resolverTenant = {
    tenantId: 'tenant-test',
    endpoint: 'https://resolver.customer.example/v1/mts/source',
    responseVerificationKey: responseKeys.publicKey,
  };
  const resolverRuntime = {
    signing: { requestSigningKey: requestKeys.privateKey },
    tenants: new Map([[resolverTenant.tenantId, resolverTenant]]),
    allowedEndpoints: [resolverTenant.endpoint],
  };
  let providerRequest: Record<string, unknown> | undefined;
  const resolverTransport: CustomerSourceResolverTransport = {
    async post(_url, body) {
      const envelope = JSON.parse(Buffer.from(body).toString('utf8')) as {
        payload: Record<string, unknown>;
        signature: string;
      };
      assert.equal(verify(null, Buffer.from(canonicalJson(envelope.payload)), requestKeys.publicKey,
        Buffer.from(envelope.signature, 'base64url')), true);
      const challenge = envelope.payload;
      const payload = {
        version: 1,
        challengeId: challenge.challengeId,
        tenantId: challenge.tenantId,
        subjectReference: challenge.subjectReference,
        productId: 'kyc',
        countryCode: 'NG',
        consentNoticeVersion: challenge.consentNoticeVersion,
        expiresAt: challenge.expiresAt,
        attributes: { countryCode: 'NG', idType: 'NIN', idNumber: 'SYNTHETIC-0001' },
      };
      const signature = sign(null, Buffer.from(canonicalJson(payload)), responseKeys.privateKey).toString('base64url');
      return new Response(JSON.stringify({ payload, signature }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  };
  const fetcher: typeof fetch = async (_input, init) => {
    providerRequest = JSON.parse(String(init?.body)) as Record<string, unknown>;
    const timestamp = new Date().toISOString();
    const signature = createSmileIdSignature(configuration, timestamp).signature;
    return new Response(JSON.stringify({
      timestamp,
      signature,
      PartnerParams: providerRequest.partner_params,
      ResultCode: '1012',
      Actions: { Verify_ID_Number: 'Verified' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const adapter = createSmileIdBasicKycAdapter(configuration, registry, resolverRuntime,
    resolverTransport, { enabled: true, fetcher });
  assert.ok(adapter);
  assert.equal(adapter.status, 'enabled');
  const result = await adapter.verify({
    kind: 'government_id',
    countryCode: 'NG',
    subject: { type: 'individual', reference: 'customer-subject-opaque-123' },
    consent: { captured: true, capturedAt: new Date(Date.now() - 1_000).toISOString(), noticeVersion: 'v1' },
    evidence: [],
  }, {
    tenantId: 'tenant-test',
    verificationId: 'verification-synthetic',
    policyVersion: 'test-v1',
    requestedAt: new Date().toISOString(),
  });
  assert.equal((providerRequest as Record<string, unknown>).id_number, 'SYNTHETIC-0001');
  assert.deepEqual(result, {
    check: 'government_id',
    outcome: 'verified',
    reasonCodes: ['IDENTITY_MATCH'],
    checkedAt: result.checkedAt,
    source: { provider: SMILE_ID_BASIC_KYC_ADAPTER_KEY },
  });
  assert.equal(JSON.stringify(result).includes('SYNTHETIC-0001'), false);
  assert.equal('jobId' in result, false);
  assert.equal('userId' in result, false);
  assert.equal('resultCode' in result, false);
});
