import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProviderHttpTransport,
  ProviderTransportError,
} from '../dist/provider-http-transport.js';

const endpoint = 'https://api.provider.example/v1/check';
const allowedHosts = ['api.provider.example'];
const bytes = new TextEncoder().encode('synthetic-evidence-payload');

function response(body, status = 200, headers = { 'content-type': 'application/json' }) {
  return new Response(body, { status, headers });
}

test('posts once to the fixed HTTPS endpoint and returns parsed JSON', async () => {
  const calls = [];
  let authorizationAtSend;
  const transport = createProviderHttpTransport({
    endpoint,
    allowedHosts,
    fetcher: async (url, init) => {
      calls.push({ url: String(url), init });
      authorizationAtSend = init.headers.get('authorization');
      return response(JSON.stringify({ result: 'synthetic-ok' }));
    },
  });

  const result = await transport.post({
    body: bytes,
    contentType: 'application/octet-stream',
    headers: { authorization: 'Bearer synthetic-test-token' },
  });

  assert.deepEqual(result, { result: 'synthetic-ok' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, endpoint);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.redirect, 'manual');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.referrerPolicy, 'no-referrer');
  assert.equal(authorizationAtSend, 'Bearer synthetic-test-token');
  assert.equal(calls[0].init.headers.get('authorization'), '');
  assert.equal(calls[0].init.headers.get('content-type'), '');
  assert.equal(calls[0].init.headers.get('accept'), '');
});

test('requires HTTPS and an exact host allowlist at construction', () => {
  for (const options of [
    { endpoint: 'http://api.provider.example/v1/check', allowedHosts },
    { endpoint: 'https://unapproved.example/v1/check', allowedHosts },
    { endpoint: 'https://user:password@api.provider.example/v1/check', allowedHosts },
    { endpoint: 'https://api.provider.example/v1/check?redirect=https://evil.example', allowedHosts },
    { endpoint: 'https://api.provider.example/v1/check#fragment', allowedHosts },
    { endpoint, allowedHosts: ['*.provider.example'] },
    { endpoint, allowedHosts: ['API.PROVIDER.EXAMPLE'] },
  ]) {
    assert.throws(() => createProviderHttpTransport(options), TypeError);
  }
});

test('does not send empty, oversized, malformed or already-aborted requests', async () => {
  let calls = 0;
  const transport = createProviderHttpTransport({
    endpoint, allowedHosts, maxRequestBytes: 8,
    fetcher: async () => { calls += 1; return response('{}'); },
  });
  await assert.rejects(transport.post({ body: new Uint8Array(), contentType: 'application/json' }), ProviderTransportError);
  await assert.rejects(transport.post({ body: new Uint8Array(9), contentType: 'application/json' }), ProviderTransportError);
  await assert.rejects(transport.post({ body: bytes, contentType: 'invalid content type' }), ProviderTransportError);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(transport.post({ body: bytes, contentType: 'application/json', signal: controller.signal }), ProviderTransportError);
  assert.equal(calls, 0);
});

test('rejects unsafe authentication headers without making a request', async () => {
  let calls = 0;
  const transport = createProviderHttpTransport({
    endpoint, allowedHosts,
    fetcher: async () => { calls += 1; return response('{}'); },
  });
  await assert.rejects(
    transport.post({
      body: bytes, contentType: 'application/json',
      headers: { authorization: 'Bearer safe\r\nX-Injected: yes' },
    }),
    TypeError,
  );
  await assert.rejects(
    transport.post({
      body: bytes, contentType: 'application/json',
      headers: { host: 'evil.example' },
    }),
    TypeError,
  );
  assert.equal(calls, 0);
});

