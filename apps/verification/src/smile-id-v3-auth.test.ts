import test from 'node:test';
import assert from 'node:assert/strict';
import { mintSmileIdV3SandboxToken, buildSmileIdV3RequestHeaders, SmileIdV3AuthenticationError } from './smile-id-v3-auth.js';

const configuration = {
  partnerId: '9691',
  apiKey: 'synthetic-test-key',
  environment: 'sandbox' as const,
};
const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiI5NjkxIn0', 'c2lnbmF0dXJl'].join('.');

test('mints a V3 token using the documented lowercase sandbox headers and no body', async () => {
  let requestedUrl = '';
  let request: RequestInit | undefined;
  const token = await mintSmileIdV3SandboxToken(configuration, {
    fetcher: async (input, init) => {
      requestedUrl = String(input);
      request = init;
      return new Response(JSON.stringify({ token: jwt }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(token, jwt);
  assert.equal(requestedUrl, 'https://testapi.smileidentity.com/v3/token');
  assert.equal(request?.method, 'POST');
  assert.equal(request?.redirect, 'error');
  assert.equal(request?.cache, 'no-store');
  assert.equal(request?.body, undefined);
  const headers = request?.headers as Record<string, string>;
  assert.equal(headers['smileid-partner-id'], '9691');
  assert.equal(headers['smileid-api-key'], 'synthetic-test-key');
  assert.equal(headers['accept'], 'application/json');
  assert.equal(headers['SmileID-Token'], undefined);
});

test('fails closed before network access outside sandbox or with malformed partner metadata', async () => {
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    return new Response(JSON.stringify({ token: jwt }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
  await assert.rejects(
    mintSmileIdV3SandboxToken({ ...configuration, environment: 'production' }, { fetcher }),
    SmileIdV3AuthenticationError,
  );
  await assert.rejects(
    mintSmileIdV3SandboxToken({ ...configuration, partnerId: '09691' }, { fetcher }),
    SmileIdV3AuthenticationError,
  );
  await assert.rejects(
    mintSmileIdV3SandboxToken({ ...configuration, apiKey: ' bad ' }, { fetcher }),
    SmileIdV3AuthenticationError,
  );
  assert.equal(calls, 0);
});

test('rejects non-success, non-JSON, malformed and non-JWT token responses', async () => {
  const cases = [
    new Response('denied', { status: 401 }),
    new Response('{}', { status: 200, headers: { 'content-type': 'text/plain' } }),
    new Response('{', { status: 200, headers: { 'content-type': 'application/json' } }),
    new Response(JSON.stringify({ token: 'not-a-jwt' }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
    new Response(JSON.stringify({ access_token: jwt }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
  ];
  for (const response of cases) {
    await assert.rejects(
      mintSmileIdV3SandboxToken(configuration, { fetcher: async () => response }),
      SmileIdV3AuthenticationError,
    );
  }
});

test('enforces declared and streamed response size limits', async () => {
  const declared = new Response(JSON.stringify({ token: jwt }), {
    status: 200,
    headers: { 'content-type': 'application/json', 'content-length': '999999' },
  });
  await assert.rejects(
    mintSmileIdV3SandboxToken(configuration, { fetcher: async () => declared }),
    SmileIdV3AuthenticationError,
  );

  const streamed = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(10 * 1024));
      controller.enqueue(new Uint8Array(10 * 1024));
      controller.close();
    },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  await assert.rejects(
    mintSmileIdV3SandboxToken(configuration, { fetcher: async () => streamed }),
    SmileIdV3AuthenticationError,
  );
});

test('does not expose provider, credential, or transport error details', async () => {
  await assert.rejects(
    mintSmileIdV3SandboxToken(configuration, {
      fetcher: async () => { throw new Error('synthetic-test-key leaked transport detail'); },
    }),
    (error: unknown) => error instanceof SmileIdV3AuthenticationError &&
      !error.message.includes('synthetic-test-key') &&
      !error.message.includes('transport detail'),
  );
});


test('builds V3 resource headers with the short-lived token and partner identity', () => {
  const headers = buildSmileIdV3RequestHeaders(configuration, jwt);
  assert.deepEqual(headers, {
    'SmileID-Partner-ID': '9691',
    'SmileID-Token': jwt,
    accept: 'application/json',
  });
  assert.throws(
    () => buildSmileIdV3RequestHeaders({ ...configuration, environment: 'production' }, jwt),
    SmileIdV3AuthenticationError,
  );
  assert.throws(
    () => buildSmileIdV3RequestHeaders(configuration, 'not-a-jwt'),
    SmileIdV3AuthenticationError,
  );
});
