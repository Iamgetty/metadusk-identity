import { VERIFICATION_KINDS } from './contracts.js';
import { requiredScopeForProduct, isSupportedOperationScope } from './scope-catalogue.js';

/**
 * Product-level implementation and release capability registry.
 *
 * A request contract is not a provider integration, jurisdiction approval or
 * operational entitlement. The registry deliberately reports those states
 * separately so API consumers cannot mistake a supported request shape for a
 * live verification route.
 */
export type ProductImplementationStatus = 'partial' | 'contract_only';
export type ProductProviderStatus = 'not_configured';
export type ProductOperationalStatus = 'disabled';
export type ProductSubjectType = 'individual' | 'business' | 'transaction';
export type ProductEvidencePolicy = 'required' | 'reference_only' | 'transaction_context';

export interface ProductCapability {
  id: string;
  implementationStatus: ProductImplementationStatus;
  providerIntegrationStatus: ProductProviderStatus;
  operationalStatus: ProductOperationalStatus;
  requiredScope: string;
  supportedOperations: readonly string[];
  supportedVerificationKinds: readonly string[];
  supportedSubjectTypes: readonly ProductSubjectType[];
  evidencePolicy: ProductEvidencePolicy;
  consentRequired: true;
  countryApprovalRequired: true;
  providerApprovalRequired: true;
  customerDataRetention: 'none';
  notes: string;
}

const capability = (
  id: string,
  implementationStatus: ProductImplementationStatus,
  kinds: readonly string[],
  subjectTypes: readonly ProductSubjectType[],
  evidencePolicy: ProductEvidencePolicy,
  notes: string,
): ProductCapability => {
  const requiredScope = requiredScopeForProduct(id);
  return Object.freeze({
    id,
    implementationStatus,
    providerIntegrationStatus: 'not_configured',
    operationalStatus: 'disabled',
    requiredScope,
    supportedOperations: Object.freeze([requiredScope]),
    supportedVerificationKinds: Object.freeze([...kinds]),
    supportedSubjectTypes: Object.freeze([...subjectTypes]),
    evidencePolicy,
    consentRequired: true,
    countryApprovalRequired: true,
    providerApprovalRequired: true,
    customerDataRetention: 'none',
    notes,
  });
};

export const PRODUCT_CAPABILITIES: readonly ProductCapability[] = Object.freeze([
  capability('kyc', 'partial',
    ['individual_identity', 'government_id', 'face_match', 'liveness'], ['individual'], 'required',
    'Request validation, document parsing and selected MRZ/passport processing exist. Government-ID-number checks may resolve source attributes from the customer authority without uploading an image. Approved document-authenticity providers and production qualification are not connected.'),
  capability('kyb', 'partial',
    ['business_registry', 'business_ownership'], ['business'], 'required',
    'Request contracts and provider routing exist. Registry, legal-entity and beneficial-ownership providers are not connected or qualified.'),
  capability('aml', 'contract_only',
    ['aml_screening'], ['individual', 'business'], 'reference_only',
    'The request contract and scoped orchestration path exist. Screening data sources, matching policy, review workflows and an approved provider are not implemented.'),
  capability('sanctions', 'contract_only',
    ['sanctions_screening'], ['individual', 'business'], 'reference_only',
    'The request contract and scoped orchestration path exist. Licensed list sources, refresh controls, matching and adjudication are not implemented.'),
  capability('pep', 'contract_only',
    ['pep_screening'], ['individual', 'business'], 'reference_only',
    'The request contract and scoped orchestration path exist. PEP data sources, classification, refresh and review workflows are not implemented.'),
  capability('age-verification', 'contract_only',
    ['age_verification'], ['individual'], 'reference_only',
    'The request contract and scoped orchestration path exist. Evidence extraction, threshold policy and jurisdiction-specific assurance are not implemented.'),
  capability('address-verification', 'contract_only',
    ['address_verification'], ['individual'], 'reference_only',
    'The request contract and scoped orchestration path exist. Trusted address sources and country-specific matching are not implemented.'),
  capability('biometric', 'partial',
    ['face_match', 'liveness'], ['individual'], 'required',
    'The request contract and native-stage orchestration exist. Qualified face-match and presentation-attack/liveness engines are not connected.'),
  capability('fraud', 'contract_only',
    ['fraud_risk_assessment'], ['individual', 'business'], 'reference_only',
    'The request contract and scoped orchestration path exist. Governed fraud signals, validated models, explainability and decision controls are not implemented.'),
  capability('transaction-monitoring', 'contract_only',
    ['transaction_monitoring'], ['transaction'], 'transaction_context',
    'The request contract and scoped orchestration path exist. Transaction ingestion, monitoring rules, alert lifecycle and analyst workflows are not implemented.'),
  capability('travel-rule', 'contract_only',
    ['travel_rule'], ['transaction'], 'transaction_context',
    'The request contract and scoped orchestration path exist. Counterparty interoperability, jurisdiction policies and secure case workflows are not implemented.'),
  capability('phone-verification', 'contract_only',
    ['phone_verification'], ['individual'], 'reference_only',
    'The request contract and scoped orchestration path exist. Challenge delivery, ownership confirmation, carrier intelligence and abuse controls are not implemented.'),
  capability('email-verification', 'contract_only',
    ['email_verification'], ['individual'], 'reference_only',
    'The request contract and scoped orchestration path exist. Challenge delivery, ownership confirmation, delivery integration and replay-safe verification are not implemented.'),
]);

