import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaWorkflowRunClient, createPersonaWorkflowRunClientWithTransport } from './persona-workflow-run-client.js';

const apiKey = 'persona_sandbox_key_for_tests_123456';
const makeInput = () => ({
  workflowId: 'wfl_TestWorkflow123',
  workflowVersionId: 'wfv_SyntheticVersion123',
  accountReferenceField: 'mts_account_reference',
  accountReferenceId: 'B'.repeat(43),
  fields: { mts_account_reference: 'B'.repeat(43), name_first: 'Synthetic', name_last: 'Test', country_code: 'NG' },
});

test('Workflow Run client is sandbox-only and rejects malformed configuration', () => {
  assert.throws(() => createPersonaWorkflowRunClient({ apiKey: 'short', environment: 'sandbox' }));
  assert.throws(() => createPersonaWorkflowRunClient({ apiKey, environment: 'production' as 'sandbox' }));
});

test('production composition allowlists the exact dynamic Workflow trigger path', async () => {
  let lookupCalled = false;
  const client = createPersonaWorkflowRunClient({
    apiKey,
    environment: 'sandbox',
    lookup: async () => {
      lookupCalled = true;
      throw new Error('stop before network connection');
    },
  });
  await assert.rejects(client.trigger(makeInput()));
  assert.equal(lookupCalled, true, 'the exact trigger URL must pass the transport allowlist before DNS lookup');
});

test('Workflow Run client validates input before network access', async () => {
  const client = createPersonaWorkflowRunClient({ apiKey, environment: 'sandbox', lookup: async () => {
    throw new Error('network must not be reached');
  }});
  await assert.rejects(client.trigger({ ...makeInput(), workflowId: 'transaction_type_123' }));
  await assert.rejects(client.trigger({ ...makeInput(), workflowVersionId: 'wfl_NotVersion123' }));
  await assert.rejects(client.trigger({ ...makeInput(), accountReferenceId: 'customer-123' }));
  await assert.rejects(client.trigger({ ...makeInput(), fields: { 'invalid-key': 'x' } }));
});

test('triggers the fixed API Workflow Run endpoint without transaction identifiers', async () => {
  let url = '';
  let body: Uint8Array | undefined;
  let snapshot: Uint8Array | undefined;
  let headers: Readonly<Record<string, string>> | undefined;
  const client = createPersonaWorkflowRunClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async postWithHeaders(target, bytes, _signal, requestHeaders) {
      url = target.toString();
      body = bytes;
      snapshot = bytes.slice();
      headers = requestHeaders;
      return new Response(JSON.stringify({
        data: { id: 'wfr_ExampleRun123', type: 'workflow-run', attributes: { status: 'in_progress' } },
      }), { status: 201, headers: { 'content-type': 'application/vnd.api+json' } });
    },
  });
  const accepted = await client.trigger(makeInput());
  assert.equal(url, 'https://api.withpersona.com/api/v1/workflows/wfl_TestWorkflow123/trigger');
  assert.equal(accepted.workflowRunId, 'wfr_ExampleRun123');
  assert.equal(accepted.status, 'in_progress');
  assert.equal(headers?.authorization, 'Bearer ' + apiKey);
  assert.equal(headers?.['persona-version'], '2026-09-29');
  assert.match(headers?.['idempotency-key'] ?? '', /^mts-wfr-[a-f0-9]{64}$/);
  const parsed = JSON.parse(new TextDecoder().decode(snapshot!)) as { data: { attributes: { fields: { fields: Record<string, string> } } } };
  assert.deepEqual(parsed.data.attributes.fields.fields, makeInput().fields);
  assert.equal('transaction_type_id' in parsed.data.attributes, false);
  assert.equal('reference_id' in parsed.data.attributes, false);
  assert.ok(body?.every(byte => byte === 0), 'request buffer is cleared');
});

test('sends customer-uploaded documents through Persona Workflow file values', async () => {
  let sent: Uint8Array | undefined;
  const client = createPersonaWorkflowRunClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async postWithHeaders(_url, bytes) {
      sent = bytes.slice();
      return new Response(JSON.stringify({
        data: { id: 'wfr_EvidenceRun123', type: 'workflow-run', attributes: { status: 'in_progress' } },
      }), { status: 201, headers: { 'content-type': 'application/json' } });
    },
  });
  const syntheticBytes = Buffer.from('synthetic-government-id-image');
  const encoded = syntheticBytes.toString('base64');
  await client.trigger({ ...makeInput(), fields: {
    ...makeInput().fields, id_front_photo: { filename: 'government-id-front.jpg', data: encoded },
  } });
  const parsed = JSON.parse(new TextDecoder().decode(sent!)) as { data: { attributes: { fields: { fields: Record<string, unknown> } } } };
  assert.deepEqual(parsed.data.attributes.fields.fields.id_front_photo, {
    filename: 'government-id-front.jpg', data: encoded,
  });
  assert.equal(syntheticBytes.toString(), 'synthetic-government-id-image');
});

