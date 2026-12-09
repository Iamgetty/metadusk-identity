import assert from 'node:assert/strict';
import test from 'node:test';
import type { IdentityProfile } from './contracts.js';
import { createPersonaDatabaseAdapter } from './persona-database-adapter.js';

const profile: IdentityProfile = {
  givenName: 'Ada',
  familyName: 'Okafor',
  dateOfBirth: '1990-04-12',
};

const mapping = {
  countryCode: 'NG',
  transactionTypeId: 'ng-database-verification',
  fields: {
    givenName: 'name_first',
    familyName: 'name_last',
    dateOfBirth: 'birthdate',
  },
  required: ['givenName', 'familyName', 'dateOfBirth'] as const,
};

test('Persona database adapter is disabled by default and scoped to its country', () => {
  const adapter = createPersonaDatabaseAdapter({
    countryMapping: mapping,
    productIds: ['identity-database'],
    assuranceLevels: ['standard'],
    submitTransaction: async () => {},
  });
  assert.equal(adapter.key, 'persona-database');
  assert.equal(adapter.status, 'disabled');
  assert.deepEqual(adapter.countryCodes, ['NG']);
  assert.deepEqual(adapter.capabilities.verificationKinds, ['government_id']);
});

test('adapter validates an individual government-ID request without evidence', async () => {
  const adapter = createPersonaDatabaseAdapter({
    countryMapping: mapping,
    productIds: ['identity-database'],
    assuranceLevels: ['standard'],
    submitTransaction: async () => {},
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

test('adapter rejects unsupported countries, missing profiles and document evidence', async () => {
  const adapter = createPersonaDatabaseAdapter({
    countryMapping: mapping,
    productIds: ['identity-database'],
    assuranceLevels: ['standard'],
    submitTransaction: async () => {},
  });
  const base = {
    kind: 'government_id' as const,
    countryCode: 'NG',
    subject: { reference: 'subject-1', type: 'individual' as const },
    consent: { captured: true, capturedAt: '2026-12-07T10:00:00.000Z', noticeVersion: 'v1' },
    identityProfile: profile,
    evidence: [],
  };
  await assert.rejects(adapter.validateEvidence({ ...base, countryCode: 'KE' }));
  const { identityProfile: _identityProfile, ...requestWithoutProfile } = base;
  await assert.rejects(adapter.validateEvidence(requestWithoutProfile));
  await assert.rejects(adapter.validateEvidence({ ...base, evidence: [{ type: 'government_id_front', mediaType: 'image/jpeg', data: 'aGVsbG8=' }] }));
});
