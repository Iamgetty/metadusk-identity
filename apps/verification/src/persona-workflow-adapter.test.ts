import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { GOVERNMENT_ID_CLASSES, type IdentityProfile, type VerificationEvidence } from './contracts.js';
import {
  buildPersonaWorkflowInput, createPersonaWorkflowAdapter, type PersonaWorkflowCountryFieldMapping,
} from './persona-workflow-adapter.js';

const profile: IdentityProfile = { givenName: 'Ada', familyName: 'Okafor', dateOfBirth: '1990-04-12' };
const evidence: VerificationEvidence[] = [{
  type: 'government_id_front', mediaType: 'image/jpeg', data: Buffer.from('synthetic-id-front').toString('base64'),
}, ...(['government_id_back','selfie_center','selfie_left','selfie_right'] as const).map(type => ({ type, mediaType: 'image/jpeg' as const, data: Buffer.from('synthetic-' + type).toString('base64') }))];
const mapping: PersonaWorkflowCountryFieldMapping = {
  countryCode: 'NG', workflowId: 'wfl_TestWorkflow123', workflowVersionId: 'wfv_SyntheticVersion123', inquiryTemplateId: 'itmpl_SyntheticTemplate123', accountReferenceField: 'mts_account_reference', countryCodeField: 'country_code', idClassField: 'selected_id_class', supportedIdClasses: [...GOVERNMENT_ID_CLASSES],
  fields: { givenName: 'name_first', familyName: 'name_last', dateOfBirth: 'birthdate' },
  required: ['givenName','familyName','dateOfBirth'],
  evidenceFields: { government_id_front: 'front_photo', government_id_back: 'back_photo', selfie_center: 'center_photo', selfie_left: 'left_photo', selfie_right: 'right_photo' },
  requiredEvidence: ['government_id_front','government_id_back','selfie_center','selfie_left','selfie_right'],
};

test('exports all nine canonical government ID classes', () => {
  assert.deepEqual(GOVERNMENT_ID_CLASSES, ['Passport','Driver’s Licence','Voter’s Card','National ID','Passport Card','Permanent Resident Card','Non-Citizen Travel Documents','Visa','Work Permit']);
});

test('maps profile fields and document bytes into API-trigger Workflow fields', () => {
  const input = buildPersonaWorkflowInput(profile, evidence, 'B'.repeat(43), mapping, 'National ID');
  assert.equal(input.workflowId, mapping.workflowId);
  assert.equal(input.accountReferenceId, 'B'.repeat(43));
  assert.equal(input.fields.mts_account_reference, 'B'.repeat(43));
  assert.deepEqual({ ...input.fields }, {
    name_first: 'Ada', name_last: 'Okafor', birthdate: '1990-04-12',
    front_photo: { filename: 'government-id-front.jpg', data: evidence[0]!.data },
    back_photo: { filename: 'government-id-back.jpg', data: evidence[1]!.data },
    center_photo: { filename: 'selfie-center.jpg', data: evidence[2]!.data },
    left_photo: { filename: 'selfie-left.jpg', data: evidence[3]!.data },
    right_photo: { filename: 'selfie-right.jpg', data: evidence[4]!.data },
    country_code: 'NG', selected_id_class: 'National ID',
    mts_callback_state: createHash('sha256').update('metadusk-persona-no-callback-state-v1\0').update('B'.repeat(43)).digest('hex'),
    mts_account_reference: 'B'.repeat(43),
  });
});


test('maps only the seven product-owner-confirmed Persona template fields without inventing profile fields', () => {
  const confirmedMapping: PersonaWorkflowCountryFieldMapping = {
    ...mapping,
    fields: {},
    required: [],
  };
  const input = buildPersonaWorkflowInput({} as IdentityProfile, evidence, 'B'.repeat(43), confirmedMapping, 'National ID');
  assert.deepEqual(Object.keys(input.fields).sort(), [
    'back_photo', 'center_photo', 'country_code', 'front_photo', 'left_photo',
    'mts_account_reference', 'mts_callback_state', 'right_photo', 'selected_id_class',
  ]);
  assert.equal(input.fields.country_code, 'NG');
  assert.equal(input.fields.selected_id_class, 'National ID');
  assert.equal((input.fields.front_photo as { filename: string }).filename, 'government-id-front.jpg');
  assert.equal((input.fields.back_photo as { filename: string }).filename, 'government-id-back.jpg');
  assert.equal((input.fields.center_photo as { filename: string }).filename, 'selfie-center.jpg');
  assert.equal((input.fields.left_photo as { filename: string }).filename, 'selfie-left.jpg');
  assert.equal((input.fields.right_photo as { filename: string }).filename, 'selfie-right.jpg');
});

test('rejects missing required documents, unmapped evidence and malformed country mappings', () => {
  assert.throws(() => buildPersonaWorkflowInput(profile, [], 'B'.repeat(43), mapping, 'National ID'));
  assert.throws(() => buildPersonaWorkflowInput(profile, evidence, 'B'.repeat(43), mapping, 'Unknown ID'));
  assert.throws(() => buildPersonaWorkflowInput(profile, [{ ...evidence[0]!, type: 'selfie' }], 'B'.repeat(43), mapping, 'National ID'));
  assert.throws(() => buildPersonaWorkflowInput(profile, evidence, 'B'.repeat(43), {
    ...mapping, workflowId: 'txntp_NotAWorkflow',
  }, 'National ID'));
});

test('Persona Workflow adapter is disabled by default and supports government-ID evidence', async () => {
  const adapter = createPersonaWorkflowAdapter({
    countryMapping: mapping, productIds: ['kyc'], assuranceLevels: ['standard'], submitWorkflow: async () => 'wfr_TestRun123', pollWorkflow: async () => ({ status: 'completed', outcome: 'not_verified' }),
  });
  assert.equal(adapter.status, 'disabled');
  assert.deepEqual(adapter.countryCodes, ['NG']);
  await adapter.validateEvidence({
    kind: 'government_id', countryCode: 'NG',
    subject: { reference: 'subject-1', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-12-10T08:00:00.000Z', noticeVersion: 'v1' },
    identityProfile: profile, selectedIdClass: 'National ID', evidence,
  });
});


test('Persona Workflow adapter exposes status polling without enabling submission', async () => {
  const adapter = createPersonaWorkflowAdapter({
    countryMapping: mapping, productIds: ['kyc'], assuranceLevels: ['standard'],
    submitWorkflow: async () => 'wfr_TestRun123',
    pollWorkflow: async (runId, referenceId) => ({ status: runId === 'wfr_TestRun123' && referenceId === 'A'.repeat(43) ? 'completed' : 'processing', outcome: 'not_verified' }),
  });
  assert.equal(adapter.status, 'disabled');
  assert.deepEqual(await adapter.pollAsync?.('wfr_TestRun123', undefined, 'A'.repeat(43)), { status: 'completed', outcome: 'not_verified' });
  assert.ok(adapter.submitAsync);
  await assert.rejects(adapter.submitAsync({
    kind: 'government_id', countryCode: 'NG', subject: { reference: 's', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-12-10T08:00:00.000Z', noticeVersion: 'v1' },
    identityProfile: profile, selectedIdClass: 'National ID', evidence,
  } as never, {
    tenantId: 'tenant-123', verificationId: 'v', policyVersion: 'p', requestedAt: new Date().toISOString(),
    correlationId: 'c', stateEncryptionKey: Buffer.alloc(32), expiresAt: Date.now() + 1000,
  }), /unavailable/);
});
