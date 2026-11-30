import test from 'node:test';
import assert from 'node:assert/strict';
import { MetaduskIdentityClient, MetaduskIdentityError } from '../dist/index.js';

const token = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJzdmMifQ.signature-placeholder-1234567890';

test('fetches products with a short-lived server-side bearer token and no-store cache', async () => {
  let calls = 0;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: async () => { calls += 1; return token; },
    fetcher: async (url, init) => {
      assert.equal(url.href, 'https://identity.example.test/v1/products');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${token}`);
      assert.equal(init.cache, 'no-store');
      assert.equal(init.redirect, 'error');
      return Response.json({ products: [{ id: 'kyc', name: 'KYC', description: 'Individual identity', versions: [] }] });
    },
  });
  const products = await client.listProducts();
  assert.equal(products[0].id, 'kyc');
  assert.equal(calls, 1);
});

test('gets versions and submits verification requests without retrying or storing credentials', async () => {
  let tokenCalls = 0;
  let requestBody;
  let requestMethod;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test/',
    getAccessToken: () => { tokenCalls += 1; return token; },
    fetcher: async (url, init) => {
      if (url.pathname.endsWith('/versions')) return Response.json({ versions: [{ version: '1.0.0', status: 'catalogue' }] });
      requestMethod = init.method;
      requestBody = JSON.parse(init.body);
      return Response.json({ verification: { id: 'ephemeral-1', status: 'completed', outcome: 'verified' } });
    },
  });
  const versions = await client.getProductVersions('kyc');
  assert.equal(versions[0].version, '1.0.0');
  const result = await client.createVerification('kyc', {
    kind: 'government_id', countryCode: 'NG',
    subject: { reference: 'customer-ref', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [{ type: 'government_id_front', mediaType: 'image/jpeg', data: 'aGVsbG8=' }],
  });
  assert.equal(result.id, 'ephemeral-1');
  assert.equal(requestMethod, 'POST');
  assert.equal(requestBody.evidence[0].data, 'aGVsbG8=');
  assert.equal(tokenCalls, 2);
});

test('maps safe API errors without exposing request or token details', async () => {
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async () => Response.json({
      error: { code: 'coverage_unavailable', message: 'The requested verification capability is not currently available.', requestId: 'req-1' },
    }, { status: 422 }),
  });
  await assert.rejects(() => client.listProducts(), (error) =>
    error instanceof MetaduskIdentityError &&
    error.status === 422 && error.code === 'coverage_unavailable' &&
    error.requestId === 'req-1' && !error.message.includes(token));
});

test('rejects unsafe service URLs, invalid product IDs and malformed access tokens', async () => {
  assert.throws(() => new MetaduskIdentityClient({ baseUrl: 'http://identity.example.test', getAccessToken: () => token }));
  assert.throws(() => new MetaduskIdentityClient({ baseUrl: 'https://user:pass@identity.example.test', getAccessToken: () => token }));
  const client = new MetaduskIdentityClient({ baseUrl: 'https://identity.example.test', getAccessToken: () => 'short' });
  await assert.rejects(() => client.getProductVersions('../kyc'), TypeError);
  await assert.rejects(() => client.listProducts(), TypeError);
  const malformed = new MetaduskIdentityClient({ baseUrl: 'https://identity.example.test', getAccessToken: () => 'x'.repeat(64) });
  await assert.rejects(() => malformed.listProducts(), TypeError);
});

test('does not retry transport failures', async () => {
  let calls = 0;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async () => { calls += 1; throw new Error('network failure'); },
  });
  await assert.rejects(() => client.listProducts(), (error) => error instanceof MetaduskIdentityError && error.code === 'transport_error');
  assert.equal(calls, 1);
});


test('bounds access-token provider wait time and never starts the API request after timeout', async () => {
  let fetchCalls = 0;
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    timeoutMs: 1_000,
    getAccessToken: () => new Promise(() => {}),
    fetcher: async () => { fetchCalls += 1; throw new Error('fetch must not be called'); },
  });
  await assert.rejects(() => client.listProducts(), error =>
    error instanceof MetaduskIdentityError && error.code === 'token_provider_error');
  assert.equal(fetchCalls, 0);
});

test('sanitizes access-token provider exceptions', async () => {
  const secret = 'issuer-secret-canary-8f21';
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: async () => { throw new Error(secret); },
    fetcher: async () => { throw new Error('fetch must not be called'); },
  });
  await assert.rejects(() => client.listProducts(), (error) =>
    error instanceof MetaduskIdentityError &&
    error.code === 'token_provider_error' &&
    !error.message.includes(secret));
});


test('rejects service URL paths and oversized API responses', async () => {
  assert.throws(() => new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test/api',
    getAccessToken: () => token,
  }), TypeError);

  const oversized = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async () => new Response(new Uint8Array(1024 * 1024 + 1), { status: 200 }),
  });
  await assert.rejects(() => oversized.listProducts(), (error) =>
    error instanceof MetaduskIdentityError &&
    error.status === 200 &&
    error.code === 'invalid_response');
});


test('exposes liveness and readiness, including expected 503 not-ready states', async () => {
  const paths = [];
  const client = new MetaduskIdentityClient({
    baseUrl: 'https://identity.example.test',
    getAccessToken: () => token,
    fetcher: async (url) => {
      paths.push(url.pathname);
      if (url.pathname === '/health/live') {
        return Response.json({ status: 'ok', service: 'metadusk-identity', requestId: 'live-1' });
      }
      if (url.pathname === '/health/ready') {
        return Response.json({
          status: 'ready',
          checks: { productCatalogue: 'ok' },
          verificationRuntime: 'disabled',
          requestId: 'ready-1',
        });
      }
      if (url.pathname === '/health/verification-ready') {
        return Response.json({
          status: 'not_ready',
          checks: {
            runtime: 'disabled',
            approvedLiveRoutes: 0,
            releasePolicy: 'blocked_no_persistence',
          },
          requestId: 'verification-ready-1',
        }, { status: 503 });
      }
      throw new Error('Unexpected endpoint');
    },
  });

  assert.equal((await client.getLiveness()).status, 'ok');
  assert.equal((await client.getReadiness()).verificationRuntime, 'disabled');
  const verificationReadiness = await client.getVerificationReadiness();
  assert.equal(verificationReadiness.status, 'not_ready');
  assert.equal(verificationReadiness.checks.approvedLiveRoutes, 0);
  assert.deepEqual(paths, ['/health/live', '/health/ready', '/health/verification-ready']);
});
