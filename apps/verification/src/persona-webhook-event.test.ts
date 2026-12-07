import test from 'node:test';
import assert from 'node:assert/strict';

const stateToken = 'A'.repeat(256);
import { normalizePersonaTransactionWebhook, PersonaWebhookEventError } from './persona-webhook-event.js';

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
  const cases = [
    ['created', 'processing', 'pending'],
    ['approved', 'completed', 'approved'],
    ['declined', 'completed', 'rejected'],
    ['needs_review', 'completed', 'review_required'],
    ['errored', 'completed', 'inconclusive'],
  ] as const;
  for (const [input, expectedStatus, expectedOutcome] of cases) {
    const event = normalizePersonaTransactionWebhook(payload(input));
    assert.equal(event.verification.status, expectedStatus);
    assert.equal(event.verification.outcome, expectedOutcome);
    assert.equal(event.correlationId, 'opaque-callback-state-token');
    assert.equal(event.type, 'verification.updated');
    assert.deepEqual(event.verification.checks, []);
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
  assert.throws(() => normalizePersonaTransactionWebhook(payload('pending_fallback_inquiry')), PersonaWebhookEventError);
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
  oversizedReference.data.attributes.payload.data.attributes['reference-id'] = 'A'.repeat(8193);
  assert.throws(() => normalizePersonaTransactionWebhook(oversizedReference), PersonaWebhookEventError);

  assert.throws(() => normalizePersonaTransactionWebhook(payload('approved', { 'created-at': 'not-a-date' })), PersonaWebhookEventError);
});
