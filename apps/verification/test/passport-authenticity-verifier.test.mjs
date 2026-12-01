import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirstPartyPassportAuthenticityVerifier } from '../dist/passport-authenticity-verifier.js';

function requestWithChip(sodBytes = new Uint8Array(8)) {
  return {
    kind: 'individual_identity',
    countryCode: 'NG',
    subject: { reference: 'synthetic-subject', type: 'individual' },
    consent: {
      captured: true,
      capturedAt: '2026-12-01T00:00:00.000Z',
      noticeVersion: 'test-v1',
    },
    evidence: [],
    passportChip: {
      standard: 'icao9303',
      readAt: '2026-12-01T00:00:00.000Z',
      sodBase64: Buffer.from(sodBytes).toString('base64'),
      dataGroups: [
        { number: 1, dataBase64: Buffer.from([0x61, 0x00]).toString('base64') },
      ],
    },
  };
}

function dependencies(calls) {
  return {
    trustMaterialProvider: {
      async getValidatedTrustMaterial() {
        calls.trust += 1;
        return { trustedCscaCertificates: [], crls: [] };
      },
    },
    independentMrzExtractor: {
      async extract() {
        calls.mrz += 1;
        return null;
      },
    },
  };
}

test('requires explicit trust-material and independent document-MRZ dependencies', () => {
  assert.throws(() => createFirstPartyPassportAuthenticityVerifier({}), TypeError);
  assert.throws(() => createFirstPartyPassportAuthenticityVerifier({
    trustMaterialProvider: { async getValidatedTrustMaterial() { return null; } },
  }), TypeError);
});

test('does not consult trust material or OCR when EF.SOD signature evidence is invalid', async () => {
  const calls = { trust: 0, mrz: 0 };
  const verifier = createFirstPartyPassportAuthenticityVerifier(dependencies(calls));
  const result = await verifier.verify(requestWithChip(new Uint8Array(8)));

  assert.deepEqual(result, [
    { check: 'sod_signature', status: 'unavailable' },
    { check: 'document_signer_trust', status: 'unavailable' },
    { check: 'data_group_hashes', status: 'unavailable' },
    { check: 'mrz_data_group_consistency', status: 'unavailable' },
  ]);
  assert.deepEqual(calls, { trust: 0, mrz: 0 });
});

test('rejects non-canonical base64 evidence before cryptographic processing', async () => {
  const calls = { trust: 0, mrz: 0 };
  const verifier = createFirstPartyPassportAuthenticityVerifier(dependencies(calls));
  const request = requestWithChip();
  request.passportChip.sodBase64 = 'not-base64';

  assert.deepEqual(await verifier.verify(request), [
    { check: 'sod_signature', status: 'unavailable' },
    { check: 'document_signer_trust', status: 'unavailable' },
    { check: 'data_group_hashes', status: 'unavailable' },
    { check: 'mrz_data_group_consistency', status: 'unavailable' },
  ]);
  assert.deepEqual(calls, { trust: 0, mrz: 0 });
});
