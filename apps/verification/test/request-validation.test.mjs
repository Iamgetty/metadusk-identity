import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCreateVerificationRequest, VerificationRequestValidationError } from '../dist/request-validation.js';
import { createSyntheticMrzPng } from './synthetic-mrz-png.mjs';
import { createSyntheticPdf } from './synthetic-pdf.mjs';

const validPng = createSyntheticMrzPng().toString('base64');
const validPdf = createSyntheticPdf().toString('base64');

const now = new Date('2026-11-29T10:00:00.000Z');
const valid = {
  kind: 'government_id',
  countryCode: 'NG',
  subject: { reference: 'integrator-ref-123', type: 'individual' },
  consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
  evidence: [{ type: 'government_id_front', mediaType: 'application/pdf', data: validPdf }],
};

test('accepts a minimal government ID request with bounded evidence', async () => {
  const result = await validateCreateVerificationRequest(valid, now);
  assert.equal(result.kind, 'government_id');
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].data, validPdf);
});

test('accepts and strictly validates opaque asynchronous correlation identifiers', async () => {
  const accepted = await validateCreateVerificationRequest({
    ...valid,
    correlationId: 'tenant.attempt:2026-0001_abc',
  }, now);
  assert.equal(accepted.correlationId, 'tenant.attempt:2026-0001_abc');
  for (const correlationId of ['has spaces', 'contains/slash', 'contains?query', 'contains#fragment', 'contains\\nnewline']) {
    await assert.rejects(() => validateCreateVerificationRequest({
      ...valid, correlationId,
    }, now), VerificationRequestValidationError);
  }
});

test('requires evidence appropriate to the verification kind', async () => {
  await assert.rejects(() => validateCreateVerificationRequest({ ...valid, evidence: [] }, now), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, kind: 'face_match',
    evidence: [{ type: 'government_id_front', mediaType: 'image/jpeg', data: '/9j/' }],
  }, now), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, kind: 'business_registry',
    subject: { reference: 'business-1', type: 'business' },
  }, now), VerificationRequestValidationError);
});

test('rejects malformed, oversized, duplicate and unexpected evidence fields', async () => {
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, evidence: [{ ...valid.evidence[0], data: 'not base64!' }],
  }, now), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, evidence: [{ ...valid.evidence[0], data: 'A'.repeat(7_000_000) }],
  }, now), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, evidence: [valid.evidence[0], valid.evidence[0]],
  }, now), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({ ...valid, unexpected: 'value' }, now), VerificationRequestValidationError);
});

test('requires explicit captured consent and rejects future consent timestamps', async () => {
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, consent: { ...valid.consent, captured: false },
  }, now), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, consent: { ...valid.consent, capturedAt: '2027-01-01T00:00:00.000Z' },
  }, now), VerificationRequestValidationError);
});

test('rejects business and individual subject/evidence mismatches', async () => {
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, subject: { reference: 'person-1', type: 'business' },
  }, now), VerificationRequestValidationError);
  const business = await validateCreateVerificationRequest({
    ...valid, kind: 'business_ownership',
    subject: { reference: 'business-1', type: 'business' },
    evidence: [{ type: 'business_registration', mediaType: 'application/pdf', data: validPdf }],
  }, now);
  assert.equal(business.subject.type, 'business');
});

test('binds request kinds to implemented KYC, KYB and biometric product surfaces', async () => {
  assert.equal((await validateCreateVerificationRequest(valid, now, 'kyc')).kind, 'government_id');
  await assert.rejects(() => validateCreateVerificationRequest(valid, now, 'aml'), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest(valid, now, 'kyb'), VerificationRequestValidationError);
});

