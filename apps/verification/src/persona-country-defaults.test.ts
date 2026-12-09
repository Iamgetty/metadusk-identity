import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaEightCountryDefaultMappings, PERSONA_DATABASE_FIELD_KEYS, PERSONA_DOCUMENTED_COUNTRY_IDENTIFIER_INPUTS } from './persona-country-defaults.js';

test('creates isolated default Persona mappings for all eight launch countries', () => {
  const mappings = createPersonaEightCountryDefaultMappings('txntp_sandbox_configured');
  assert.deepEqual(mappings.map(mapping => mapping.countryCode), [
    'NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN',
  ]);
  assert.equal(mappings.length, 8);
  assert.ok(mappings.every(mapping => mapping.transactionTypeId === 'txntp_sandbox_configured'));
  assert.ok(mappings.every(mapping => mapping.fields.givenName === 'name_first'));
  assert.ok(mappings.every(mapping => mapping.fields.familyName === 'name_last'));
  assert.ok(mappings.every(mapping => mapping.fields.dateOfBirth === 'birthdate'));
  assert.ok(mappings.every(mapping => mapping.fields.addressCountryCode === 'address_country_code'));
  assert.ok(mappings.every(mapping => mapping.required.includes('givenName')));
  assert.ok(mappings.every(mapping => mapping.required.includes('familyName')));
  assert.ok(mappings.every(mapping => mapping.required.includes('dateOfBirth')));
  assert.ok(mappings.every(mapping => mapping.required.includes('addressCountryCode')));
  assert.ok(mappings.every(mapping => mapping.fields.identifierValue === undefined));
});

test('uses only Persona Database Verification documented field keys', () => {
  assert.deepEqual(PERSONA_DATABASE_FIELD_KEYS, {
    givenName: 'name_first',
    middleName: 'name_middle',
    familyName: 'name_last',
    dateOfBirth: 'birthdate',
    addressLine1: 'address_street_1',
    addressLine2: 'address_street_2',
    addressCity: 'address_city',
    addressRegion: 'address_subdivision',
    addressPostalCode: 'address_postal_code',
    addressCountryCode: 'address_country_code',
  });
});

test('records only country identifier choices explicitly published by Persona', () => {
  assert.deepEqual(PERSONA_DOCUMENTED_COUNTRY_IDENTIFIER_INPUTS.NG, [
    "Driver's License Number",
    'Voter Identification Number',
    'Bank Verification Number (BVN)',
    'National Identity Number (NIN)',
    'Virtual National Identity Number (VNIN)',
  ]);
  assert.deepEqual(PERSONA_DOCUMENTED_COUNTRY_IDENTIFIER_INPUTS.KE, [
    'Kitambulisho',
    'Passport Number',
    'Alien Card Number',
  ]);
  assert.deepEqual(PERSONA_DOCUMENTED_COUNTRY_IDENTIFIER_INPUTS.ZA, [
    'South African Identification Number',
  ]);
  for (const countryCode of ['GH', 'EG', 'UG', 'RW', 'SN'] as const) {
    assert.deepEqual(PERSONA_DOCUMENTED_COUNTRY_IDENTIFIER_INPUTS[countryCode], []);
  }
});

test('rejects a missing or malformed configured Persona transaction type ID', () => {
  for (const value of ['', 'bad/id', 'x'.repeat(129)]) {
    assert.throws(() => createPersonaEightCountryDefaultMappings(value));
  }
});
