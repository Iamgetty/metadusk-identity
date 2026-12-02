/**
 * Product-level implementation and release capability registry.
 *
 * The catalogue is a list of product intentions; this registry is the
 * authoritative statement of which API surfaces are implemented. It must
 * never imply production availability. Production activation remains subject
 * to country/provider approvals and the service release policy.
 */
export type ProductImplementationStatus = 'partial' | 'not_implemented';
export type ProductOperationalStatus = 'disabled';

export interface ProductCapability {
  id: string;
  implementationStatus: ProductImplementationStatus;
  operationalStatus: ProductOperationalStatus;
  supportedOperations: readonly string[];
  supportedVerificationKinds: readonly string[];
  notes: string;
}

const implementedVerificationOperation = ['verification:create'] as const;

export const PRODUCT_CAPABILITIES: readonly ProductCapability[] = Object.freeze([
  {
    id: 'kyc',
    implementationStatus: 'partial',
    operationalStatus: 'disabled',
    supportedOperations: implementedVerificationOperation,
    supportedVerificationKinds: ['individual_identity', 'government_id', 'face_match', 'liveness'],
    notes: 'Request validation, provider routing and selected document/MRZ/passport checks exist. Independent document-authenticity, face-match and liveness engine qualification and production release gates remain incomplete.',
  },
  {
    id: 'kyb',
    implementationStatus: 'partial',
    operationalStatus: 'disabled',
    supportedOperations: implementedVerificationOperation,
    supportedVerificationKinds: ['business_registry', 'business_ownership'],
    notes: 'The request and provider-adapter contract exists. Live registry, legal-entity, representative and beneficial-ownership sources and country coverage are not qualified.',
  },
  {
    id: 'aml',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'Screening sources, matching, risk policy, case review and data rights must be implemented and qualified.',
  },
  {
    id: 'sanctions',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'Licensed sanctions data, list refresh, matching, false-positive handling and adjudication are not implemented.',
  },
  {
    id: 'pep',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'PEP data sources, matching, risk classification, refresh and review workflows are not implemented.',
  },
  {
    id: 'age-verification',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'Age evidence extraction, age-threshold policies and jurisdiction-specific assurance are not implemented.',
  },
  {
    id: 'address-verification',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'Address evidence validation, trusted data sources and country-specific matching are not implemented.',
  },
  {
    id: 'biometric',
    implementationStatus: 'partial',
    operationalStatus: 'disabled',
    supportedOperations: implementedVerificationOperation,
    supportedVerificationKinds: ['face_match', 'liveness'],
    notes: 'A biometric request contract and native-stage orchestration exist. Qualified face-match and presentation-attack/liveness engines are not yet approved for production.',
  },
  {
    id: 'fraud',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'Fraud signals, feature governance, model validation, explainability and decision controls are not implemented.',
  },
  {
    id: 'transaction-monitoring',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'Transaction ingestion, monitoring rules/models, alert lifecycle and analyst workflows are not implemented.',
  },
  {
    id: 'travel-rule',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'Travel Rule data exchange, counterparty interoperability, jurisdiction policies and secure case workflows are not implemented.',
  },
  {
    id: 'phone-verification',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'Phone challenge delivery, ownership confirmation, carrier intelligence and abuse controls are not implemented.',
  },
  {
    id: 'email-verification',
    implementationStatus: 'not_implemented',
    operationalStatus: 'disabled',
    supportedOperations: [],
    supportedVerificationKinds: [],
    notes: 'Email challenge delivery, ownership confirmation, delivery integration and replay-safe verification are not implemented.',
  },
]);

const capabilityById = new Map(PRODUCT_CAPABILITIES.map((item) => [item.id, item]));

export function getProductCapability(productId: string): ProductCapability | undefined {
  return capabilityById.get(productId);
}

export function getPublicProductCapability(productId: string): ProductCapability | undefined {
  const capability = getProductCapability(productId);
  if (!capability) return undefined;
  return {
    ...capability,
    supportedOperations: [...capability.supportedOperations],
    supportedVerificationKinds: [...capability.supportedVerificationKinds],
  };
}
