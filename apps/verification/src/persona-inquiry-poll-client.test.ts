import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaInquiryPollClientWithTransport } from './persona-inquiry-poll-client.js';

const apiKey = 'persona_sandbox_' + 'A'.repeat(32);
const referenceId = 'N'.repeat(43);
const templateId = 'itmpl_SyntheticTemplate123';
const inquiry = (status: string, referenceValue = referenceId, template = templateId) => ({
  data: [{
    type: 'inquiry',
    id: 'inq_Synthetic123',
    attributes: { status, 'reference-id': referenceValue },
    relationships: {
      'inquiry-template': { data: { type: 'inquiry-template', id: template } },
    },
  }],
  links: { prev: null, next: null },
});
function response(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/vnd.api+json' } });
}
function clientFor(payload: unknown, inspect?: (url: URL, headers: Readonly<Record<string,string>>) => void) {
  return createPersonaInquiryPollClientWithTransport(
    { apiKey, environment: 'sandbox' },
    { async getWithHeaders(url, _signal, headers) {
      inspect?.(url, headers);
      return response(payload);
    } },
  );
}

test('polls with exact Reference ID as the only filter and validates the template before approving', async () => {
  const client = clientFor(inquiry('approved'), (url, headers) => {
    assert.equal(url.pathname, '/api/v1/inquiries');
    assert.deepEqual([...url.searchParams.keys()], ['filter[reference-id]']);
    assert.equal(url.searchParams.get('filter[reference-id]'), referenceId);
    assert.equal(headers.authorization, 'Bearer ' + apiKey);
  });
  assert.deepEqual(await client.poll(referenceId, templateId), { found: true, status: 'completed', outcome: 'verified' });
});

test('maps non-terminal and negative Inquiry decisions conservatively', async () => {
  for (const status of ['created', 'pending', 'needs_review']) {
    assert.deepEqual(await clientFor(inquiry(status)).poll(referenceId, templateId),
      { found: true, status: 'processing' }, `${status} must remain processing`);
  }
  for (const status of ['declined', 'failed', 'expired', 'completed']) {
    assert.deepEqual(await clientFor(inquiry(status)).poll(referenceId, templateId),
      { found: true, status: 'completed', outcome: 'not_verified' }, `${status} must fail closed`);
  }
});

test('zero matching inquiries remains processing while duplicates and pagination fail closed', async () => {
  assert.deepEqual(await clientFor({ data: [], links: { prev: null, next: null } }).poll(referenceId, templateId), { found: false, status: 'processing' });
  await assert.rejects(clientFor({ data: [inquiry('approved').data[0], inquiry('approved').data[0]], links: { prev: null, next: null } }).poll(referenceId, templateId));
  await assert.rejects(clientFor({ ...inquiry('approved'), links: { prev: null, next: '/api/v1/inquiries?page[after]=inq_next' } }).poll(referenceId, templateId));
});

test('mismatched Reference ID, wrong template and unknown status never verify', async () => {
  await assert.rejects(clientFor(inquiry('approved', 'X'.repeat(43))).poll(referenceId, templateId));
  await assert.rejects(clientFor(inquiry('approved', referenceId, 'itmpl_WrongTemplate')).poll(referenceId, templateId));
  await assert.rejects(clientFor(inquiry('new_future_status')).poll(referenceId, templateId));
  await assert.rejects(clientFor({ data: [{ type: 'inquiry', id: 'inq_Synthetic123', attributes: { status: 'approved', 'reference-id': referenceId }, relationships: {} }], links: { prev: null, next: null } }).poll(referenceId, templateId));
  await assert.rejects(clientFor({ data: 'not-an-array', links: { prev: null, next: null } }).poll(referenceId, templateId));
});

test('rejects malformed correlation tokens and template identifiers', async () => {
  const client = clientFor(inquiry('approved'));
  await assert.rejects(client.poll('not-a-token', templateId));
  await assert.rejects(client.poll(referenceId, 'tmpl_LegacyTemplate'));
});
