import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePersonaTransactionWebhook, PersonaWebhookEventError } from './persona-webhook-event.js';

const stateToken = 'A'.repeat(256);

function payload(status: string, overrides: Record<string, unknown> = {}): unknown {
  return {
    data: {
      type: 'event',
      id: 'evt_3KqH4xVnR2bPmYwL9sTgD3cE',
      attributes: {
        name: 'transaction.status-updated',
        'created-at': '2026-12-07T12:00:00.000Z',
        payload: {
          data: {
            type: 'transaction',
            id: 'txn_private_upstream_id',
            attributes: {
              status,
              'reference-id': stateToken,
              fields: { name_first: { type: 'string', value: 'Private' } },
            },
          },
        },
        ...overrides,
      },
    },
  };
}

test('normalizes each documented transaction status without exposing provider data', () => {
  const cases = ['created', 'pending_fallback_inquiry', 'approved', 'declined', 'needs_review', 'errored'] as const;
  for (const input of cases) {
    const event = normalizePersonaTransactionWebhook(payload(input));
    assert.equal(event.status, input);
    assert.equal(event.stateToken, stateToken);
    assert.equal(JSON.stringify(event).includes('txn_private_upstream_id'), false);
    assert.equal(JSON.stringify(event).includes('Private'), false);
  }
});

test('produces a stable opaque event ID across duplicate deliveries', () => {
  const first = normalizePersonaTransactionWebhook(payload('approved'));
  const retry = normalizePersonaTransactionWebhook(payload('approved'));
  assert.equal(first.eventId, retry.eventId);
  assert.match(first.eventId, /^[a-f0-9]{64}$/);
});

test('rejects non-transaction events, wrong event names and unsupported statuses', () => {
  assert.throws(() => normalizePersonaTransactionWebhook({}), PersonaWebhookEventError);
  assert.throws(() => normalizePersonaTransactionWebhook(payload('unknown_future_status')), PersonaWebhookEventError);
  assert.throws(() => normalizePersonaTransactionWebhook(payload('approved', { name: 'inquiry.completed' })), PersonaWebhookEventError);
});

test('rejects missing, malformed or oversized correlation references and timestamps', () => {
  const missingReference = payload('approved') as { data: { attributes: { payload: { data: { attributes: Record<string, unknown> } } } } };
  delete missingReference.data.attributes.payload.data.attributes['reference-id'];
  assert.throws(() => normalizePersonaTransactionWebhook(missingReference), PersonaWebhookEventError);

  const malformedReference = payload('approved') as { data: { attributes: { payload: { data: { attributes: Record<string, unknown> } } } } };
  malformedReference.data.attributes.payload.data.attributes['reference-id'] = 'bad/value';
  assert.throws(() => normalizePersonaTransactionWebhook(malformedReference), PersonaWebhookEventError);

  const oversizedReference = payload('approved') as { data: { attributes: { payload: { data: { attributes: Record<string, unknown> } } } } };
  oversizedReference.data.attributes.payload.data.attributes['reference-id'] = 'A'.repeat(2049);
  assert.throws(() => normalizePersonaTransactionWebhook(oversizedReference), PersonaWebhookEventError);

  assert.throws(() => normalizePersonaTransactionWebhook(payload('approved', { 'created-at': 'not-a-date' })), PersonaWebhookEventError);
});

test('does not interpret Workflow Run completion as a Transaction or verification outcome', () => {
  const workflowRunCompleted = {
    data: {
      type: 'event',
      id: 'evt_WorkflowRunCompleted123',
      attributes: {
        name: 'workflow-run.completed',
        'created-at': '2026-12-09T12:00:00.000Z',
        payload: {
          data: {
            type: 'workflow-run',
            id: 'wfr_ExampleWorkflowRun123',
            attributes: { status: 'completed' },
            relationships: {
              workflow: { data: { type: 'workflow', id: 'wfl_ExampleWorkflow123' } },
              'workflow-version': { data: { type: 'workflow-version', id: 'wfv_ExampleVersion123' } },
            },
          },
        },
      },
    },
  };
  assert.throws(
    () => normalizePersonaTransactionWebhook(workflowRunCompleted),
    PersonaWebhookEventError,
  );
});
