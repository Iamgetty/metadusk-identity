import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaWorkflowClientWithTransport } from './persona-workflow-client.js';

const options = {
  apiKey: 'persona_sandbox_' + 'x'.repeat(32),
  workflowId: 'wfl_' + 'A'.repeat(24),
  environment: 'sandbox' as const,
};
function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
test('triggers an API Workflow using its configured field schema and validates the Workflow Run response', async () => {
  let request: { url: string; body: string; headers: Readonly<Record<string,string>> } | undefined;
  const client = createPersonaWorkflowClientWithTransport(options, {
    async postWithHeaders(url, body, _signal, headers) {
      request = { url: url.toString(), body: new TextDecoder().decode(body), headers };
      return response({ data: { type: 'workflow-run', id: 'wfr_' + 'B'.repeat(24),
        attributes: { status: 'in_progress' } } });
    },
  });
  const result = await client.trigger({
    referenceId: 'MTS-reference_123',
    fields: { 'given-name': 'Ada', 'family-name': 'Okafor', 'birth-date': '1990-04-12' },
  });
  assert.equal(result.workflowRunId, 'wfr_' + 'B'.repeat(24));
  assert.equal(result.status, 'in_progress');
  assert.equal(request?.url, `https://api.withpersona.com/api/v1/workflows/${options.workflowId}/trigger`);
  assert.deepEqual(JSON.parse(request!.body), { data: { attributes: { fields: {
    'given-name': 'Ada', 'family-name': 'Okafor', 'birth-date': '1990-04-12',
  } } } });
  assert.match(request!.headers.authorization, /^Bearer persona_sandbox_/);
  assert.match(request!.headers['idempotency-key'], /^mts-[a-f0-9]{64}$/);
});
test('rejects invalid Workflow IDs, malformed fields, and malformed responses', async () => {
  assert.throws(() => createPersonaWorkflowClientWithTransport({ ...options, workflowId: 'inq_bad' }, {
    async postWithHeaders() { return response({}); },
  }));
  const client = createPersonaWorkflowClientWithTransport(options, {
    async postWithHeaders() { return response({ data: { type: 'inquiry', id: 'inq_bad', attributes: { status: 'created' } } }); },
  });
  await assert.rejects(() => client.trigger({ referenceId: 'ref', fields: { 'Bad_Field': 'x' } }));
  await assert.rejects(() => client.trigger({ referenceId: 'ref', fields: { 'given-name': 'x' } }));
});
test('rejects non-success API responses without exposing Persona response content', async () => {
  const client = createPersonaWorkflowClientWithTransport(options, {
    async postWithHeaders() { return response({ errors: [{ detail: 'private upstream detail' }] }, 422); },
  });
  await assert.rejects(() => client.trigger({ referenceId: 'ref', fields: { 'given-name': 'Ada' } }),
    error => error instanceof Error && !error.message.includes('private upstream detail'));
});
