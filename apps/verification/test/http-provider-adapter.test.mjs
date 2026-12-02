import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpProviderAdapter } from '../dist/http-provider-adapter.js';
import { ProviderExecutionError, executeProviderCheck } from '../dist/provider-execution.js';

const endpoint = 'https://api.provider.example/v1/identity';
const request = {
  kind: 'government_id',
  countryCode: 'NG',
  subject: { reference: 'synthetic-subject', type: 'individual' },
  consent: { captured: true, capturedAt: '2026-11-30T10:00:00.000Z', noticeVersion: 'test-v1' },
  evidence: [],
};
const context = {
  tenantId: 'synthetic-tenant',
  verificationId: 'synthetic-verification',
  policyVersion: 'test-policy',
  requestedAt: '2026-11-30T10:00:00.000Z',
};

function response(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function options(overrides = {}) {
  return {
    key: 'synthetic-provider',
    capabilities: { countryCodes: ['NG'], verificationKinds: ['government_id'] },
    endpoint,
    allowedHosts: ['api.provider.example'],
    fetcher: async () => response({ outcome: 'verified' }),
    validateEvidence: async () => {},
    encodeRequest: async () => new TextEncoder().encode('synthetic-provider-request'),
    mapResponse: payload => ({
      check: 'government_id',
      outcome: payload.outcome,
      reasonCodes: ['DOCUMENT_VALID'],
      checkedAt: '2026-11-30T10:00:01.000Z',
      source: { provider: 'synthetic-provider' },
    }),
    ...overrides,
  };
}

test('composes validation, encoding, fixed transport and normalized response mapping', async () => {
  const calls = [];
  const adapter = createHttpProviderAdapter(options({
    validateEvidence: async () => { calls.push('validate'); },
    encodeRequest: async () => { calls.push('encode'); return new TextEncoder().encode('synthetic'); },
    fetcher: async (url, init) => {
      calls.push('http');
      assert.equal(String(url), endpoint);
      assert.equal(init.method, 'POST');
      assert.equal(init.redirect, 'manual');
      return response({ outcome: 'verified', rawIdentity: 'must-not-escape' });
    },
    mapResponse: payload => {
      calls.push('map');
      assert.equal(payload.rawIdentity, 'must-not-escape');
      return {
        check: 'government_id', outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'],
        checkedAt: '2026-11-30T10:00:01.000Z', source: { provider: 'synthetic-provider' },
      };
    },
  }));
  const result = await executeProviderCheck(adapter, request, context);
  assert.deepEqual(calls, ['validate', 'encode', 'http', 'map']);
  assert.deepEqual(result, {
    check: 'government_id', outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'],
    checkedAt: '2026-11-30T10:00:01.000Z', source: { provider: 'synthetic-provider' },
  });
});

test('scrubs encoded request bytes and provider payload after mapping', async () => {
  const encoded = new TextEncoder().encode('private-request-bytes');
  const providerPayload = {
    outcome: 'verified',
    rawIdentity: 'synthetic-national-identifier',
    nested: { providerToken: 'synthetic-provider-token' },
    binary: new Uint8Array([1, 2, 3]),
  };
  const adapter = createHttpProviderAdapter(options({
    encodeRequest: async () => encoded,
    fetcher: async () => response(providerPayload),
    mapResponse: payload => {
      // Fetch JSON is parsed into a fresh object; this callback validates the
      // payload is present and returns only the normalized result.
      assert.equal(payload.outcome, 'verified');
      return {
        check: 'government_id', outcome: 'verified', reasonCodes: [],
        checkedAt: '2026-11-30T10:00:01.000Z', source: { provider: 'synthetic-provider' },
      };
    },
  }));
  await adapter.verify(request, context);
  assert.deepEqual([...encoded], Array(encoded.length).fill(0));
  assert.equal(providerPayload.rawIdentity, 'synthetic-national-identifier');
  // JSON transport creates the raw provider object internally; its mapper
  // receives that exact object and it must be scrubbed after mapping.
  let retained;
  const retainingAdapter = createHttpProviderAdapter(options({
    fetcher: async () => response({ outcome: 'verified', raw: 'response-canary' }),
    mapResponse: payload => {
      retained = payload;
      return {
        check: 'government_id', outcome: 'verified', reasonCodes: [],
        checkedAt: '2026-11-30T10:00:01.000Z', source: { provider: 'synthetic-provider' },
      };
    },
  }));
  await retainingAdapter.verify(request, context);
  assert.equal(retained.raw, '');
});

test('does not call provider when evidence validation rejects', async () => {
  let calls = 0;
  const adapter = createHttpProviderAdapter(options({
    validateEvidence: async () => { throw new Error('synthetic malformed document'); },
    fetcher: async () => { calls += 1; return response({ outcome: 'verified' }); },
  }));
  await assert.rejects(executeProviderCheck(adapter, request, context), ProviderExecutionError);
  assert.equal(calls, 0);
});

test('normalizes transport and mapper failures through the provider executor', async () => {
  const adapter = createHttpProviderAdapter(options({
    fetcher: async () => { throw new Error('synthetic-provider-secret'); },
  }));
  await assert.rejects(
    executeProviderCheck(adapter, request, context),
    error => error instanceof ProviderExecutionError && !error.message.includes('synthetic-provider-secret'),
  );
});

test('requires fixed endpoint and non-empty capability declarations', () => {
  assert.throws(() => createHttpProviderAdapter(options({ endpoint: 'http://api.provider.example/v1' })), TypeError);
  assert.throws(() => createHttpProviderAdapter(options({
    capabilities: { countryCodes: [], verificationKinds: ['government_id'] },
  })), TypeError);
});

test('propagates cancellation through request encoding and stops before auth or network', async () => {
  const controller = new AbortController();
  const encoded = new TextEncoder().encode('synthetic-cancelled-request');
  let encoderSignal;
  let headerCalls = 0;
  let networkCalls = 0;
  const adapter = createHttpProviderAdapter(options({
    encodeRequest: async (_request, _context, signal) => {
      encoderSignal = signal;
      controller.abort();
      return encoded;
    },
    getHeaders: async () => { headerCalls += 1; return { authorization: 'Bearer synthetic' }; },
    fetcher: async () => { networkCalls += 1; return response({ outcome: 'verified' }); },
  }));

  await assert.rejects(
    executeProviderCheck(adapter, request, context, 10_000, controller.signal),
    error => error.name === 'OperationAbortedError',
  );
  assert.ok(encoderSignal instanceof AbortSignal);
  assert.equal(encoderSignal.aborted, true);
  assert.equal(headerCalls, 0);
  assert.equal(networkCalls, 0);
  assert.deepEqual([...encoded], Array(encoded.length).fill(0));
});

test('propagates cancellation through authentication-header resolution and stops before network', async () => {
  const controller = new AbortController();
  const encoded = new TextEncoder().encode('synthetic-auth-cancelled-request');
  let headerSignal;
  let authHeaders;
  let networkCalls = 0;
  const adapter = createHttpProviderAdapter(options({
    encodeRequest: async () => encoded,
    getHeaders: async signal => {
      headerSignal = signal;
      controller.abort();
      authHeaders = { authorization: 'Bearer synthetic' };
      return authHeaders;
    },
    fetcher: async () => { networkCalls += 1; return response({ outcome: 'verified' }); },
  }));

  await assert.rejects(
    executeProviderCheck(adapter, request, context, 10_000, controller.signal),
    error => error.name === 'OperationAbortedError',
  );
  assert.ok(headerSignal instanceof AbortSignal);
  assert.equal(headerSignal.aborted, true);
  assert.equal(networkCalls, 0);
  assert.equal(authHeaders.authorization, '');
  assert.deepEqual([...encoded], Array(encoded.length).fill(0));
});

test('scrubs provider authentication header objects after a successful request', async () => {
  const authHeaders = { authorization: 'Bearer synthetic-provider-secret' };
  const adapter = createHttpProviderAdapter(options({
    getHeaders: async () => authHeaders,
    fetcher: async () => response({ outcome: 'verified' }),
  }));
  await adapter.verify(request, context);
  assert.equal(authHeaders.authorization, '');
});
