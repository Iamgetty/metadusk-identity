import { createHash } from 'node:crypto';
import { createPersonaAttemptAccountReferenceId } from './persona-verification-id.js';
import type {
  CreateVerificationRequest, IdentityProfile, VerificationEvidence,
  VerificationEvidenceType, VerificationKind,
} from './contracts.js';
import type {
  ProviderAdapter, ProviderAdapterCheckResult, ProviderAsyncSubmissionContext, ProviderVerificationContext,
} from './provider-adapter.js';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { isMtsInitialLaunchCountry, type MtsInitialLaunchCountryCode } from './mts-launch-countries.js';
import type { PersonaWorkflowRunInput } from './persona-workflow-run-client.js';

export type PersonaWorkflowIdentityAttribute =
  | 'givenName' | 'middleName' | 'familyName' | 'dateOfBirth'
  | 'addressLine1' | 'addressLine2' | 'addressCity' | 'addressRegion'
  | 'addressPostalCode' | 'addressCountryCode' | 'identifierValue';

export interface PersonaWorkflowCountryFieldMapping {
  countryCode: MtsInitialLaunchCountryCode;
  workflowId: string;
  workflowVersionId: string;
  inquiryTemplateId: string;
  accountReferenceField: string;
  countryCodeField: string;
  idClassField: string;
  supportedIdClasses: readonly string[];
  fields: Readonly<Partial<Record<PersonaWorkflowIdentityAttribute, string>>>;
  required: readonly PersonaWorkflowIdentityAttribute[];
  evidenceFields: Readonly<Partial<Record<VerificationEvidenceType, string>>>;
  requiredEvidence: readonly VerificationEvidenceType[];
  identifierType?: string;
}

export type PersonaWorkflowSubmitter = (input: PersonaWorkflowRunInput, signal?: AbortSignal) => Promise<string>;
export type PersonaWorkflowPoller = (workflowRunId: string, inquiryReferenceId: string, signal?: AbortSignal) => Promise<{ status: 'processing' | 'completed'; outcome?: 'verified' | 'not_verified' }>;
export interface PersonaWorkflowAdapterOptions {
  countryMapping: PersonaWorkflowCountryFieldMapping;
  productIds: readonly string[];
  assuranceLevels: readonly string[];
  submitWorkflow: PersonaWorkflowSubmitter;
  pollWorkflow: PersonaWorkflowPoller;
  status?: 'enabled' | 'disabled';
  adapterKey?: string;
}

const ATTRIBUTES: readonly PersonaWorkflowIdentityAttribute[] = [
  'givenName','middleName','familyName','dateOfBirth','addressLine1','addressLine2',
  'addressCity','addressRegion','addressPostalCode','addressCountryCode','identifierValue',
];
const EVIDENCE_TYPES: readonly VerificationEvidenceType[] = [
  'government_id_front','government_id_back','selfie','selfie_center','selfie_left','selfie_right','business_registration',
];
const KINDS: readonly VerificationKind[] = ['government_id'];
const PRODUCT = /^[a-z][a-z0-9-]{1,63}$/;
const ASSURANCE = /^[a-z][a-z0-9_-]{0,31}$/;
const FIELD = /^[a-z][a-z0-9_]{0,63}$/;
const ADAPTER_KEY = /^[a-z][a-z0-9-]{1,63}$/;

function readAttribute(profile: IdentityProfile, key: PersonaWorkflowIdentityAttribute,
  identifierType?: string, countryCode?: string): string | undefined {
  switch (key) {
    case 'givenName': return profile.givenName;
    case 'middleName': return profile.middleName;
    case 'familyName': return profile.familyName;
    case 'dateOfBirth': return profile.dateOfBirth;
    case 'addressLine1': return profile.address?.line1;
    case 'addressLine2': return profile.address?.line2;
    case 'addressCity': return profile.address?.city;
    case 'addressRegion': return profile.address?.region;
    case 'addressPostalCode': return profile.address?.postalCode;
    case 'addressCountryCode': return profile.address?.countryCode;
    case 'identifierValue': {
      if (!identifierType || !countryCode || !profile.identifiers) return undefined;
      const matches = profile.identifiers.filter(item => item.type === identifierType && item.issuingCountry === countryCode);
      return matches.length === 1 ? matches[0]?.value : undefined;
    }
  }
}
function extension(mediaType: VerificationEvidence['mediaType']): string {
  return mediaType === 'image/jpeg' ? 'jpg' : mediaType === 'image/png' ? 'png' : 'pdf';
}

