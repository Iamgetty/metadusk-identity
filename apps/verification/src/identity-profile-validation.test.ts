import assert from 'node:assert/strict';
import test from 'node:test';
import { IdentityProfileValidationError, validateIdentityProfile } from './identity-profile-validation.js';

const valid = {
  givenName: 'Ada',
  middleName: 'Lovelace',
  familyName: 'Byron',
  dateOfBirth: '1815-12-10',
  address: {
    line1: '12 St James Square',
    city: 'London',
    region: 'Greater London',
    postalCode: 'SW1Y 4LB',
    countryCode: 'GB',
  },
  identifiers: [
    { type: 'NIN', value: 'AB123456C', issuingCountry: 'GB' },
  ],
};

test('accepts and copies a valid provider-neutral identity profile', () => {
  const result = validateIdentityProfile(valid);
  assert.deepEqual(result, valid);
  assert.notEqual(result, valid);
  assert.notEqual(result.address, valid.address);
  assert.notEqual(result.identifiers, valid.identifiers);
});

test('accepts a minimal profile without optional address or identifiers', () => {
  assert.deepEqual(validateIdentityProfile({
    givenName: 'Ada',
    familyName: 'Byron',
    dateOfBirth: '1815-12-10',
  }), {
    givenName: 'Ada',
    familyName: 'Byron',
    dateOfBirth: '1815-12-10',
  });
});

test('rejects unknown top-level and nested fields', () => {
  assert.throws(() => validateIdentityProfile({ ...valid, provider: 'persona' }), IdentityProfileValidationError);
  assert.throws(() => validateIdentityProfile({
    ...valid,
    address: { ...valid.address, providerAddressId: 'external-id' },
  }), IdentityProfileValidationError);
  assert.throws(() => validateIdentityProfile({
    ...valid,
    identifiers: [{ ...valid.identifiers[0], provider: 'external' }],
  }), IdentityProfileValidationError);
});

test('rejects invalid dates, names, country codes and oversized values', () => {
  assert.throws(() => validateIdentityProfile({ ...valid, dateOfBirth: '1815-02-30' }), IdentityProfileValidationError);
  assert.throws(() => validateIdentityProfile({ ...valid, dateOfBirth: '1815-2-3' }), IdentityProfileValidationError);
  assert.throws(() => validateIdentityProfile({ ...valid, givenName: 'Ada\\n' }), IdentityProfileValidationError);
  assert.throws(() => validateIdentityProfile({
    ...valid,
    address: { ...valid.address, countryCode: 'GBR' },
  }), IdentityProfileValidationError);
  assert.throws(() => validateIdentityProfile({
    ...valid,
    familyName: 'x'.repeat(101),
  }), IdentityProfileValidationError);
});

test('rejects duplicate identifier type and issuing-country pairs', () => {
  assert.throws(() => validateIdentityProfile({
    ...valid,
    identifiers: [
      { type: 'NIN', value: 'AB123456C', issuingCountry: 'GB' },
      { type: 'NIN', value: 'ZZ987654A', issuingCountry: 'GB' },
    ],
  }), IdentityProfileValidationError);
});

test('rejects empty, excessive and malformed identifier collections', () => {
  assert.throws(() => validateIdentityProfile({ ...valid, identifiers: [] }), IdentityProfileValidationError);
  assert.throws(() => validateIdentityProfile({
    ...valid,
    identifiers: Array.from({ length: 5 }, (_, index) => ({
      type: 'ID_' + index,
      value: 'ID-' + index,
      issuingCountry: 'GB',
    })),
  }), IdentityProfileValidationError);
});

test('rejects a date of birth later than the request clock', () => {
  assert.throws(
    () => validateIdentityProfile({ ...valid, dateOfBirth: '2027-01-01' }, new Date('2026-12-07T00:00:00.000Z')),
    IdentityProfileValidationError,
  );
});