test('accepts the initial biometric and KYB evidence shapes only for their matching products', async () => {
  const faceMatch = await validateCreateVerificationRequest({
    ...valid,
    kind: 'face_match',
    evidence: [
      { type: 'government_id_front', mediaType: 'application/pdf', data: validPdf },
      { type: 'selfie', mediaType: 'image/png', data: validPng },
    ],
  }, now, 'biometric');
  assert.equal(faceMatch.kind, 'face_match');

  const business = await validateCreateVerificationRequest({
    ...valid,
    kind: 'business_registry',
    subject: { reference: 'business-ref', type: 'business' },
    evidence: [{ type: 'business_registration', mediaType: 'application/pdf', data: validPdf }],
  }, now, 'kyb');
  assert.equal(business.subject.type, 'business');

  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid,
    kind: 'liveness',
    evidence: [{ type: 'selfie', mediaType: 'application/pdf', data: validPdf }],
  }, now, 'biometric'), VerificationRequestValidationError);
});

test('rejects evidence whose file signature does not match its declared media type', async () => {
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, evidence: [{ ...valid.evidence[0], mediaType: 'image/png', data: validPdf }],
  }, now), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, evidence: [{ ...valid.evidence[0], mediaType: 'image/jpeg', data: validPng }],
  }, now), VerificationRequestValidationError);
});

test('accepts a bounded NFC passport chip bundle on individual KYC requests', async () => {
  const passportChip = {
    standard: 'icao9303',
    readAt: '2026-11-29T09:59:30.000Z',
    sodBase64: Buffer.from('synthetic-sod-envelope').toString('base64'),
    dataGroups: [{ number: 1, dataBase64: Buffer.from('synthetic-dg1').toString('base64') }],
  };
  const result = await validateCreateVerificationRequest({ ...valid, passportChip }, now, 'kyc');
  assert.equal(result.passportChip?.standard, 'icao9303');
  assert.equal(result.passportChip?.dataGroups[0]?.number, 1);
});

test('rejects passport chip bundles for business and liveness requests', async () => {
  const passportChip = {
    standard: 'icao9303',
    readAt: '2026-11-29T09:59:30.000Z',
    sodBase64: Buffer.from('synthetic-sod-envelope').toString('base64'),
    dataGroups: [{ number: 1, dataBase64: Buffer.from('synthetic-dg1').toString('base64') }],
  };
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, kind: 'liveness', evidence: [{ type: 'selfie', mediaType: 'image/png', data: validPng }], passportChip,
  }, now, 'biometric'), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...valid, kind: 'business_registry', subject: { reference: 'business-1', type: 'business' },
    evidence: [{ type: 'business_registration', mediaType: 'application/pdf', data: validPdf }], passportChip,
  }, now, 'kyb'), VerificationRequestValidationError);
});


test('accepts reference-only personal identity checks without collecting or retaining evidence', async () => {
  for (const [productId, kind] of [
    ['age-verification', 'age_verification'],
    ['address-verification', 'address_verification'],
    ['phone-verification', 'phone_verification'],
    ['email-verification', 'email_verification'],
  ]) {
    const result = await validateCreateVerificationRequest({
      kind,
      countryCode: 'NG',
      subject: { reference: 'customer-owned-reference-01', type: 'individual' },
      consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
      evidence: [],
    }, now, productId);
    assert.equal(result.kind, kind);
    assert.equal(result.evidence.length, 0);
    assert.equal(result.subject.reference, 'customer-owned-reference-01');
  }
});

test('rejects evidence or business subjects for reference-only personal identity checks', async () => {
  const request = {
    kind: 'phone_verification',
    countryCode: 'NG',
    subject: { reference: 'customer-owned-reference-01', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [],
  };
  await assert.rejects(() => validateCreateVerificationRequest({
    ...request, subject: { reference: 'business-1', type: 'business' },
  }, now, 'phone-verification'), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...request, evidence: [{ type: 'government_id_front', mediaType: 'application/pdf', data: validPdf }],
  }, now, 'phone-verification'), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest(request, now, 'email-verification'), VerificationRequestValidationError);
});


test('accepts reference-only AML, sanctions, PEP and fraud screening for individual and business subjects', async () => {
  const products = [
    ['aml', 'aml_screening'],
    ['sanctions', 'sanctions_screening'],
    ['pep', 'pep_screening'],
    ['fraud', 'fraud_risk_assessment'],
  ];
  for (const [productId, kind] of products) {
    for (const subjectType of ['individual', 'business']) {
      const result = await validateCreateVerificationRequest({
        kind, countryCode: 'NG',
        subject: { reference: 'opaque-subject-ref', type: subjectType },
        consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
        evidence: [],
      }, now, productId);
      assert.equal(result.kind, kind);
      assert.equal(result.subject.type, subjectType);
      assert.equal(result.evidence.length, 0);
    }
  }
});