/** Maps validated MTS profile fields and document bytes to Persona's API-trigger file-value contract. */
export function buildPersonaWorkflowInput(
  profile: IdentityProfile,
  evidence: readonly VerificationEvidence[],
  accountReferenceId: string,
  mapping: PersonaWorkflowCountryFieldMapping,
  selectedIdClass: string,
): PersonaWorkflowRunInput {
  if (!mapping || !isMtsInitialLaunchCountry(mapping.countryCode) ||
      !/^wfl_[A-Za-z0-9]+$/.test(mapping.workflowId) ||
      !/^wfv_[A-Za-z0-9]+$/.test(mapping.workflowVersionId) ||
      !/^itmpl_[A-Za-z0-9]+$/.test(mapping.inquiryTemplateId) ||
      !FIELD.test(mapping.accountReferenceField) || !FIELD.test(mapping.countryCodeField) || !FIELD.test(mapping.idClassField) ||
      !Array.isArray(mapping.supportedIdClasses) || mapping.supportedIdClasses.length < 1 || mapping.supportedIdClasses.length > 32 ||
      mapping.supportedIdClasses.some(value => typeof value !== 'string' || !/^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(value)) ||
      new Set(mapping.supportedIdClasses).size !== mapping.supportedIdClasses.length ||
      typeof selectedIdClass !== 'string' || !mapping.supportedIdClasses.includes(selectedIdClass) ||
      !/^[A-Za-z0-9_-]{40,128}$/.test(accountReferenceId) ||
      !mapping.fields || !mapping.evidenceFields ||
      !Array.isArray(mapping.required) || mapping.required.length < 1 ||
      mapping.required.some(key => !ATTRIBUTES.includes(key)) ||
      new Set(mapping.required).size !== mapping.required.length ||
      !Array.isArray(mapping.requiredEvidence) || mapping.requiredEvidence.length < 1 ||
      mapping.requiredEvidence.some(key => !EVIDENCE_TYPES.includes(key)) ||
      new Set(mapping.requiredEvidence).size !== mapping.requiredEvidence.length ||
      (mapping.identifierType !== undefined &&
        (typeof mapping.identifierType !== 'string' || !/^[A-Z][A-Z0-9_-]{1,31}$/.test(mapping.identifierType))) ||
      (Object.prototype.hasOwnProperty.call(mapping.fields, 'identifierValue') !== (mapping.identifierType !== undefined))) {
    throw new Error('The configured Persona Workflow fields are unavailable.');
  }
  const profileEntries = Object.entries(mapping.fields) as [PersonaWorkflowIdentityAttribute, string][];
  const evidenceEntries = Object.entries(mapping.evidenceFields) as [VerificationEvidenceType, string][];
  const allFields = [...profileEntries, ...evidenceEntries];
  if (profileEntries.length < 3 || profileEntries.length > ATTRIBUTES.length ||
      profileEntries.some(([key, field]) => !ATTRIBUTES.includes(key) || !FIELD.test(field)) ||
      evidenceEntries.length < 1 || evidenceEntries.some(([key, field]) =>
        !EVIDENCE_TYPES.includes(key) || !FIELD.test(field)) ||
      new Set([...allFields.map(([, field]) => field), mapping.accountReferenceField, mapping.countryCodeField, mapping.idClassField]).size !== allFields.length + 3 ||
      [...allFields.map(([, field]) => field), mapping.accountReferenceField, mapping.countryCodeField, mapping.idClassField].includes('mts_callback_state') ||
      mapping.required.some(key => !Object.prototype.hasOwnProperty.call(mapping.fields, key)) ||
      mapping.requiredEvidence.some(key => !Object.prototype.hasOwnProperty.call(mapping.evidenceFields, key))) {
    throw new Error('The configured Persona Workflow fields are unavailable.');
  }
  if (!Array.isArray(evidence) || evidence.length < 1 || evidence.length > EVIDENCE_TYPES.length ||
      evidence.some(item => !item || !EVIDENCE_TYPES.includes(item.type) ||
        typeof item.data !== 'string' || !mapping.evidenceFields[item.type as VerificationEvidenceType]) ||
      new Set(evidence.map(item => item.type)).size !== evidence.length ||
      mapping.requiredEvidence.some(type => !evidence.some(item => item.type === type))) {
    throw new Error('The submitted identity evidence is unavailable.');
  }

  const fields: Record<string, string | { filename: string; data: string }> = Object.create(null) as Record<string, string | { filename: string; data: string }>;
  for (const [attribute, providerField] of profileEntries) {
    const value = readAttribute(profile, attribute, mapping.identifierType, mapping.countryCode);
    if (attribute === 'identifierValue' && value === undefined) throw new Error('The configured Persona Workflow fields are unavailable.');
    if (value !== undefined) fields[providerField] = value;
  }
  for (const required of mapping.required) {
    const field = mapping.fields[required as PersonaWorkflowIdentityAttribute];
    if (!field || typeof fields[field] !== 'string' || !(fields[field] as string).length) {
      throw new Error('The configured Persona Workflow fields are unavailable.');
    }
  }
  if (profile.address && (!mapping.fields.addressCountryCode || profile.address.countryCode !== mapping.countryCode)) {
    throw new Error('The configured Persona Workflow fields are unavailable.');
  }
  // Required by the published trigger schema; opaque and inert, with no callback delivery.
  fields.mts_callback_state = createHash('sha256')
    .update('metadusk-persona-no-callback-state-v1\0')
    .update(accountReferenceId)
    .digest('hex');
  fields[mapping.countryCodeField] = mapping.countryCode;
  fields[mapping.idClassField] = selectedIdClass;
  fields[mapping.accountReferenceField] = accountReferenceId;
  for (const item of evidence) {
    const field = mapping.evidenceFields[item.type as VerificationEvidenceType]!;
    fields[field] = {
      filename: item.type.replace(/_/g, '-') + '.' + extension(item.mediaType),
      data: item.data,
    };
  }
  return {
    workflowId: mapping.workflowId,
    workflowVersionId: mapping.workflowVersionId,
    accountReferenceField: mapping.accountReferenceField,
    accountReferenceId,
    fields,
  };
}

