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

const identityProfile = {
  givenName: 'Ada',
  familyName: 'Byron',
  dateOfBirth: '1815-12-10',
  identifiers: [{ type: 'NIN', value: 'AB123456C', issuingCountry: 'GB' }],
};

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

test('accepts a provider-neutral identity profile on an individual request', async () => {
  const validated = await validateCreateVerificationRequest({
    ...request('government_id'),
    identityProfile,
  }, now, 'kyc');
  assert.deepEqual(validated.identityProfile, identityProfile);
  assert.notEqual(validated.identityProfile, identityProfile);
});

test('rejects identity profiles for non-individual subjects', async () => {
  await assert.rejects(
    validateCreateVerificationRequest({
      ...request('government_id'),
      subject: { type: 'business', reference: 'business-opaque-1' },
      identityProfile,
    }, now, 'kyc'),
    VerificationRequestValidationError,
  );
});

test('rejects malformed identity profiles at the API boundary', async () => {
  await assert.rejects(
    validateCreateVerificationRequest({
      ...request('government_id'),
      identityProfile: { ...identityProfile, provider: 'persona' },
    }, now, 'kyc'),
    VerificationRequestValidationError,
  );
});

test('rejects identity profiles outside government ID checks', async () => {
  await assert.rejects(
    validateCreateVerificationRequest({
      ...request('government_id'),
      kind: 'age_verification',
      identityProfile,
    }, now, 'kyc'),
    VerificationRequestValidationError,
  );
});
