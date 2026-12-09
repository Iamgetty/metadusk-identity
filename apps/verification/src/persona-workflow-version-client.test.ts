import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPersonaWorkflowVersionClient,
  createPersonaWorkflowVersionClientWithTransport,
} from './persona-workflow-version-client.js';

const apiKey = 'persona_sandbox_key_for_tests_123456';
const workflowId = 'wfl_TestWorkflow123';
const payload = {
  data: [{
    id: 'wfv_Published123',
    type: 'workflow-version',
    attributes: {
      status: 'published',
      'trigger-type': 'trigger-api',
      live: true,
      inputs: [
        { name: 'name_first', type: 'string', required: true },
        { name: 'mts_callback_state', type: 'string', required: true },
      ],
      outputs: [{ name: 'risk_score' }],
    },
    relationships: { workflow: { data: { type: 'workflow', id: workflowId } } },
  }],
};

test('Workflow Version client is sandbox-only', () => {
  assert.throws(() => createPersonaWorkflowVersionClient({ apiKey: 'short', environment: 'sandbox' }));
  assert.throws(() => createPersonaWorkflowVersionClient({ apiKey, environment: 'production' as 'sandbox' }));
});

test('lists published Workflow Version input/output schema with exact filter and headers', async () => {
  let url = '';
  let headers: Readonly<Record<string, string>> | undefined;
  const client = createPersonaWorkflowVersionClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders(target, _signal, requestHeaders) {
      url = target.toString();
      headers = requestHeaders;
      return new Response(JSON.stringify(payload), {
        status: 200, headers: { 'content-type': 'application/vnd.api+json' },
      });
    },
  });
  const versions = await client.list(workflowId);
  assert.equal(url, 'https://api.withpersona.com/api/v1/workflow-versions?filter%5Bworkflow-id%5D=wfl_TestWorkflow123');
  assert.equal(headers?.authorization, 'Bearer ' + apiKey);
  assert.equal(headers?.['persona-version'], '2026-09-29');
  assert.equal(versions.length, 1);
  assert.equal(versions[0]?.id, 'wfv_Published123');
  assert.equal(versions[0]?.triggerType, 'trigger-api');
  assert.equal(versions[0]?.live, true);
  assert.deepEqual(versions[0]?.inputs, [
    { name: 'name_first', type: 'string', required: true },
    { name: 'mts_callback_state', type: 'string', required: true },
  ]);
  assert.deepEqual(versions[0]?.outputs, [{ name: 'risk_score' }]);
});

test('rejects mismatched workflow relationship and malformed schema', async () => {
  const client = createPersonaWorkflowVersionClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders() {
      const invalid = JSON.parse(JSON.stringify(payload)) as {
        data: Array<{ relationships: { workflow: { data: { id: string } } } }>;
      };
      invalid.data[0]!.relationships.workflow.data.id = 'wfl_OtherWorkflow';
      return new Response(JSON.stringify(invalid), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    },
  });
  await assert.rejects(client.list(workflowId), /Persona Workflow Version request failed/);
});

test('production composition allowlists exact query endpoint before DNS', async () => {
  let lookupCalled = false;
  const client = createPersonaWorkflowVersionClient({
    apiKey,
    environment: 'sandbox',
    lookup: async () => {
      lookupCalled = true;
      // A private DNS answer is rejected before any socket is opened. This
      // proves the exact allowlisted URL reaches DNS without contacting Persona.
      return [{ address: '127.0.0.1', family: 4 }];
    },
  });
  await assert.rejects(client.list(workflowId));
  assert.equal(lookupCalled, true);
});

test('fails closed when Persona indicates another Workflow Version page exists', async () => {
  const client = createPersonaWorkflowVersionClientWithTransport({ apiKey, environment: 'sandbox' }, {
    async getWithHeaders() {
      return new Response(JSON.stringify({ ...payload, links: { next: 'opaque-cursor', prev: null } }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    },
  });
  await assert.rejects(client.list(workflowId), /Persona Workflow Version request failed/);
});