test('rejects document evidence and unsupported product-kind combinations for screening products', async () => {
  const request = {
    kind: 'aml_screening', countryCode: 'NG',
    subject: { reference: 'opaque-subject-ref', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [],
  };
  await assert.rejects(() => validateCreateVerificationRequest({ ...request, evidence: [valid.evidence[0]] }, now, 'aml'), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest(request, now, 'sanctions'), VerificationRequestValidationError);
});


test('accepts bounded transaction monitoring and travel-rule contexts using opaque party references', async () => {
  const transaction = {
    assetCode: 'USDC', assetType: 'virtual_asset', amount: '1250.50',
    originCountry: 'NG', destinationCountry: 'GB',
    originatorReference: 'originator-ref-01', beneficiaryReference: 'beneficiary-ref-01',
    network: 'ethereum', transactionHash: '0x1234567890abcdef',
  };
  for (const [productId, kind] of [
    ['transaction-monitoring', 'transaction_monitoring'],
    ['travel-rule', 'travel_rule'],
  ]) {
    const result = await validateCreateVerificationRequest({
      kind, countryCode: 'NG',
      subject: { reference: 'transaction-ref-01', type: 'transaction' },
      consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
      evidence: [], transaction,
    }, now, productId);
    assert.equal(result.kind, kind);
    assert.equal(result.subject.type, 'transaction');
    assert.equal(result.transaction.amount, '1250.50');
    assert.equal(result.transaction.originatorReference, 'originator-ref-01');
  }
});

test('rejects malformed transaction context, raw extra fields and transaction evidence', async () => {
  const request = {
    kind: 'travel_rule', countryCode: 'NG',
    subject: { reference: 'transaction-ref-01', type: 'transaction' },
    consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [],
    transaction: {
      assetCode: 'USDC', assetType: 'virtual_asset', amount: '1250.50',
      originCountry: 'NG', destinationCountry: 'GB',
      originatorReference: 'originator-ref-01', beneficiaryReference: 'beneficiary-ref-01',
    },
  };
  await assert.rejects(() => validateCreateVerificationRequest({
    ...request, transaction: { ...request.transaction, amount: '0' },
  }, now, 'travel-rule'), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...request, transaction: { ...request.transaction, beneficiaryName: 'Raw PII' },
  }, now, 'travel-rule'), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...request, evidence: [valid.evidence[0]],
  }, now, 'travel-rule'), VerificationRequestValidationError);
  await assert.rejects(() => validateCreateVerificationRequest({
    ...request, subject: { reference: 'person-1', type: 'individual' },
  }, now, 'travel-rule'), VerificationRequestValidationError);
});


test('validates transaction amounts as exact decimal strings without IEEE-754 coercion', async () => {
  const request = {
    kind: 'travel_rule', countryCode: 'NG',
    subject: { reference: 'transaction-ref-01', type: 'transaction' },
    consent: { captured: true, capturedAt: '2026-11-29T09:59:00.000Z', noticeVersion: 'notice-v1' },
    evidence: [],
    transaction: {
      assetCode: 'USDC', assetType: 'virtual_asset', amount: '999999999999999999999999999999.999999999999999999',
      originCountry: 'NG', destinationCountry: 'GB',
      originatorReference: 'originator-ref-01', beneficiaryReference: 'beneficiary-ref-01',
    },
  };
  const accepted = await validateCreateVerificationRequest(request, now, 'travel-rule');
  assert.equal(accepted.transaction.amount, request.transaction.amount);

  for (const amount of ['0', '0.0', '0.000000000000000000', '0001', '1e3', 'Infinity']) {
    await assert.rejects(() => validateCreateVerificationRequest({
      ...request, transaction: { ...request.transaction, amount },
    }, now, 'travel-rule'), VerificationRequestValidationError, amount);
  }
});
