import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePersonaInquiryWebhook } from './persona-inquiry-webhook-event.js';

const token = 'A'.repeat(96);
function event(name: string, status: string) {
  return { data: { type: 'event', id: 'evt_SandboxEvent123', attributes: {
    name, 'created-at': '2026-12-09T12:00:00.000Z',
    payload: { data: { type: 'inquiry', id: 'inq_SandboxInquiry123',
      attributes: { status, 'reference-id': token } } },
  } } };
}

test('normalizes Inquiry lifecycle events conservatively', () => {
  const cases = [
    ['inquiry.created', 'created', 'created'],
    ['inquiry.started', 'pending', 'pending_fallback_inquiry'],
    ['inquiry.completed', 'completed', 'needs_review'],
    ['inquiry.marked-for-review', 'needs_review', 'needs_review'],
    ['inquiry.approved', 'approved', 'approved'],
    ['inquiry.declined', 'declined', 'declined'],
    ['inquiry.failed', 'failed', 'errored'],
    ['inquiry.expired', 'expired', 'errored'],
  ] as const;
  for (const [name, status, expected] of cases) {
    const normalized = normalizePersonaInquiryWebhook(event(name, status));
    assert.equal(normalized.status, expected);
    assert.equal(normalized.stateToken, token);
    assert.match(normalized.eventId, /^[a-f0-9]{64}$/);
  }
});

test('does not infer approval from inquiry.completed', () => {
  assert.equal(normalizePersonaInquiryWebhook(event('inquiry.completed', 'completed')).status, 'needs_review');
});

test('rejects unknown events, mismatched states and missing encrypted callback state', () => {
  assert.throws(() => normalizePersonaInquiryWebhook(event('inquiry.reusable-persona-created', 'completed')));
  assert.throws(() => normalizePersonaInquiryWebhook(event('inquiry.approved', 'completed')));
  const missing = event('inquiry.approved', 'approved');
  delete (missing.data.attributes.payload.data.attributes as Record<string, unknown>)['reference-id'];
  assert.throws(() => normalizePersonaInquiryWebhook(missing));
});
