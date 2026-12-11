import assert from 'node:assert/strict';
import test from 'node:test';
import { executeStatelessVerification } from './stateless-verification.js';
import { AsyncVerificationStateUnavailableError } from './provider-execution.js';
import { readPersonaVerificationId } from './persona-verification-id.js';
import { createPersonaWorkflowAdapter, type PersonaWorkflowCountryFieldMapping } from './persona-workflow-adapter.js';

const now = new Date('2026-12-10T12:00:00.000Z');
const key = Buffer.alloc(32, 19);
const mapping: PersonaWorkflowCountryFieldMapping = {
  countryCode: 'NG',
  workflowId: 'wfl_SyntheticWorkflow123',
  workflowVersionId: 'wfv_SyntheticVersion123',
  inquiryTemplateId: 'itmpl_SyntheticTemplate123',
  accountReferenceField: 'mts_account_reference',
  countryCodeField: 'country_code',
  idClassField: 'selected_id_class',
  supportedIdClasses: ['National ID'],
  fields: { givenName: 'name_first', familyName: 'name_last', dateOfBirth: 'birthdate' },
  required: ['givenName', 'familyName', 'dateOfBirth'],
  evidenceFields: { government_id_front: 'id_front_photo' },
  requiredEvidence: ['government_id_front'],
};
function makeRequest() { return {
  kind: 'government_id' as const,
  countryCode: 'NG',
  subject: { type: 'individual' as const, reference: 'synthetic-subject-001' },
  consent: { captured: true, capturedAt: '2026-12-10T11:59:00.000Z', noticeVersion: 'v1' },
  identityProfile: { givenName: 'Ada', familyName: 'Okafor', dateOfBirth: '1990-04-12' },
  selectedIdClass: 'National ID' as const,
  evidence: [{
    type: 'government_id_front' as const,
    mediaType: 'image/png' as const,
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  }],
}; }
const registry = {
  version: 'persona-test-v1',
  entries: [{
    countryCode: 'NG' as const,
    productId: 'kyc',
    status: 'live' as const,
    supportedSubjectTypes: ['person' as const],
    assuranceLevels: ['standard'],
    approvedAdapterKeys: ['persona-workflow-ng'],
    policyVersion: 'persona-test-policy-v1',
    effectiveFrom: '2026-12-01T00:00:00.000Z',
    reviewedAt: '2026-12-10T00:00:00.000Z',
    approvals: { legal: true, providerContract: true, security: true, operations: true, privacyAndTransfer: true },
  }],
};

test('Persona Workflow submits and issues a tenant-bound polling ID without callback delivery configuration', async () => {
  let submittedFields: Record<string, unknown> | undefined;
  let submittedReferenceId: string | undefined;
  const adapter = createPersonaWorkflowAdapter({
    countryMapping: mapping,
    productIds: ['kyc'],
    assuranceLevels: ['standard'],
    status: 'enabled',
    adapterKey: 'persona-workflow-ng',
    submitWorkflow: async input => {
      submittedFields = { ...input.fields };
      submittedReferenceId = input.accountReferenceId;
      return 'wfr_SyntheticRun123';
    },
    pollWorkflow: async runId => {
      assert.equal(runId, 'wfr_SyntheticRun123');
      return { status: 'processing' };
    },
  });

  const result = await executeStatelessVerification({
    tenantId: 'tenant-persona-test',
    productId: 'kyc',
    request: makeRequest(),
    registry,
    adapters: [adapter],
    asyncVerificationIdEncryption: { stateEncryptionKey: key, expiresAt: now.getTime() + 60 * 60 * 1000 },
    now: () => new Date(now),
  });

  assert.equal(result.status, 'accepted');
  assert.equal(typeof result.id, 'string');
  assert.ok(submittedFields);
  assert.equal(submittedFields.name_first, 'Ada');
  assert.match(submittedReferenceId ?? '', /^[A-Za-z0-9_-]{40,2048}$/);
  assert.match(String(submittedFields.mts_callback_state ?? ''), /^[a-f0-9]{64}$/,
    'required Persona trigger state is opaque and does not enable callback delivery');
  assert.equal(submittedFields.mts_account_reference, submittedReferenceId,
    'Persona API Trigger must receive the Account Reference ID under the exact configured field key');

  const state = readPersonaVerificationId(key, result.id, 'tenant-persona-test', now.getTime() + 1);
  assert.equal(state.adapterKey, 'persona-workflow-ng');
  assert.equal(state.workflowRunId, 'wfr_SyntheticRun123');
  assert.equal(state.inquiryReferenceId, submittedReferenceId);
  assert.deepEqual(await adapter.pollAsync?.(state.workflowRunId, undefined, state.inquiryReferenceId), { status: 'processing' });
  assert.throws(() => readPersonaVerificationId(key, result.id, 'another-tenant', now.getTime() + 1));
});

test('Persona Workflow fails closed before provider submission when polling-ID encryption is missing', async () => {
  let submitted = false;
  const adapter = createPersonaWorkflowAdapter({
    countryMapping: mapping,
    productIds: ['kyc'],
    assuranceLevels: ['standard'],
    status: 'enabled',
    adapterKey: 'persona-workflow-ng',
    submitWorkflow: async () => { submitted = true; return 'wfr_SyntheticRun123'; },
    pollWorkflow: async () => ({ status: 'processing' }),
  });
  await assert.rejects(executeStatelessVerification({
    tenantId: 'tenant-persona-test',
    productId: 'kyc',
    request: makeRequest(),
    registry,
    adapters: [adapter],
    now: () => new Date(now),
  }), AsyncVerificationStateUnavailableError);
  assert.equal(submitted, false);
});
