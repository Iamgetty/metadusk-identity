/**
 * Product-level implementation and release capability registry.
 *
 * Request contracts are not provider integrations, and neither is evidence of
 * operational availability. Every product remains disabled until a real
 * provider, jurisdiction route and release qualification have been approved.
 */
export type ProductImplementationStatus = 'partial' | 'contract_only';
export type ProductProviderStatus = 'not_configured';
export type ProductOperationalStatus = 'disabled';

export interface ProductCapability {
  id: string;
  implementationStatus: ProductImplementationStatus;
  providerIntegrationStatus: ProductProviderStatus;
  operationalStatus: ProductOperationalStatus;
  supportedOperations: readonly string[];
  supportedVerificationKinds: readonly string[];
  notes: string;
}

const capability = (
  id: string,
  implementationStatus: ProductImplementationStatus,
  operation: string,
  kinds: readonly string[],
  notes: string,
): ProductCapability => Object.freeze({
  id,
  implementationStatus,
  providerIntegrationStatus: 'not_configured',
  operationalStatus: 'disabled',
  supportedOperations: Object.freeze([operation]),
  supportedVerificationKinds: Object.freeze([...kinds]),
  notes,
});

export const PRODUCT_CAPABILITIES: readonly ProductCapability[] = Object.freeze([
  capability('kyc', 'partial', 'verification:create',
    ['individual_identity', 'government_id', 'face_match', 'liveness'],
    'Request validation, document parsing and selected MRZ/passport processing exist. Approved document-authenticity, face-match and liveness providers and production qualification are not connected.'),
  capability('kyb', 'partial', 'verification:create',
    ['business_registry', 'business_ownership'],
    'Request contracts and provider routing exist. Registry, legal-entity and beneficial-ownership providers are not connected or qualified.'),
  capability('aml', 'contract_only', 'verification:aml', ['aml_screening'],
    'The request contract and scoped orchestration path exist. Screening data sources, matching policy, review workflows and an approved provider are not implemented.'),
  capability('sanctions', 'contract_only', 'verification:sanctions', ['sanctions_screening'],
    'The request contract and scoped orchestration path exist. Licensed list sources, refresh controls, matching and adjudication are not implemented.'),
  capability('pep', 'contract_only', 'verification:pep', ['pep_screening'],
    'The request contract and scoped orchestration path exist. PEP data sources, classification, refresh and review workflows are not implemented.'),
  capability('age-verification', 'contract_only', 'verification:age', ['age_verification'],
    'The request contract and scoped orchestration path exist. Evidence extraction, threshold policy and jurisdiction-specific assurance are not implemented.'),
  capability('address-verification', 'contract_only', 'verification:address', ['address_verification'],
    'The request contract and scoped orchestration path exist. Trusted address sources and country-specific matching are not implemented.'),
  capability('biometric', 'partial', 'verification:create', ['face_match', 'liveness'],
    'The request contract and native-stage orchestration exist. Qualified face-match and presentation-attack/liveness engines are not connected.'),
  capability('fraud', 'contract_only', 'verification:fraud', ['fraud_risk_assessment'],
    'The request contract and scoped orchestration path exist. Governed fraud signals, validated models, explainability and decision controls are not implemented.'),
  capability('transaction-monitoring', 'contract_only', 'verification:transaction-monitoring', ['transaction_monitoring'],
    'The request contract and scoped orchestration path exist. Transaction ingestion, monitoring rules, alert lifecycle and analyst workflows are not implemented.'),
  capability('travel-rule', 'contract_only', 'verification:travel-rule', ['travel_rule'],
    'The request contract and scoped orchestration path exist. Counterparty interoperability, jurisdiction policies and secure case workflows are not implemented.'),
  capability('phone-verification', 'contract_only', 'verification:phone', ['phone_verification'],
    'The request contract and scoped orchestration path exist. Challenge delivery, ownership confirmation, carrier intelligence and abuse controls are not implemented.'),
  capability('email-verification', 'contract_only', 'verification:email', ['email_verification'],
    'The request contract and scoped orchestration path exist. Challenge delivery, ownership confirmation, delivery integration and replay-safe verification are not implemented.'),
]);

const capabilityById = new Map(PRODUCT_CAPABILITIES.map((item) => [item.id, item]));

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
  };
}
