import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePersonaInquiryWebhook } from './persona-inquiry-webhook-event.js';

const stateToken = 'opaque_state_token_'.padEnd(64, 'x');

function event(name: string, status: string, withVerifications = false): unknown {
  const data = {
    type: 'inquiry',
    id: 'inq_PersonaInquiry123',
    attributes: { status, 'reference-id': stateToken },
    ...(withVerifications ? { relationships: { verifications: { data: [
      { type: 'verification/government-id', id: 'ver_GovernmentId123' },
      { type: 'verification/selfie', id: 'ver_Selfie123' },
    ] } } } : {}),
  };
  return { data: {
    type: 'event',
    id: 'evt_PersonaInquiryEvent123',
    attributes: {
      name,
      'created-at': '2026-12-09T12:00:00.000Z',
      payload: {
        data,
        ...(withVerifications ? { included: [
          { type: 'verification/government-id', id: 'ver_GovernmentId123', attributes: { status: 'passed' } },
          { type: 'verification/selfie', id: 'ver_Selfie123', attributes: { status: 'passed' } },
        ] } : {}),
      },
    },
  } };
}

test('normalizes documented Persona Inquiry events using the Inquiry resource status', () => {
  const cases = [
    ['inquiry.created', 'created'],
    ['inquiry.started', 'pending'],
    ['inquiry.transitioned', 'pending'],
    ['inquiry.completed', 'completed'],
    ['inquiry.failed', 'failed'],
    ['inquiry.expired', 'expired'],
    ['inquiry.approved', 'approved'],
    ['inquiry.declined', 'declined'],
    ['inquiry.marked-for-review', 'pending'],
    ['inquiry.escalated', 'pending'],
  ] as const;
  for (const [name, status] of cases) {
    const normalized = normalizePersonaInquiryWebhook(event(name, status));
    assert.equal(normalized.status, status);
    assert.equal(normalized.inquiryId, 'inq_PersonaInquiry123');
    assert.equal(normalized.stateToken, stateToken);
    assert.equal(normalized.occurredAt, '2026-12-09T12:00:00.000Z');
    assert.match(normalized.eventId, /^[a-f0-9]{64}$/);
    assert.equal(normalized.verificationCoverageComplete, false);
    assert.deepEqual(normalized.verificationStatuses, []);
  }
});

test('extracts only verification resources linked by the Inquiry relationship', () => {
  const normalized = normalizePersonaInquiryWebhook(event('inquiry.approved', 'approved', true));
  assert.equal(normalized.verificationCoverageComplete, true);
  assert.deepEqual(normalized.verificationStatuses, ['passed', 'passed']);
});

test('does not claim complete verification coverage when a related resource is absent', () => {
  const value = event('inquiry.approved', 'approved', true) as {
    data: { attributes: { payload: { included: unknown[] } } };
  };
  value.data.attributes.payload.included.pop();
  const normalized = normalizePersonaInquiryWebhook(value);
  assert.equal(normalized.verificationCoverageComplete, false);
  assert.deepEqual(normalized.verificationStatuses, ['passed']);
});

test('rejects Transaction events, unknown events and malformed references/statuses', () => {
  assert.throws(() => normalizePersonaInquiryWebhook(event('transaction.status-updated', 'approved')));
  assert.throws(() => normalizePersonaInquiryWebhook(event('inquiry.approved', 'needs_review')));
  const malformed = event('inquiry.approved', 'approved') as {
    data: { attributes: { payload: { data: { attributes: { 'reference-id': string } } } } };
  };
  malformed.data.attributes.payload.data.attributes['reference-id'] = '';
  assert.throws(() => normalizePersonaInquiryWebhook(malformed));
});
