import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmileIdWebApiAdapter } from './smile-id-webapi-adapter.js';
import { ProviderEvidenceValidationError } from './provider-adapter.js';

const configuration = { partnerId: 'partner-123', apiKey: 'sandbox-test-api-key', environment: 'sandbox' as const };
const validPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
const options = {
  adapterKey: 'internal-smile-webapi',
  countryCodes: ['NG'],
  productIds: ['kyc'],
  assuranceLevels: ['standard'],
  verificationKinds: ['government_id'],
  jobType: 4,
  imageTypeIds: { government_id_front: 0 },
  configuration,
} as const;
const request = {
  kind: 'government_id',
  countryCode: 'NG',
  subject: { reference: 'customer-reference', type: 'individual' },
  consent: { captured: true, capturedAt: '2026-12-04T10:00:00.000Z', noticeVersion: 'notice-v1' },
  evidence: [{ type: 'government_id_front', mediaType: 'image/png', data: validPngBase64 }],
} as const;
const callback = {
  correlationId: 'opaque-customer-attempt-01',
  stateEncryptionKey: Buffer.alloc(32, 9),
  mtsCallbackBaseUrl: 'https://mts.example.com',
  allowedMtsCallbackHosts: ['mts.example.com'],
  tenantCallbackRegistry: {
    'tenant-01': {
      callbackUrl: 'https://hooks.customer.example/events',
      callbackSecret: 'customer-webhook-secret-with-at-least-32-bytes',
      allowedHosts: ['hooks.customer.example'],
    },
  },
  expiresAt: Date.now() + 60_000,
};
const context = {
  tenantId: 'tenant-01',
  verificationId: 'verification-opaque-01',
  policyVersion: 'ng-kyc-v1',
  requestedAt: '2026-12-04T10:00:00.000Z',
  correlationId: callback.correlationId,
  stateEncryptionKey: callback.stateEncryptionKey,
  expiresAt: callback.expiresAt,
  callback: {
    mtsCallbackBaseUrl: callback.mtsCallbackBaseUrl,
    allowedMtsCallbackHosts: callback.allowedMtsCallbackHosts,
    tenantCallbackRegistry: callback.tenantCallbackRegistry,
  },
};

test('constructs sandbox-only adapters disabled by default', () => {
  const adapter = createSmileIdWebApiAdapter(options);
  assert.equal(adapter.status, 'disabled');
  assert.equal(adapter.adapterKey, 'internal-smile-webapi');
  assert.equal(adapter.capabilities.verificationKinds[0], 'government_id');
  assert.throws(() => createSmileIdWebApiAdapter({
    ...options,
    configuration: { ...configuration, environment: 'production' },
  }));
});

test('rejects unsupported image evidence and unmapped evidence categories', async () => {
  const adapter = createSmileIdWebApiAdapter(options);
  await assert.rejects(() => adapter.validateEvidence({
    ...request,
    evidence: [{ type: 'government_id_front', mediaType: 'application/pdf', data: validPngBase64 }],
  }), ProviderEvidenceValidationError);
  await assert.rejects(() => adapter.validateEvidence({
    ...request,
    evidence: [{ type: 'government_id_back', mediaType: 'image/png', data: validPngBase64 }],
  }), ProviderEvidenceValidationError);
  await assert.rejects(() => adapter.validateEvidence({
    ...request,
    evidence: [{ type: 'government_id_front', mediaType: 'image/png', data: 'not-an-image' }],
  }), ProviderEvidenceValidationError);
});

test('submits provider jobs only with the MTS callback URL and clears provider job identifiers', async () => {
  let submittedPayload: Record<string, any> | undefined;
  let uploadCalls = 0;
  const adapter = createSmileIdWebApiAdapter({
    ...options,
    fetcher: async (_input, init) => {
      if (init?.method === 'POST') {
        submittedPayload = JSON.parse(String(init.body));
        return new Response(JSON.stringify({
          upload_url: 'https://smile-uploads-test.s3.us-west-2.amazonaws.com/path/archive.zip?signature=temporary',
          smile_job_id: '0000000123',
          code: '2202',
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      uploadCalls += 1;
      return new Response(null, { status: 200 });
    },
  });
  await adapter.validateEvidence(request);
  await adapter.submitAsync!(request, context);
  assert.equal(uploadCalls, 1);
  assert.ok(submittedPayload);
  const payload = submittedPayload as Record<string, any>;
  assert.match(payload.callback_url, /^https:\/\/mts\.example\.com\/internal\/callbacks\//);
  assert.equal(payload.callback_url.includes('customer.example'), false);
  assert.equal(JSON.stringify(payload).includes('customer-webhook-secret'), false);
  assert.equal(payload.partner_params.customer_correlation_id, 'opaque-customer-attempt-01');
});

test('rejects unknown tenant callback registrations before making provider network calls', async () => {
  let calls = 0;
  const adapter = createSmileIdWebApiAdapter({
    ...options,
    fetcher: async () => { calls += 1; return new Response(null, { status: 500 }); },
  });
  await assert.rejects(() => adapter.submitAsync!(request, {
    ...context,
    callback: { ...callback, tenantCallbackRegistry: {} },
  }));
  assert.equal(calls, 0);
});