test('rejects unsafe filenames, invalid base64 and oversized workflow evidence', async () => {
  const client = createPersonaWorkflowRunClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async postWithHeaders() {
      return new Response(JSON.stringify({
        data: { id: 'wfr_EvidenceRun123', type: 'workflow-run', attributes: { status: 'in_progress' } },
      }), { status: 201, headers: { 'content-type': 'application/json' } });
    },
  });
  await assert.rejects(client.trigger({ ...makeInput(), fields: { ...makeInput().fields, id_front_photo: { filename: '../id.jpg', data: 'YWJj' } } }));
  await assert.rejects(client.trigger({ ...makeInput(), fields: { ...makeInput().fields, id_front_photo: { filename: 'id.jpg', data: 'invalid!' } } }));
  await assert.rejects(client.trigger({ ...makeInput(), fields: { ...makeInput().fields, id_front_photo: { filename: 'id.jpg', data: Buffer.alloc(8 * 1024 * 1024 + 1).toString('base64') } } }));
});

test('stable idempotency key is used for the same workflow and opaque reference', async () => {
  const keys: string[] = [];
  const client = createPersonaWorkflowRunClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async postWithHeaders(_url, _body, _signal, headers) {
      keys.push(headers['idempotency-key'] ?? '');
      return new Response(JSON.stringify({
        data: { id: 'wfr_ExampleRun123', type: 'workflow-run', attributes: { status: 'in_progress' } },
      }), { status: 201, headers: { 'content-type': 'application/json' } });
    },
  });
  await client.trigger(makeInput());
  await client.trigger(makeInput());
  assert.equal(keys[0], keys[1]);
});

test('rejects invalid response objects and provider errors without leaking payloads', async () => {
  const client = createPersonaWorkflowRunClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async postWithHeaders() {
      return new Response(JSON.stringify({ data: { id: 'txn_123', type: 'transaction', attributes: { status: 'created' } } }), {
        status: 201, headers: { 'content-type': 'application/json' },
      });
    },
  });
  await assert.rejects(client.trigger(makeInput()), /Persona Workflow Run request failed/);
});


test('retrieves Workflow Run lifecycle status and never infers verification from completion', async () => {
  const calls: string[] = [];
  const client = createPersonaWorkflowRunClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders(url, _signal, headers) {
      calls.push(url.toString());
      assert.equal(headers.authorization, 'Bearer ' + apiKey);
      assert.equal(headers['persona-version'], '2026-09-29');
      return new Response(JSON.stringify({
        data: { id: 'wfr_PollRun123', type: 'workflow-run', attributes: { status: 'completed', 'completed-at': '2026-12-10T09:00:00.000Z' } },
      }), { status: 200, headers: { 'content-type': 'application/vnd.api+json' } });
    },
    async postWithHeaders() { throw new Error('POST must not be used for polling'); },
  });
  const result = await client.retrieve('wfr_PollRun123');
  assert.equal(calls[0], 'https://api.withpersona.com/api/v1/workflow-runs/wfr_PollRun123');
  assert.deepEqual(result, { status: 'completed', outcome: 'not_verified' });
});

test('missing or unknown Workflow Run decisions fail closed as not verified', async () => {
  const client = createPersonaWorkflowRunClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders() {
      return new Response(JSON.stringify({
        data: { id: 'wfr_PollRun123', type: 'workflow-run', attributes: { status: 'completed' } },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    async postWithHeaders() { throw new Error('POST must not be used for polling'); },
  });
  assert.deepEqual(await client.retrieve('wfr_PollRun123'), { status: 'completed', outcome: 'not_verified' });
});


test('rejects unknown, missing and malformed Workflow Run lifecycle statuses', async () => {
  for (const status of ['failed', 'queued', '', null]) {
    const client = createPersonaWorkflowRunClientWithTransport({ apiKey, environment: 'sandbox' }, {
      async getWithHeaders() {
        const attributes = status === null ? {} : { status };
        return new Response(JSON.stringify({
          data: { id: 'wfr_PollRun123', type: 'workflow-run', attributes },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
      async postWithHeaders() { throw new Error('POST must not be used for polling'); },
    });
    await assert.rejects(client.retrieve('wfr_PollRun123'), /Persona Workflow Run request failed/);
  }
});

test('maps an in-progress Workflow Run to processing without a decision', async () => {
  const client = createPersonaWorkflowRunClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders() {
      return new Response(JSON.stringify({
        data: { id: 'wfr_PollRun123', type: 'workflow-run', attributes: { status: 'in_progress' } },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    async postWithHeaders() { throw new Error('POST must not be used for polling'); },
  });
  assert.deepEqual(await client.retrieve('wfr_PollRun123'), { status: 'processing' });
});