const capabilityById = new Map(PRODUCT_CAPABILITIES.map((item) => [item.id, item]));

/** Fail fast in tests/build-time validation if a product contract drifts from its scope. */
export function validateProductCapabilityRegistry(
  capabilities: readonly ProductCapability[] = PRODUCT_CAPABILITIES,
): void {
  const ids = new Set<string>();
  for (const item of capabilities) {
    if (!item || typeof item.id !== 'string' || !/^[a-z][a-z0-9-]{1,63}$/.test(item.id) ||
        ids.has(item.id) || !isSupportedOperationScope(item.requiredScope) ||
        item.requiredScope !== requiredScopeForProduct(item.id) ||
        item.supportedOperations.length !== 1 ||
        item.supportedOperations[0] !== item.requiredScope ||
        !Array.isArray(item.supportedVerificationKinds) || item.supportedVerificationKinds.length === 0 ||
        new Set(item.supportedVerificationKinds).size !== item.supportedVerificationKinds.length ||
        item.supportedVerificationKinds.some((kind) => !(VERIFICATION_KINDS as readonly string[]).includes(kind)) ||
        !Array.isArray(item.supportedSubjectTypes) || item.supportedSubjectTypes.length === 0 ||
        new Set(item.supportedSubjectTypes).size !== item.supportedSubjectTypes.length ||
        item.supportedSubjectTypes.some((subject) => !['individual', 'business', 'transaction'].includes(subject)) ||
        !['partial', 'contract_only'].includes(item.implementationStatus) ||
        !['required', 'reference_only', 'transaction_context'].includes(item.evidencePolicy) ||
        typeof item.notes !== 'string' || item.notes.length < 1 || item.notes.length > 1000 ||
        item.consentRequired !== true || item.countryApprovalRequired !== true ||
        item.providerApprovalRequired !== true || item.customerDataRetention !== 'none' ||
        item.providerIntegrationStatus !== 'not_configured' ||
        item.operationalStatus !== 'disabled') {
      throw new TypeError('The product capability registry contains an invalid or unsafe entry.');
    }
    ids.add(item.id);
  }
}

export function getProductCapability(productId: string): ProductCapability | undefined {
  return capabilityById.get(productId);
}

export function getPublicProductCapability(productId: string): ProductCapability | undefined {
  const item = getProductCapability(productId);
  if (!item) return undefined;
  return {
    ...item,
    supportedOperations: [...item.supportedOperations],
    supportedVerificationKinds: [...item.supportedVerificationKinds],
    supportedSubjectTypes: [...item.supportedSubjectTypes],
  };
}

// Validate the static release contract at module initialization so invalid
// capability metadata cannot be served even when a caller skips the test helper.
validateProductCapabilityRegistry();
