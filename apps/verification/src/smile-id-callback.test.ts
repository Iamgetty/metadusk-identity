import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmileIdSignature } from './smile-id-auth.js';
import { normalizeSmileIdCallback, SmileIdCallbackValidationError } from './smile-id-callback.js';

const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key' };

test('verifies and reduces Smile ID callback to safe normalized fields', () => {
  const timestamp = '2026-12-03T12:00:00.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  const normalized = normalizeSmileIdCallback(configuration, {
    PartnerParams: { job_id: 'opaque-job-1', job_type: 4, user_id: 'opaque-user-1', customer_correlation_id: 'customer-ref-2026-001' },
    ResultCode: '0840',
    ResultText: 'Enroll User',
    SmileJobID: '0000000027',
    IsFinalResult: 'true',
    timestamp,
    signature,
    Actions: {
      Register_Selfie: 'Approved',
      Liveness_Check: 'Passed',
      Unrecognized_Action: 'sensitive provider text',
    },
    PersonalInfo: { fullName: 'Must not be returned' },
  });
  assert.deepEqual(normalized, {
    provider: 'smile-id',
    jobId: 'opaque-job-1',
    userId: 'opaque-user-1',
    jobType: 4,
    correlationId: 'customer-ref-2026-001',
    smileJobId: '0000000027',
    resultCode: '0840',
    final: true,
    timestamp,
    actions: { Register_Selfie: 'Approved', Liveness_Check: 'Passed' },
    unrecognizedActionCount: 1,
  });
  assert.equal('PersonalInfo' in normalized, false);
});

test('rejects invalid signatures, unsupported job types and malformed timestamps', () => {
  const timestamp = '2026-12-03T12:00:00.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  const base = {
    PartnerParams: { job_id: 'opaque-job-1', job_type: 4, user_id: 'opaque-user-1' },
    ResultCode: '0840',
    IsFinalResult: true,
    timestamp,
    signature,
    Actions: {},
  };
  assert.throws(() => normalizeSmileIdCallback(configuration, { ...base, signature: 'invalid' }), SmileIdCallbackValidationError);
  assert.throws(() => normalizeSmileIdCallback(configuration, {
    ...base, PartnerParams: { ...base.PartnerParams, job_type: 9 },
  }), SmileIdCallbackValidationError);
  assert.throws(() => normalizeSmileIdCallback(configuration, {
    ...base, timestamp: 'not-a-date',
  }), SmileIdCallbackValidationError);
  assert.throws(() => normalizeSmileIdCallback(configuration, {
    ...base, PartnerParams: { ...base.PartnerParams, customer_correlation_id: 'contains\nlinebreak' },
  }), SmileIdCallbackValidationError);
});


test('rejects oversized callback timestamps, signatures and action values', () => {
  const timestamp = '2026-12-03T12:00:00.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  const base = {
    PartnerParams: { job_id: 'opaque-job-1', job_type: 4, user_id: 'opaque-user-1' },
    ResultCode: '0840',
    IsFinalResult: true,
    timestamp,
    signature,
    Actions: {},
  };
  assert.throws(() => normalizeSmileIdCallback(configuration, {
    ...base, timestamp: 'x'.repeat(65),
  }), SmileIdCallbackValidationError);
  assert.throws(() => normalizeSmileIdCallback(configuration, {
    ...base, signature: 'x'.repeat(257),
  }), SmileIdCallbackValidationError);
  assert.throws(() => normalizeSmileIdCallback(configuration, {
    ...base, Actions: { Liveness_Check: 'x'.repeat(65) },
  }), SmileIdCallbackValidationError);
});

test('returns deeply immutable callback action data', () => {
  const timestamp = '2026-12-03T12:00:00.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  const normalized = normalizeSmileIdCallback(configuration, {
    PartnerParams: { job_id: 'opaque-job-1', job_type: 4, user_id: 'opaque-user-1' },
    ResultCode: '0840',
    IsFinalResult: true,
    timestamp,
    signature,
    Actions: { Liveness_Check: 'Passed' },
  });
  assert.equal(Object.isFrozen(normalized), true);
  assert.equal(Object.isFrozen(normalized.actions), true);
  assert.throws(() => { (normalized.actions as Record<string, string>).Liveness_Check = 'Failed'; }, TypeError);
});

test('rejects callback action maps that exceed the normalization bound', () => {
  const timestamp = '2026-12-03T12:00:00.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  const actions = Object.fromEntries(Array.from({ length: 65 }, (_, index) => ['action-' + index, 'Verified']));
  assert.throws(() => normalizeSmileIdCallback(configuration, {
    PartnerParams: { job_id: 'opaque-job-1', job_type: 4, user_id: 'opaque-user-1' },
    ResultCode: '0840',
    IsFinalResult: true,
    timestamp,
    signature,
    Actions: actions,
  }), SmileIdCallbackValidationError);
});
