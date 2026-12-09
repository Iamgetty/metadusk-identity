import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaInquiryClient, createPersonaInquiryClientWithTransport } from './persona-inquiry-client.js';

const apiKey = 'persona_sandbox_key_for_tests_123456';
const input = { inquiryTemplateId: 'itmpl_TestTemplate123', referenceId: 'A'.repeat(96) };

function successResponse(overrides: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({
    data: { id: 'inq_TestInquiry123', type: 'inquiry', attributes: { status: 'created' } },
    meta: { 'one-time-link': 'https://withpersona.com/verify?code=SAFE123' },
    ...overrides,
  }), { status: 201, headers: { 'content-type': 'application/json' } });
}

test('Persona Inquiry client requires sandbox credentials and an actual Dynamic Flow template ID', async () => {
  assert.throws(() => createPersonaInquiryClient({ apiKey: 'short', environment: 'sandbox' }));
  assert.throws(() => createPersonaInquiryClient({ apiKey, environment: 'production' as 'sandbox' }));
  const client = createPersonaInquiryClient({ apiKey, environment: 'sandbox',
    lookup: async () => { throw new Error('DNS must not be reached'); } });
  await assert.rejects(client.create({ inquiryTemplateId: 'tmpl_legacy', referenceId: input.referenceId }));
  await assert.rejects(client.create({ inquiryTemplateId: 'itmpl_TestTemplate123', referenceId: 'raw-user-id' }));
});

test('creates an Inquiry through the fixed JSON:API endpoint without pre-filling identity fields', async () => {
  let requestUrl: URL | undefined;
  let bodyBuffer: Uint8Array | undefined;
  let bodySnapshot: Uint8Array | undefined;
  let headers: Readonly<Record<string, string>> | undefined;
  const client = createPersonaInquiryClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async postWithHeaders(url, body, _signal, requestHeaders) {
      requestUrl = url;
      bodyBuffer = body;
      bodySnapshot = body.slice();
      headers = requestHeaders;
      return successResponse();
    },
  });
  const result = await client.create(input);
  assert.equal(requestUrl?.toString(), 'https://api.withpersona.com/api/v1/inquiries');
  assert.equal(headers?.authorization, 'Bearer ' + apiKey);
  assert.equal(headers?.['persona-version'], '2026-09-29');
  assert.equal(headers?.['key-inflection'], 'kebab');
  assert.match(headers?.['idempotency-key'] ?? '', /^mts-[a-f0-9]{64}$/);
  assert.ok(bodySnapshot);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(bodySnapshot)), {
    data: { attributes: {
      'inquiry-template-id': input.inquiryTemplateId,
      'reference-id': input.referenceId,
    } },
  });
  assert.ok(bodyBuffer?.every(byte => byte === 0));
  assert.deepEqual(result, {
    inquiryId: 'inq_TestInquiry123',
    status: 'created',
    hostedFlowUrl: 'https://withpersona.com/verify?code=SAFE123',
  });
});

test('reuses idempotency key for the same template and opaque reference', async () => {
  const keys: string[] = [];
  const client = createPersonaInquiryClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async postWithHeaders(_url, _body, _signal, headers) {
      keys.push(headers['idempotency-key'] ?? '');
      return successResponse();
    },
  });
  await client.create(input);
  await client.create(input);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
});

test('rejects untrusted hosted-flow URLs and malformed inquiry resources', async () => {
  const makeClient = (response: Response) => createPersonaInquiryClientWithTransport(
    { apiKey, environment: 'sandbox' }, { async postWithHeaders() { return response; } });
  await assert.rejects(makeClient(new Response(JSON.stringify({
    data: { id: 'inq_TestInquiry123', type: 'inquiry', attributes: { status: 'created' } },
    meta: { 'one-time-link': 'https://attacker.example/steal' },
  }), { status: 201, headers: { 'content-type': 'application/json' } })).create(input));
  await assert.rejects(makeClient(new Response(JSON.stringify({
    data: { id: 'txn_not_inquiry', type: 'transaction', attributes: { status: 'created' } },
    meta: { 'one-time-link': 'https://withpersona.com/verify?code=SAFE123' },
  }), { status: 201, headers: { 'content-type': 'application/json' } })).create(input));
  await assert.rejects(makeClient(new Response('{}', {
    status: 200, headers: { 'content-type': 'application/json' },
  })).create(input));
});

test('fails closed on non-success responses and propagates cancellation', async () => {
  const client = createPersonaInquiryClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async postWithHeaders() {
      return new Response('provider detail must not escape', { status: 422 });
    },
  });
  await assert.rejects(client.create(input), /Persona inquiry request failed\./);

  const parent = new AbortController();
  let transportAborted = false;
  const cancellable = createPersonaInquiryClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async postWithHeaders(_url, _body, signal) {
      return await new Promise<Response>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          transportAborted = true;
          reject(new Error('aborted'));
        }, { once: true });
        parent.abort();
      });
    },
  });
  await assert.rejects(cancellable.create(input, parent.signal));
  assert.equal(transportAborted, true);
});
