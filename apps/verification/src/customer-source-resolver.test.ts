import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import test from 'node:test';
import type { CreateVerificationRequest } from './contracts.js';
import { CustomerSourceResolutionError, resolveCustomerBasicKycSource, type CustomerSourceResolverTransport } from './customer-source-resolver.js';

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const record = value as Record<string, unknown>;
  return '{' + Object.keys(record).sort().map(key =>
    JSON.stringify(key) + ':' + canonicalJson(record[key])).join(',') + '}';
}

const request: CreateVerificationRequest = {
  kind: 'government_id',
  countryCode: 'NG',
  subject: { type: 'individual', reference: 'customer-subject-opaque-123' },
  consent: { captured: true, capturedAt: '2026-12-05T10:00:00.000Z', noticeVersion: 'v1' },
  evidence: [],
};

function fixture(overrides: Record<string, unknown> = {}) {
  const requestKeys = generateKeyPairSync('ed25519');
  const responseKeys = generateKeyPairSync('ed25519');
  let capturedRequest: Record<string, unknown> | undefined;
  const transport: CustomerSourceResolverTransport = {
    async post(url, body) {
      assert.equal(url.toString(), 'https://resolver.customer.example/v1/mts/source');
      capturedRequest = JSON.parse(Buffer.from(body).toString('utf8')) as Record<string, unknown>;
      const challenge = capturedRequest.payload as Record<string, unknown>;
      assert.equal(verify(null, Buffer.from(canonicalJson(challenge)), requestKeys.publicKey, Buffer.from(String(capturedRequest.signature), 'base64url')), true);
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
        ...overrides,
      };
      const envelope = {
        payload,
        signature: sign(null, Buffer.from(canonicalJson(payload)), responseKeys.privateKey).toString('base64url'),
      };
      return new Response(JSON.stringify(envelope), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  };
  return {
    requestKeys,
    responseKeys,
    transport,
    get capturedRequest() { return capturedRequest; },
    tenant: {
      tenantId: 'tenant-test',
      endpoint: 'https://resolver.customer.example/v1/mts/source',
      responseVerificationKey: responseKeys.publicKey,
    },
  };
}

test('resolves only the allowlisted Basic KYC attributes through a signed challenge', async () => {
  const f = fixture();
  const result = await resolveCustomerBasicKycSource(request, f.tenant,
    { requestSigningKey: f.requestKeys.privateKey }, f.transport,
    { audience: 'metadusk-mts-test', now: () => new Date('2026-12-05T10:00:01.000Z') });
  assert.deepEqual(result, { countryCode: 'NG', idType: 'NIN', idNumber: 'SYNTHETIC-0001' });
  assert.equal((f.capturedRequest?.payload as Record<string, unknown>).tenantId, 'tenant-test');
  assert.deepEqual((f.capturedRequest?.payload as Record<string, unknown>).requestedAttributes,
    ['countryCode', 'idType', 'idNumber']);
});

test('rejects a response bound to another subject', async () => {
  const f = fixture({ subjectReference: 'another-subject' });
  await assert.rejects(
    resolveCustomerBasicKycSource(request, f.tenant,
      { requestSigningKey: f.requestKeys.privateKey }, f.transport,
      { audience: 'metadusk-mts-test', now: () => new Date('2026-12-05T10:00:01.000Z') }),
    CustomerSourceResolutionError,
  );
});

test('rejects unapproved endpoint forms before network access', async () => {
  const f = fixture();
  let called = false;
  const transport = { async post() { called = true; throw new Error('unexpected'); } };
  await assert.rejects(
    resolveCustomerBasicKycSource(request, { ...f.tenant, endpoint: 'https://127.0.0.1/private' },
      { requestSigningKey: f.requestKeys.privateKey }, transport,
      { audience: 'metadusk-mts-test' }),
    CustomerSourceResolutionError,
  );
  assert.equal(called, false);
});

test('rejects a response with extra source attributes', async () => {
  const f = fixture();
  const transport: CustomerSourceResolverTransport = {
    async post(_url, body) {
      const envelope = JSON.parse(Buffer.from(body).toString('utf8')) as { payload: Record<string, unknown> };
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
        attributes: { countryCode: 'NG', idType: 'NIN', idNumber: 'SYNTHETIC-0001', fullProfile: 'must-not-pass' },
      };
      return new Response(JSON.stringify({ payload, signature: sign(null, Buffer.from(JSON.stringify(payload)), f.responseKeys.privateKey).toString('base64url') }),
        { status: 200, headers: { 'content-type': 'application/json' } });
    },
  };
  await assert.rejects(
    resolveCustomerBasicKycSource(request, f.tenant,
      { requestSigningKey: f.requestKeys.privateKey }, transport,
      { audience: 'metadusk-mts-test', now: () => new Date('2026-12-05T10:00:01.000Z') }),
    CustomerSourceResolutionError,
  );
});

test('rejects duplicate JSON keys in the signed resolver response', async () => {
  const f = fixture();
  const transport: CustomerSourceResolverTransport = {
    async post(_url, body) {
      const envelope = JSON.parse(Buffer.from(body).toString('utf8')) as { payload: Record<string, unknown> };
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
      const signature = sign(null, Buffer.from(JSON.stringify(payload)), f.responseKeys.privateKey).toString('base64url');
      const json = JSON.stringify({ payload, signature }).replace(
        '"idNumber":"SYNTHETIC-0001"',
        '"idNumber":"SYNTHETIC-0001","idNumber":"SYNTHETIC-0002"',
      );
      return new Response(json, { status: 200, headers: { 'content-type': 'application/json' } });
    },
  };
  await assert.rejects(
    resolveCustomerBasicKycSource(request, f.tenant,
      { requestSigningKey: f.requestKeys.privateKey }, transport,
      { audience: 'metadusk-mts-test', now: () => new Date('2026-12-05T10:00:01.000Z') }),
    CustomerSourceResolutionError,
  );
});
