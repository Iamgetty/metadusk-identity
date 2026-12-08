import assert from 'node:assert/strict';
import test from 'node:test';
import { validateCreateVerificationRequest, VerificationRequestValidationError } from './request-validation.js';

const now = new Date('2026-12-05T10:00:00.000Z');

function request(kind: 'government_id' | 'individual_identity') {
  return {
    kind,
    countryCode: 'NG',
    subject: { type: 'individual', reference: 'customer-subject-opaque-123' },
    consent: { captured: true, capturedAt: '2026-12-05T09:59:00.000Z', noticeVersion: 'v1' },
    evidence: [],
  };
}

test('government ID number checks may use the private customer source resolver without image evidence', async () => {
  const validated = await validateCreateVerificationRequest(request('government_id'), now, 'kyc');
  assert.equal(validated.kind, 'government_id');
  assert.equal(validated.subject.reference, 'customer-subject-opaque-123');
  assert.deepEqual(validated.evidence, []);
});

test('document identity checks still require government ID front evidence', async () => {
  await assert.rejects(
    validateCreateVerificationRequest(request('individual_identity'), now, 'kyc'),
    VerificationRequestValidationError,
  );
});