/** API-triggered Persona Workflow adapter. No Persona UI, Inquiry or Transaction is created by MTS. */
export function createPersonaWorkflowAdapter(options: PersonaWorkflowAdapterOptions): ProviderAdapter & {
  readonly adapterKey: string;
  readonly countryCodes: readonly MtsInitialLaunchCountryCode[];
  readonly productIds: readonly string[];
  readonly assuranceLevels: readonly string[];
  readonly status: 'enabled' | 'disabled';
} {
  const mapping = options?.countryMapping;
  if (!mapping || !isMtsInitialLaunchCountry(mapping.countryCode) ||
      !/^wfl_[A-Za-z0-9]+$/.test(mapping.workflowId) ||
      !/^wfv_[A-Za-z0-9]+$/.test(mapping.workflowVersionId) ||
      !/^itmpl_[A-Za-z0-9]+$/.test(mapping.inquiryTemplateId) ||
      !FIELD.test(mapping.accountReferenceField) ||
      !Array.isArray(options.productIds) || options.productIds.length < 1 || options.productIds.length > 64 ||
      options.productIds.some(value => typeof value !== 'string' || !PRODUCT.test(value)) ||
      new Set(options.productIds).size !== options.productIds.length ||
      !Array.isArray(options.assuranceLevels) || options.assuranceLevels.length < 1 || options.assuranceLevels.length > 16 ||
      options.assuranceLevels.some(value => typeof value !== 'string' || !ASSURANCE.test(value)) ||
      new Set(options.assuranceLevels).size !== options.assuranceLevels.length ||
      typeof options.submitWorkflow !== 'function' || typeof options.pollWorkflow !== 'function' ||
      (options.adapterKey !== undefined && (typeof options.adapterKey !== 'string' || !ADAPTER_KEY.test(options.adapterKey))) ||
      (options.status !== undefined && options.status !== 'enabled' && options.status !== 'disabled')) {
    throw new TypeError('The internal Persona Workflow adapter configuration is invalid.');
  }
  const status = options.status ?? 'disabled';
  const adapterKey = options.adapterKey ?? 'persona-workflow';
  const countryCodes = Object.freeze([mapping.countryCode]);
  const productIds = Object.freeze([...options.productIds]);
  const assuranceLevels = Object.freeze([...options.assuranceLevels]);
  const validateRequest = (request: CreateVerificationRequest): void => {
    if (!request || request.kind !== 'government_id' || request.subject.type !== 'individual' ||
        request.countryCode !== mapping.countryCode || !request.identityProfile) {
      throw new Error('The submitted identity profile is not supported.');
    }
    if (!request.selectedIdClass) throw new Error('The selected government ID class is unavailable.');
    const preview = buildPersonaWorkflowInput(request.identityProfile, request.evidence, 'B'.repeat(43), mapping, request.selectedIdClass);
    clearSensitiveMemory(preview);
  };
  const adapter: ProviderAdapter & {
    readonly adapterKey: string;
    readonly countryCodes: readonly MtsInitialLaunchCountryCode[];
    readonly productIds: readonly string[];
    readonly assuranceLevels: readonly string[];
    readonly status: 'enabled' | 'disabled';
  } = {
    key: adapterKey, adapterKey, countryCodes, productIds, assuranceLevels, status,
    capabilities: Object.freeze({ countryCodes, verificationKinds: KINDS }),
    async validateEvidence(request) { validateRequest(request); },
    async verify(_request: CreateVerificationRequest, _context: ProviderVerificationContext): Promise<ProviderAdapterCheckResult> {
      throw new Error('Persona Workflow verification requires asynchronous submission.');
    },
    async submitAsync(request: CreateVerificationRequest, context: ProviderAsyncSubmissionContext, signal?: AbortSignal): Promise<string> {
      if (status !== 'enabled') throw new Error('Persona verification is unavailable.');
      validateRequest(request);
      const accountReferenceId = createPersonaAttemptAccountReferenceId(context.tenantId, request.subject.reference, context.correlationId);
      const workflowInput = buildPersonaWorkflowInput(request.identityProfile!, request.evidence, accountReferenceId, mapping, request.selectedIdClass!);
      try {
        return await options.submitWorkflow(workflowInput, signal);
      } finally {
        clearSensitiveMemory(workflowInput);
      }
    },
    async pollAsync(providerRunId: string, signal?: AbortSignal, inquiryReferenceId?: string) {
      if (!inquiryReferenceId) throw new Error('Persona Inquiry correlation is unavailable.');
      return options.pollWorkflow(providerRunId, inquiryReferenceId, signal);
    },
  };
  return Object.freeze(adapter);
}
