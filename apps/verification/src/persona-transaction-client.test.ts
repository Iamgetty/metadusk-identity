import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaTransactionClient, createPersonaTransactionClientWithTransport } from './persona-transaction-client.js';

test('Persona client requires sandbox-only configuration and bounded credentials', () => {
  assert.throws(() => createPersonaTransactionClient({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'production' as 'sandbox',
  }));
  assert.throws(() => createPersonaTransactionClient({
    apiKey: 'short',
    environment: 'sandbox',
  }));
});

test('Persona client rejects malformed transaction data before network access', async () => {
  const client = createPersonaTransactionClient({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'sandbox',
    lookup: async () => {
      throw new Error('DNS must not be reached for invalid input');
    },
  });
  await assert.rejects(client.submit({
    transactionTypeId: 'not valid',
    referenceId: 'short',
    fields: { name_first: 'Ada' },
  }));
  await assert.rejects(client.submit({
    transactionTypeId: 'transaction_type_ng',
    referenceId: 'mts-reference-token-123456789',
    fields: { 'invalid-field': 'Ada' },
  }));
  await assert.rejects(client.submit({
    transactionTypeId: 'transaction_type_ng',
    referenceId: 'A'.repeat(2049),
    fields: { name_first: 'Ada' },
  }));
});

test('Persona client fails closed when DNS resolves to a non-public address', async () => {
  const client = createPersonaTransactionClient({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'sandbox',
    lookup: async () => [{ address: '127.0.0.1', family: 4 }],
  });
  await assert.rejects(client.submit({
    transactionTypeId: 'transaction_type_ng',
    referenceId: 'mts-reference-token-123456789',
    fields: { name_first: 'Ada' },
  }));
});


test('Persona client sends the fixed JSON:API request and clears request and response buffers', async () => {
  const requestToken = 'A'.repeat(96);
  let capturedUrl: URL | undefined;
  let capturedBody: Uint8Array | undefined;
  let capturedBodySnapshot: Uint8Array | undefined;
  let capturedHeaders: Readonly<Record<string, string>> | undefined;
  let capturedSignal: AbortSignal | undefined;
  const responseBytes = new TextEncoder().encode(JSON.stringify({
    data: { id: 'txn_sandbox_123', type: 'transaction', attributes: { status: 'created' } },
  }));
  const responseStream = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(responseBytes); controller.close(); },
  });
  const client = createPersonaTransactionClientWithTransport({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'sandbox',
  }, {
    async postWithHeaders(url, body, signal, headers) {
      capturedUrl = url;
      capturedBody = body;
      capturedBodySnapshot = body.slice();
      capturedHeaders = headers;
      capturedSignal = signal;
      return new Response(responseStream, {
        status: 201,
        headers: { 'content-type': 'application/vnd.api+json' },
      });
    },
  });
  await client.submit({
    transactionTypeId: 'transaction_type_ng',
    referenceId: requestToken,
    fields: { name_first: 'Ada', name_last: 'Lovelace' },
  });

  assert.equal(capturedUrl?.toString(), 'https://api.withpersona.com/api/v1/transactions');
  assert.equal(capturedSignal?.aborted, false);
  assert.equal(capturedHeaders?.authorization, 'Bearer persona_sandbox_key_for_tests_123456');
  assert.match(capturedHeaders?.['idempotency-key'] ?? '', /^mts-[a-f0-9]{64}$/);
  assert.equal(capturedHeaders?.['persona-version'], '2026-09-29');
  assert.equal(capturedHeaders?.['key-inflection'], 'kebab');
  assert.ok(capturedBody);
  assert.ok(capturedBodySnapshot);
  const parsed = JSON.parse(new TextDecoder().decode(capturedBodySnapshot)) as {
    data: { attributes: { 'transaction-type-id': string; 'reference-id': string; fields: Record<string, string> } };
  };
  assert.equal(parsed.data.attributes['transaction-type-id'], 'transaction_type_ng');
  assert.equal(parsed.data.attributes['reference-id'], requestToken);
  assert.deepEqual(parsed.data.attributes.fields, { name_first: 'Ada', name_last: 'Lovelace' });
  assert.ok(capturedBody.every(byte => byte === 0), 'request body buffer is cleared');
  assert.ok(responseBytes.every(byte => byte === 0), 'consumed response chunk is cleared');
});

test('uses a stable idempotency key when the same transaction input is retried', async () => {
  const keys: string[] = [];
  const client = createPersonaTransactionClientWithTransport({
    apiKey: 'persona_sandbox_key_for_tests_123456', environment: 'sandbox',
  }, {
    async postWithHeaders(_url, _body, _signal, headers) {
      keys.push(headers['idempotency-key'] ?? '');
      return new Response(JSON.stringify({ data: { id: 'txn_123', type: 'transaction', attributes: { status: 'created' } } }), {
        status: 201, headers: { 'content-type': 'application/json' },
      });
    },
  });
  const input = { transactionTypeId: 'transaction_type_ng', referenceId: 'A'.repeat(96), fields: { name_first: 'Ada' } };
  await client.submit(input);
  await client.submit(input);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
});

test('rejects malformed explicit idempotency keys before network access', async () => {
  let called = false;
  const client = createPersonaTransactionClientWithTransport({
    apiKey: 'persona_sandbox_key_for_tests_123456', environment: 'sandbox',
  }, { async postWithHeaders() { called = true; throw new Error('unexpected'); } });
  await assert.rejects(client.submit({
    transactionTypeId: 'transaction_type_ng', referenceId: 'A'.repeat(96),
    fields: { name_first: 'Ada' }, idempotencyKey: 'not-valid',
  }));
  assert.equal(called, false);
});

test('Persona client returns only a generic failure for non-success provider status', async () => {
  let cancelled = false;
  const client = createPersonaTransactionClientWithTransport({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'sandbox',
  }, {
    async postWithHeaders() {
      return new Response(new ReadableStream<Uint8Array>({
        cancel() { cancelled = true; },
      }), { status: 422, headers: { 'content-type': 'application/json' } });
    },
  });
  await assert.rejects(client.submit({
    transactionTypeId: 'transaction_type_ng',
    referenceId: 'A'.repeat(96),
    fields: { name_first: 'Ada' },
  }), /Persona transaction request failed\./);
  assert.equal(cancelled, true);
});

test('Persona client rejects malformed and oversized successful responses', async () => {
  const makeClient = (response: Response) => createPersonaTransactionClientWithTransport({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'sandbox',
  }, { async postWithHeaders() { return response; } });
  const input = {
    transactionTypeId: 'transaction_type_ng',
    referenceId: 'A'.repeat(96),
    fields: { name_first: 'Ada' },
  };
  await assert.rejects(makeClient(new Response('{"errors":[]}', {
    status: 200, headers: { 'content-type': 'application/json' },
  })).submit(input));
  let cancelled = false;
  const oversized = new Response(new ReadableStream<Uint8Array>({
    cancel() { cancelled = true; },
  }), {
    status: 200,
    headers: { 'content-type': 'application/json', 'content-length': String(256 * 1024 + 1) },
  });
  await assert.rejects(makeClient(oversized).submit(input));
  assert.equal(cancelled, true);
});

test('Persona client propagates parent cancellation to its transport', async () => {
  const parent = new AbortController();
  let transportAborted = false;
  const client = createPersonaTransactionClientWithTransport({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'sandbox',
  }, {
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
  await assert.rejects(client.submit({
    transactionTypeId: 'transaction_type_ng',
    referenceId: 'A'.repeat(96),
    fields: { name_first: 'Ada' },
  }));
  assert.equal(transportAborted, true);
});