test('rejects redirects and all non-success HTTP responses without following them', async () => {
  for (const status of [301, 302, 307, 308, 400, 401, 429, 500]) {
    let calls = 0;
    const transport = createProviderHttpTransport({
      endpoint, allowedHosts,
      fetcher: async (_url, init) => {
        calls += 1;
        assert.equal(init.redirect, 'manual');
        return response(JSON.stringify({ message: 'sensitive provider error' }), status, {
          'content-type': 'application/json',
          location: 'https://unapproved.example/redirect',
        });
      },
    });
    await assert.rejects(
      transport.post({ body: bytes, contentType: 'application/json' }),
      error => error instanceof ProviderTransportError && !error.message.includes('sensitive'),
    );
    assert.equal(calls, 1);
  }
});

test('rejects non-JSON, malformed JSON and empty responses', async () => {
  const bodies = [
    response('<html>provider error</html>', 200, { 'content-type': 'text/html' }),
    response('{not-json', 200, { 'content-type': 'application/json' }),
    new Response(null, { status: 200, headers: { 'content-type': 'application/json' } }),
  ];
  for (const body of bodies) {
    const transport = createProviderHttpTransport({
      endpoint, allowedHosts, fetcher: async () => body,
    });
    await assert.rejects(
      transport.post({ body: bytes, contentType: 'application/json' }),
      ProviderTransportError,
    );
  }
});

test('bounds streamed response bytes and cancels an oversized response', async () => {
  let cancelled = false;
  const oversized = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(6));
      controller.enqueue(new Uint8Array(6));
    },
    cancel() { cancelled = true; },
  });
  const transport = createProviderHttpTransport({
    endpoint, allowedHosts, maxResponseBytes: 8,
    fetcher: async () => new Response(oversized, { status: 200, headers: { 'content-type': 'application/json' } }),
  });
  await assert.rejects(
    transport.post({ body: bytes, contentType: 'application/json' }),
    ProviderTransportError,
  );
  assert.equal(cancelled, true);
});

test('replaces network and response-stream failures with a generic transport error', async () => {
  const networkFailure = createProviderHttpTransport({
    endpoint, allowedHosts,
    fetcher: async () => { throw new Error('provider-secret and identity payload'); },
  });
  await assert.rejects(
    networkFailure.post({ body: bytes, contentType: 'application/json' }),
    error => error instanceof ProviderTransportError && !error.message.includes('provider-secret'),
  );

  const streamFailure = new ReadableStream({
    start(controller) { controller.error(new Error('raw provider body secret')); },
  });
  const malformedStream = createProviderHttpTransport({
    endpoint, allowedHosts,
    fetcher: async () => new Response(streamFailure, { status: 200, headers: { 'content-type': 'application/json' } }),
  });
  await assert.rejects(
    malformedStream.post({ body: bytes, contentType: 'application/json' }),
    error => error instanceof ProviderTransportError && !error.message.includes('raw provider body'),
  );
});

test('rejects invalid configured byte limits', () => {
  for (const value of [0, -1, 1.5, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => createProviderHttpTransport({
      endpoint, allowedHosts, maxResponseBytes: value,
    }), TypeError);
  }
});

test('cancels a response stream when its declared content length exceeds the limit', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{}')); },
    cancel() { cancelled = true; },
  });
  const transport = createProviderHttpTransport({
    endpoint, allowedHosts, maxResponseBytes: 4,
    fetcher: async () => new Response(body, {
      status: 200,
      headers: { 'content-type': 'application/json', 'content-length': '100' },
    }),
  });
  await assert.rejects(
    transport.post({ body: bytes, contentType: 'application/json' }),
    ProviderTransportError,
  );
  assert.equal(cancelled, true);
});

test('scrubs provider authentication headers when the network request fails', async () => {
  let capturedHeaders;
  const transport = createProviderHttpTransport({
    endpoint, allowedHosts,
    fetcher: async (_url, init) => {
      capturedHeaders = init.headers;
      throw new Error('synthetic network failure');
    },
  });
  await assert.rejects(
    transport.post({
      body: bytes,
      contentType: 'application/json',
      headers: { authorization: 'Bearer synthetic-secret-token' },
    }),
    ProviderTransportError,
  );
  assert.equal(capturedHeaders.get('authorization'), '');
  assert.equal(capturedHeaders.get('content-type'), '');
  assert.equal(capturedHeaders.get('accept'), '');
});
