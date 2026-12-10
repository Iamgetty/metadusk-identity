import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type { IdentityProfile, VerificationEvidence } from './contracts.js';
import {
  buildPersonaWorkflowInput, createPersonaWorkflowAdapter, type PersonaWorkflowCountryFieldMapping,
} from './persona-workflow-adapter.js';

const profile: IdentityProfile = { givenName: 'Ada', familyName: 'Okafor', dateOfBirth: '1990-04-12' };
const evidence: VerificationEvidence[] = [{
  type: 'government_id_front', mediaType: 'image/jpeg', data: Buffer.from('synthetic-id-front').toString('base64'),
}];
const mapping: PersonaWorkflowCountryFieldMapping = {
  countryCode: 'NG', workflowId: 'wfl_TestWorkflow123', workflowVersionId: 'wfv_SyntheticVersion123', inquiryTemplateId: 'itmpl_SyntheticTemplate123', accountReferenceField: 'mts_account_reference',
  fields: { givenName: 'name_first', familyName: 'name_last', dateOfBirth: 'birthdate' },
  required: ['givenName','familyName','dateOfBirth'],
  evidenceFields: { government_id_front: 'id_front_photo', government_id_back: 'id_back_photo' },
  requiredEvidence: ['government_id_front'],
};

test('maps profile fields and document bytes into API-trigger Workflow fields', () => {
  const input = buildPersonaWorkflowInput(profile, evidence, 'B'.repeat(43), mapping);
  assert.equal(input.workflowId, mapping.workflowId);
  assert.equal(input.accountReferenceId, 'B'.repeat(43));
  assert.equal(input.fields.mts_account_reference, 'B'.repeat(43));
  assert.deepEqual({ ...input.fields }, {
    name_first: 'Ada', name_last: 'Okafor', birthdate: '1990-04-12',
    id_front_photo: { filename: 'government-id-front.jpg', data: evidence[0]!.data },
    mts_callback_state: createHash('sha256').update('metadusk-persona-no-callback-state-v1\0').update('B'.repeat(43)).digest('hex'),
    mts_account_reference: 'B'.repeat(43),
  });
});

test('rejects missing required documents, unmapped evidence and malformed country mappings', () => {
  assert.throws(() => buildPersonaWorkflowInput(profile, [], 'B'.repeat(43), mapping));
  assert.throws(() => buildPersonaWorkflowInput(profile, [{ ...evidence[0]!, type: 'selfie' }], 'B'.repeat(43), mapping));
  assert.throws(() => buildPersonaWorkflowInput(profile, evidence, 'B'.repeat(43), {
    ...mapping, workflowId: 'txntp_NotAWorkflow',
  }));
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
    identityProfile: profile, evidence,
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
    identityProfile: profile, evidence,
  } as never, {
    tenantId: 'tenant-123', verificationId: 'v', policyVersion: 'p', requestedAt: new Date().toISOString(),
    correlationId: 'c', stateEncryptionKey: Buffer.alloc(32), expiresAt: Date.now() + 1000,
  }), /unavailable/);
});
