import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaTransactionTypeClientWithTransport } from './persona-transaction-type-client.js';

const apiKey = 'persona_sandbox_test-key-123456789';
const schemaBody = {
  data: {
    id: 'txntp_sandbox_123',
    type: 'transaction-type',
    attributes: {
      'field-schemas': [
        { key: 'name_first', type: 'string', config: { required: true } },
        { key: 'birthdate', type: 'date', config: { required: false } },
      ],
    },
  },
};

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/vnd.api+json' },
  });
}

test('retrieves and normalizes a Persona Transaction Type field schema', async () => {
  let requestedUrl = '';
  let headers: Readonly<Record<string, string>> = {};
  const client = createPersonaTransactionTypeClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders(url, signal, suppliedHeaders) {
      requestedUrl = url.toString();
      headers = suppliedHeaders;
      assert.equal(signal.aborted, false);
      return response(schemaBody);
    },
  });
  const result = await client.retrieve('txntp_sandbox_123');
  assert.equal(requestedUrl, 'https://api.withpersona.com/api/v1/transaction-types/txntp_sandbox_123');
  assert.equal(headers.authorization, 'Bearer ' + apiKey);
  assert.equal(headers['persona-version'], '2026-09-29');
  assert.deepEqual(result, {
    id: 'txntp_sandbox_123',
    fields: [
      { key: 'name_first', type: 'string', required: true },
      { key: 'birthdate', type: 'date', required: false },
    ],
  });
});

test('rejects malformed IDs before making a request', async () => {
  let called = false;
  const client = createPersonaTransactionTypeClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders() { called = true; return response(schemaBody); },
  });
  await assert.rejects(client.retrieve('../transactions'));
  assert.equal(called, false);
});

test('rejects a response for a different Transaction Type ID', async () => {
  const client = createPersonaTransactionTypeClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders() { return response(schemaBody); },
  });
  await assert.rejects(client.retrieve('txntp_another'));
});

test('rejects malformed field schemas and non-success responses', async () => {
  const malformed = {
    data: { ...schemaBody.data, attributes: { 'field-schemas': [
      { key: 'broken', type: 'string', config: {} },
    ] } },
  };
  const duplicateKeys = {
    data: { ...schemaBody.data, attributes: { 'field-schemas': [
      { key: 'name_first', type: 'string', config: { required: false } },
      { key: 'name_first', type: 'string', config: { required: true } },
    ] } },
  };
  const legacyObjectShape = {
    data: { ...schemaBody.data, attributes: { 'field-schemas': {
      name_first: { type: 'string', config: { required: true } },
    } } },
  };
  const makeClient = (result: Response) => createPersonaTransactionTypeClientWithTransport(
    { apiKey, environment: 'sandbox' },
    { async getWithHeaders() { return result; } },
  );
  await assert.rejects(makeClient(response(malformed)).retrieve('txntp_sandbox_123'));
  await assert.rejects(makeClient(response(duplicateKeys)).retrieve('txntp_sandbox_123'));
  await assert.rejects(makeClient(response(legacyObjectShape)).retrieve('txntp_sandbox_123'));
  await assert.rejects(makeClient(response({ errors: [] }, 404)).retrieve('txntp_sandbox_123'));
});

test('propagates cancellation to the read-only transport', async () => {
  const parent = new AbortController();
  let aborted = false;
  const client = createPersonaTransactionTypeClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders(_url, signal) {
      return await new Promise<Response>((_resolve, reject) => {
        signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }, { once: true });
        parent.abort();
      });
    },
  });
  await assert.rejects(client.retrieve('txntp_sandbox_123', parent.signal));
  assert.equal(aborted, true);
});
