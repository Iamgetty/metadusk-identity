import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersonaInquiryClientWithTransport } from './persona-inquiry-client.js';

const options = { apiKey: 'persona_sandbox_' + 'x'.repeat(40), environment: 'sandbox' as const };

function response(body: unknown, status = 201): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('creates a Persona Inquiry using the documented API contract and opaque reference', async () => {
  let requestUrl = '';
  let requestBody: Record<string, unknown> | undefined;
  let headers: Record<string, string> = {};
  const client = createPersonaInquiryClientWithTransport(options, {
    postWithHeaders: async (url, body, _signal, requestHeaders) => {
      requestUrl = url.toString();
      requestBody = JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
      headers = { ...requestHeaders };
      return response({ data: { id: 'inq_Abc123', type: 'inquiry', attributes: { status: 'pending' } } });
    },
  });
  const result = await client.create({
    inquiryTemplateId: 'itmpl_Template123',
    referenceId: 'opaque-correlation-reference-123456789',
    fields: { 'name-first': 'Synthetic', 'name-last': 'Test' },
  });
  assert.equal(requestUrl, 'https://api.withpersona.com/api/v1/inquiries');
  assert.deepEqual(requestBody, { data: { attributes: {
    'inquiry-template-id': 'itmpl_Template123',
    'reference-id': 'opaque-correlation-reference-123456789',
    fields: { 'name-first': 'Synthetic', 'name-last': 'Test' },
  } } });
  assert.equal(headers.authorization, 'Bearer ' + options.apiKey);
  assert.equal(headers['persona-version'], '2026-09-29');
  assert.match(headers['idempotency-key'] ?? '', /^mts-[a-f0-9]{64}$/);
  assert.deepEqual(result, { inquiryId: 'inq_Abc123', status: 'pending' });
});

test('uses the same idempotency key for the same template and reference', async () => {
  const keys: string[] = [];
  const client = createPersonaInquiryClientWithTransport(options, {
    postWithHeaders: async (_url, _body, _signal, headers) => {
      keys.push(headers['idempotency-key'] ?? '');
      return response({ data: { id: 'inq_Abc123', type: 'inquiry', attributes: { status: 'created' } } });
    },
  });
  const input = { inquiryTemplateId: 'itmpl_Template123', referenceId: 'stable-reference-123456789' };
  await client.create(input);
  await client.create(input);
  assert.equal(keys[0], keys[1]);
});

test('rejects invalid template IDs, malformed fields and non-Inquiry responses', async () => {
  let calls = 0;
  const client = createPersonaInquiryClientWithTransport(options, {
    postWithHeaders: async () => {
      calls += 1;
      return response({ data: { id: 'txn_123', type: 'transaction', attributes: { status: 'created' } } });
    },
  });
  await assert.rejects(client.create({ inquiryTemplateId: 'txn_bad', referenceId: 'opaque-ref' }));
  await assert.rejects(client.create({ inquiryTemplateId: 'itmpl_123', referenceId: 'opaque-ref', fields: { 'Bad Key': 'x' } }));
  await assert.rejects(client.create({ inquiryTemplateId: 'itmpl_123', referenceId: 'opaque-ref' }));
  assert.equal(calls, 1);
});

test('does not expose provider response or request errors', async () => {
  const client = createPersonaInquiryClientWithTransport(options, {
    postWithHeaders: async () => { throw new Error('provider-secret-response'); },
  });
  await assert.rejects(client.create({ inquiryTemplateId: 'itmpl_123', referenceId: 'opaque-ref' }),
    error => error instanceof Error && error.message === 'Persona inquiry request failed.');
});
