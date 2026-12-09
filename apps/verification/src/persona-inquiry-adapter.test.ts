import assert from 'node:assert/strict';
import test from 'node:test';
import type { IdentityProfile } from './contracts.js';
import {
  buildPersonaInquiryInput,
  createPersonaInquiryAdapter,
  type PersonaInquiryCountryFieldMapping,
} from './persona-inquiry-adapter.js';

const profile: IdentityProfile = {
  givenName: 'Ada',
  familyName: 'Okafor',
  dateOfBirth: '1990-04-12',
};
const mapping: PersonaInquiryCountryFieldMapping = {
  countryCode: 'NG',
  inquiryTemplateId: 'itmpl_SyntheticTemplate123',
  fields: {
    givenName: 'name-first',
    familyName: 'name-last',
    dateOfBirth: 'birthdate',
  },
  required: ['givenName', 'familyName', 'dateOfBirth'],
};
const referenceId = 'A'.repeat(256);

test('builds API Inquiry input using only the configured template field names', () => {
  const input = buildPersonaInquiryInput(profile, referenceId, mapping);
  assert.equal(input.inquiryTemplateId, mapping.inquiryTemplateId);
  assert.equal(input.referenceId, referenceId);
  assert.deepEqual({ ...input.fields }, {
    'name-first': 'Ada',
    'name-last': 'Okafor',
    birthdate: '1990-04-12',
  });
});

test('fails closed for non-Inquiry template IDs, malformed field names and missing required values', () => {
  assert.throws(() => buildPersonaInquiryInput(profile, referenceId, {
    ...mapping, inquiryTemplateId: 'txntp_not_an_inquiry_template',
  }));
  assert.throws(() => buildPersonaInquiryInput(profile, referenceId, {
    ...mapping, fields: { ...mapping.fields, givenName: 'name_first' },
  }));
  assert.throws(() => buildPersonaInquiryInput({ ...profile, dateOfBirth: '' }, referenceId, mapping));
});

test('maps only the explicitly configured identifier type and issuing country', () => {
  const withIdentifier: IdentityProfile = {
    ...profile,
    identifiers: [{ type: 'NIN', value: '12345678901', issuingCountry: 'NG' }],
  };
  const identifierMapping: PersonaInquiryCountryFieldMapping = {
    ...mapping,
    identifierType: 'NIN',
    fields: { ...mapping.fields, identifierValue: 'national-id-number' },
    required: [...mapping.required, 'identifierValue'],
  };
  const result = buildPersonaInquiryInput(withIdentifier, referenceId, identifierMapping);
  assert.equal(result.fields?.['national-id-number'], '12345678901');
  assert.throws(() => buildPersonaInquiryInput({
    ...withIdentifier,
    identifiers: [{ type: 'BVN', value: '12345678901', issuingCountry: 'NG' }],
  }, referenceId, identifierMapping));
});

test('Inquiry adapter is disabled by default and scoped to the configured country', () => {
  const adapter = createPersonaInquiryAdapter({
    countryMapping: mapping,
    productIds: ['kyc'],
    assuranceLevels: ['standard'],
    submitInquiry: async () => {},
  });
  assert.equal(adapter.key, 'persona-inquiry');
  assert.equal(adapter.status, 'disabled');
  assert.deepEqual(adapter.countryCodes, ['NG']);
  assert.deepEqual(adapter.capabilities.verificationKinds, ['government_id']);
});

test('Inquiry adapter validates the Metadusk-owned identity profile contract', async () => {
  const adapter = createPersonaInquiryAdapter({
    countryMapping: mapping,
    productIds: ['kyc'],
    assuranceLevels: ['standard'],
    submitInquiry: async () => {},
  });
  await adapter.validateEvidence({
    kind: 'government_id',
    countryCode: 'NG',
    subject: { reference: 'subject-1', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-12-07T10:00:00.000Z', noticeVersion: 'v1' },
    identityProfile: profile,
    evidence: [],
  });
});
