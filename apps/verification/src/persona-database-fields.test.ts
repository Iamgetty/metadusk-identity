import assert from 'node:assert/strict';
import test from 'node:test';
import type { IdentityProfile } from './contracts.js';
import {
  buildPersonaDatabaseVerificationInput,
  PersonaFieldMappingError,
  type PersonaCountryFieldMapping,
} from './persona-database-fields.js';

const referenceId = 'A'.repeat(256);

const profile: IdentityProfile = {
  givenName: 'Ada',
  familyName: 'Byron',
  dateOfBirth: '1815-12-10',
  address: {
    line1: '12 St James Square',
    city: 'London',
    postalCode: 'SW1Y 4LB',
    countryCode: 'GB',
  },
  identifiers: [{ type: 'NIN', value: 'AB123456C', issuingCountry: 'GB' }],
};

const mapping: PersonaCountryFieldMapping = {
  countryCode: 'GB',
  transactionTypeId: 'transaction-type-configured-by-operator',
  identifierType: 'NIN',
  fields: {
    givenName: 'name_first',
    familyName: 'name_last',
    dateOfBirth: 'birthdate',
    addressLine1: 'address_street_1',
    addressCity: 'address_city',
    addressPostalCode: 'address_postal_code',
    addressCountryCode: 'address_country_code',
    identifierValue: 'tax_identification_number',
  },
  required: ['givenName', 'familyName', 'dateOfBirth', 'addressCountryCode'],
};

test('maps validated identity attributes into a private upstream request', () => {
  const result = buildPersonaDatabaseVerificationInput(profile, referenceId, mapping);
  assert.equal(result.transactionTypeId, mapping.transactionTypeId);
  assert.equal(result.referenceId, referenceId);
  assert.deepEqual({ ...result.fields }, {
    name_first: 'Ada',
    name_last: 'Byron',
    birthdate: '1815-12-10',
    address_street_1: '12 St James Square',
    address_city: 'London',
    address_postal_code: 'SW1Y 4LB',
    address_country_code: 'GB',
    tax_identification_number: 'AB123456C',
  });
  assert.equal(Object.getPrototypeOf(result.fields), null);
});

test('accepts the encrypted callback-state reference format within the shared bound', () => {
  const token = 'A'.repeat(256);
  const result = buildPersonaDatabaseVerificationInput(profile, token, mapping);
  assert.equal(result.referenceId, token);
  assert.throws(() => buildPersonaDatabaseVerificationInput(profile, 'A'.repeat(39), mapping), PersonaFieldMappingError);
  assert.throws(() => buildPersonaDatabaseVerificationInput(profile, 'A'.repeat(2049), mapping), PersonaFieldMappingError);
});

test('omits absent optional attributes rather than sending empty values', () => {
  const minimal: IdentityProfile = {
    givenName: 'Ada',
    familyName: 'Byron',
    dateOfBirth: '1815-12-10',
  };
  const result = buildPersonaDatabaseVerificationInput(minimal, referenceId, {
    countryCode: 'NG',
    transactionTypeId: 'ng-database-check',
    fields: {
      givenName: 'name_first',
      familyName: 'name_last',
      dateOfBirth: 'birthdate',
    },
    required: ['givenName', 'familyName', 'dateOfBirth'],
  });
  assert.deepEqual({ ...result.fields }, {
    name_first: 'Ada',
    name_last: 'Byron',
    birthdate: '1815-12-10',
  });
});

test('fails closed when a country-required value is absent', () => {
  assert.throws(() => buildPersonaDatabaseVerificationInput({
    givenName: 'Ada',
    familyName: 'Byron',
    dateOfBirth: '1815-12-10',
  }, referenceId, mapping), PersonaFieldMappingError);
});

test('rejects malformed mapping, duplicate provider fields and unsafe reference IDs', () => {
  assert.throws(() => buildPersonaDatabaseVerificationInput(profile, 'bad/ref', mapping), PersonaFieldMappingError);
  assert.throws(() => buildPersonaDatabaseVerificationInput(profile, referenceId, {
    ...mapping,
    fields: { givenName: 'same_field', familyName: 'same_field', dateOfBirth: 'birthdate' },
  }), PersonaFieldMappingError);
  assert.throws(() => buildPersonaDatabaseVerificationInput(profile, referenceId, {
    ...mapping,
    fields: { ...mapping.fields, givenName: 'name-first' },
  }), PersonaFieldMappingError);
});

test('rejects an address profile when country mapping is incomplete', () => {
  assert.throws(() => buildPersonaDatabaseVerificationInput(profile, referenceId, {
    ...mapping,
    fields: {
      givenName: 'name_first',
      familyName: 'name_last',
      dateOfBirth: 'birthdate',
      addressLine1: 'address_street_1',
    },
    required: ['givenName', 'familyName', 'dateOfBirth'],
  }), PersonaFieldMappingError);
});

test('rejects an address whose country differs from the approved route', () => {
  assert.throws(() => buildPersonaDatabaseVerificationInput({
    ...profile,
    address: { ...profile.address!, countryCode: 'NG' },
  }, referenceId, mapping), PersonaFieldMappingError);
});


test('maps only the exact approved identifier type and issuing country', () => {
  const withOtherIds: IdentityProfile = {
    ...profile,
    identifiers: [
      { type: 'BVN', value: '99887766554', issuingCountry: 'NG' },
      { type: 'NIN', value: 'AB123456C', issuingCountry: 'GB' },
    ],
  };
  const result = buildPersonaDatabaseVerificationInput(withOtherIds, referenceId, mapping);
  assert.equal(result.fields.tax_identification_number, 'AB123456C');
  assert.throws(() => buildPersonaDatabaseVerificationInput({
    ...profile,
    identifiers: [{ type: 'BVN', value: '99887766554', issuingCountry: 'NG' }],
  }, referenceId, mapping), PersonaFieldMappingError);
  assert.throws(() => buildPersonaDatabaseVerificationInput({
    ...profile,
    identifiers: [
      { type: 'NIN', value: 'AB123456C', issuingCountry: 'GB' },
      { type: 'NIN', value: 'XY987654Z', issuingCountry: 'GB' },
    ],
  }, referenceId, mapping), PersonaFieldMappingError);
});

test('requires an explicit identifier type whenever identifier value is mapped', () => {
  const { identifierType: _ignored, ...withoutType } = mapping;
  assert.throws(() => buildPersonaDatabaseVerificationInput(profile, referenceId, withoutType), PersonaFieldMappingError);
});
