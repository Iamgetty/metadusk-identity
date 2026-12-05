import test from 'node:test';
import assert from 'node:assert/strict';
import { mintSmileIdV3Token, mintSmileIdV3SandboxToken, buildSmileIdV3RequestHeaders, SmileIdV3AuthenticationError, verifySmileIdV3ResponseSignature } from './smile-id-v3-auth.js';
import { createSmileIdSignature } from './smile-id-auth.js';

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
  const headers = buildSmileIdV3RequestHeaders(configuration, jwt, { includePartnerIdHeader: true });
  assert.deepEqual(headers, {
    'SmileID-Partner-ID': '9691',
    'SmileID-Token': jwt,
    accept: 'application/json',
  });
  assert.throws(
    () => buildSmileIdV3RequestHeaders({ ...configuration, environment: 'production' }, jwt, { includePartnerIdHeader: true }),
    SmileIdV3AuthenticationError,
  );
  assert.throws(
    () => buildSmileIdV3RequestHeaders(configuration, 'not-a-jwt', { includePartnerIdHeader: true }),
    SmileIdV3AuthenticationError,
  );
});


test('mints a product- and user-scoped token with multipart claims and clears the form', async () => {
  let request: RequestInit | undefined;
  let sentUserId: FormDataEntryValue | null = null;
  let sentProduct: FormDataEntryValue | null = null;
  const token = await mintSmileIdV3SandboxToken(configuration, {
    claims: { product: 'document_verification', userId: 'customer_user_01' },
    fetcher: async (_input, init) => {
      request = init;
      const form = init?.body as FormData;
      sentUserId = form.get('user_id');
      sentProduct = form.get('product');
      return new Response(JSON.stringify({ token: jwt }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(token, jwt);
  assert.equal(sentUserId, 'customer_user_01');
  assert.equal(sentProduct, 'document_verification');
  assert.ok(request?.body instanceof FormData);
  const form = request?.body as FormData;
  assert.equal(form.get('user_id'), null);
  assert.equal(form.get('product'), null);
  const headers = request?.headers as Record<string, string>;
  assert.equal(headers['content-type'], undefined);
});

test('allows product-only token claims and rejects malformed or unbound user claims before network access', async () => {
  let calls = 0;
  let body: BodyInit | null | undefined;
  let sentProduct: FormDataEntryValue | null = null;
  const fetcher = async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    body = init?.body;
    sentProduct = (init?.body as FormData).get('product');
    return new Response(JSON.stringify({ token: jwt }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  await mintSmileIdV3SandboxToken(configuration, {
    claims: { product: 'enhanced_kyc' },
    fetcher,
  });
  assert.ok(body instanceof FormData);
  assert.equal(sentProduct, 'enhanced_kyc');
  assert.equal((body as FormData).get('product'), null);
  assert.equal((body as FormData).get('user_id'), null);

  const callsBeforeInvalid = calls;
  await assert.rejects(
    mintSmileIdV3SandboxToken(configuration, {
      claims: { userId: 'user-without-product' },
      fetcher,
    }),
    SmileIdV3AuthenticationError,
  );
  await assert.rejects(
    mintSmileIdV3SandboxToken(configuration, {
      claims: { product: 'unapproved_product' as never },
      fetcher,
    }),
    SmileIdV3AuthenticationError,
  );
  await assert.rejects(
    mintSmileIdV3SandboxToken(configuration, {
      claims: { product: 'document_verification', userId: ' padded ' },
      fetcher,
    }),
    SmileIdV3AuthenticationError,
  );
  assert.equal(calls, callsBeforeInvalid);
});

test('mints a fresh V3 token for each request instead of reusing a previous token', async () => {
  let calls = 0;
  const tokens = [
    ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'c2lnbmF0dXJl'].join('.'),
    ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIyIn0', 'c2lnbmF0dXJl'].join('.'),
  ];
  const fetcher = async () => {
    const token = tokens[calls++];
    return new Response(JSON.stringify({ token }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const first = await mintSmileIdV3SandboxToken(configuration, { fetcher });
  const second = await mintSmileIdV3SandboxToken(configuration, { fetcher });
  assert.notEqual(first, second);
  assert.equal(calls, 2);
});


test('omits the partner-ID header when the endpoint contract does not require it', () => {
  const headers = buildSmileIdV3RequestHeaders(configuration, jwt, { includePartnerIdHeader: false });
  assert.deepEqual(headers, {
    'SmileID-Token': jwt,
    accept: 'application/json',
  });
});


test('allows the documented residency document verification product scope', async () => {
  let sentProduct: FormDataEntryValue | null = null;
  await mintSmileIdV3SandboxToken(configuration, {
    claims: { product: 'residency_document_verification' },
    fetcher: async (_input, init) => {
      sentProduct = (init?.body as FormData).get('product');
      return new Response(JSON.stringify({ token: jwt }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(sentProduct, 'residency_document_verification');
});


test('verifies Smile ID V3 response signatures with the exact raw timestamp', () => {
  const rawTimestamp = '2026-12-03T12:34:56+00:00';
  const signature = createSmileIdSignature(configuration, rawTimestamp).signature;
  assert.equal(verifySmileIdV3ResponseSignature(configuration, rawTimestamp, signature), true);
  assert.equal(
    verifySmileIdV3ResponseSignature(configuration, new Date(rawTimestamp).toISOString(), signature),
    false,
  );
  const tamperedSignature = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  assert.equal(verifySmileIdV3ResponseSignature(configuration, rawTimestamp, tamperedSignature), false);
});

test('rejects malformed or production-environment V3 response signature inputs', () => {
  const timestamp = '2026-12-03T12:34:56.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  assert.equal(verifySmileIdV3ResponseSignature(configuration, ` ${timestamp}`, signature), false);
  assert.equal(verifySmileIdV3ResponseSignature(configuration, timestamp, 'not-base64'), false);
  assert.equal(
    verifySmileIdV3ResponseSignature({ ...configuration, environment: 'production' }, timestamp, signature),
    false,
  );
  assert.equal(
    verifySmileIdV3ResponseSignature({ ...configuration, apiKey: ' bad ' }, timestamp, signature),
    false,
  );
});


const productionConfiguration = { ...configuration, environment: 'production' as const };

test('mints a V3 production token only against the production origin', async () => {
  let requestedUrl = '';
  let request: RequestInit | undefined;
  const token = await mintSmileIdV3Token(productionConfiguration, {
    fetcher: async (input, init) => {
      requestedUrl = String(input);
      request = init;
      return new Response(JSON.stringify({ token: jwt }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(token, jwt);
  assert.equal(requestedUrl, 'https://api.smileidentity.com/v3/token');
  assert.equal(request?.method, 'POST');
  assert.equal(request?.redirect, 'error');
  assert.equal(request?.cache, 'no-store');
  assert.equal(request?.body, undefined);
  const headers = request?.headers as Record<string, string>;
  assert.equal(headers['smileid-partner-id'], '9691');
  assert.equal(headers['smileid-api-key'], 'synthetic-test-key');
});

test('production V3 resource headers and response signatures are supported', () => {
  assert.deepEqual(buildSmileIdV3RequestHeaders(productionConfiguration, jwt, { includePartnerIdHeader: true }), {
    'SmileID-Partner-ID': '9691', 'SmileID-Token': jwt, accept: 'application/json',
  });
  const timestamp = '2026-12-05T10:00:00.000Z';
  const signature = createSmileIdSignature(productionConfiguration, timestamp).signature;
  assert.equal(verifySmileIdV3ResponseSignature(productionConfiguration, timestamp, signature), true);
});

test('sandbox-only V3 entry point continues to reject production configuration', async () => {
  let calls = 0;
  await assert.rejects(mintSmileIdV3SandboxToken(productionConfiguration, {
    fetcher: async () => { calls += 1; return new Response(JSON.stringify({ token: jwt }), { status: 200, headers: { 'content-type': 'application/json' } }); },
  }), SmileIdV3AuthenticationError);
  assert.equal(calls, 0);
});
