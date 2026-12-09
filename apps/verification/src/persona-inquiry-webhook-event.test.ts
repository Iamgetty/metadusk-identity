import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePersonaInquiryWebhook } from './persona-inquiry-webhook-event.js';

const stateToken = 'opaque_state_token_'.padEnd(64, 'x');

function event(name: string, status?: string): unknown {
  return { data: {
    type: 'event',
    id: 'evt_PersonaInquiryEvent123',
    attributes: {
      name,
      'created-at': '2026-12-09T12:00:00.000Z',
      payload: { data: {
        type: 'inquiry',
        id: 'inq_PersonaInquiry123',
        attributes: { status: status ?? name.replace('inquiry.', ''), 'reference-id': stateToken },
      } },
    },
  } };
}

test('normalizes supported Persona Inquiry lifecycle events and opaque correlation', () => {
  const cases = [
    ['inquiry.created', 'created'],
    ['inquiry.started', 'pending'],
    ['inquiry.completed', 'completed'],
    ['inquiry.failed', 'failed'],
    ['inquiry.expired', 'expired'],
    ['inquiry.approved', 'approved'],
    ['inquiry.declined', 'declined'],
    ['inquiry.marked-for-review', 'needs_review'],
  ] as const;
  for (const [name, status] of cases) {
    const normalized = normalizePersonaInquiryWebhook(event(name));
    assert.equal(normalized.status, status);
    assert.equal(normalized.inquiryId, 'inq_PersonaInquiry123');
    assert.equal(normalized.stateToken, stateToken);
    assert.equal(normalized.occurredAt, '2026-12-09T12:00:00.000Z');
    assert.match(normalized.eventId, /^[a-f0-9]{64}$/);
  }
});

test('rejects non-Inquiry events, unknown event names and malformed references', () => {
  assert.throws(() => normalizePersonaInquiryWebhook(event('transaction.status-updated')));
  const malformed = event('inquiry.approved') as { data: { attributes: { payload: { data: { attributes: { 'reference-id': string } } } } } };
  malformed.data.attributes.payload.data.attributes['reference-id'] = 'not-an-opaque-state-token';
  assert.throws(() => normalizePersonaInquiryWebhook(malformed));
});
