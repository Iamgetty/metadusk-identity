/**
 * Country-aware Metadusk Identity coverage registry and provider routing contracts.
 * Registry records contain capability metadata only—never provider credentials,
 * end-user passwords, identity evidence, or raw provider responses.
 */
export const AFRICAN_ISO2_CODES = [
  'DZ','AO','BJ','BW','BF','BI','CV','CM','CF','TD','KM','CG','CD','CI','DJ','EG',
  'GQ','ER','SZ','ET','GA','GM','GH','GN','GW','KE','LS','LR','LY','MG','MW','ML',
  'MR','MU','MA','MZ','NA','NE','NG','RW','ST','SN','SC','SL','SO','ZA','SS','SD',
  'TZ','TG','TN','UG','ZM','ZW',
] as const;

export type AfricanCountryCode = typeof AFRICAN_ISO2_CODES[number];
export type CoverageStatus = 'not_assessed' | 'planned' | 'pilot' | 'live' | 'degraded' | 'suspended';

export interface CountryProductCoverage {
  countryCode: AfricanCountryCode;
  productId: string;
  status: CoverageStatus;
  supportedSubjectTypes: readonly ('person' | 'business' | 'transaction')[];
  assuranceLevels: readonly string[];
  /** Explicit provider selection order. The first compatible enabled adapter wins. */
  approvedAdapterKeys: readonly string[];
  policyVersion: string;
  effectiveFrom: string;
  reviewedAt: string;
  /** All gates must be true before a route can be marked live. */
  approvals: {
    legal: boolean;
    providerContract: boolean;
    security: boolean;
    operations: boolean;
    privacyAndTransfer: boolean;
  };
}

export interface CountryCoverageRegistry {
  version: string;
  entries: readonly CountryProductCoverage[];
}

export interface CoverageRequest {
  /** Optional request kind; when supplied, adapter routing must match it exactly. */
  verificationKind?: import('./contracts.js').VerificationKind;
  countryCode: string;
  productId: string;
  subjectType: 'person' | 'business' | 'transaction';
  assuranceLevel: string;
  now?: Date;
}

export interface ApprovedProviderAdapter {
  /** Stable internal adapter identifier, not a credential or provider account. */
  adapterKey: string;
  countryCodes: readonly AfricanCountryCode[];
  productIds: readonly string[];
  assuranceLevels: readonly string[];
  status: 'enabled' | 'disabled';
}

export class CoverageUnavailableError extends Error {
  constructor() {
    super('The requested country and verification capability are not currently available.');
    this.name = 'CoverageUnavailableError';
  }
}

const PRODUCT_ID = /^[a-z][a-z0-9-]{1,63}$/;
const POLICY_VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX_COVERAGE_REVIEW_AGE_MS = 365 * 24 * 60 * 60 * 1000;

function isCanonicalUtcTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

export function isCoverageReviewCurrent(reviewedAt: string, now: Date): boolean {
  const reviewed = Date.parse(reviewedAt);
  return isCanonicalUtcTimestamp(reviewedAt) && Number.isFinite(now.getTime()) &&
    reviewed <= now.getTime() && now.getTime() - reviewed <= MAX_COVERAGE_REVIEW_AGE_MS;
}

export function isAfricanCountryCode(value: string): value is AfricanCountryCode {
  return (AFRICAN_ISO2_CODES as readonly string[]).includes(value);
}

export function validateCoverageRegistry(registry: CountryCoverageRegistry): void {
  const statuses = new Set<CoverageStatus>(['not_assessed', 'planned', 'pilot', 'live', 'degraded', 'suspended']);
  const approvalKeys = ['legal', 'providerContract', 'security', 'operations', 'privacyAndTransfer'] as const;
  if (!registry || typeof registry !== 'object' ||
      typeof registry.version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(registry.version) ||
      !Array.isArray(registry.entries) || registry.entries.length > 1_000) {
    throw new Error('Invalid country coverage registry.');
  }
  const seen = new Set<string>();
  for (const entry of registry.entries) {
    if (!entry || typeof entry !== 'object' ||
        typeof entry.countryCode !== 'string' || !isAfricanCountryCode(entry.countryCode) ||
        typeof entry.productId !== 'string' || !PRODUCT_ID.test(entry.productId) ||
        typeof entry.status !== 'string' || !statuses.has(entry.status as CoverageStatus) ||
        typeof entry.policyVersion !== 'string' || !POLICY_VERSION.test(entry.policyVersion) ||
        !isCanonicalUtcTimestamp(entry.effectiveFrom) ||
        !isCanonicalUtcTimestamp(entry.reviewedAt) ||
        !Array.isArray(entry.supportedSubjectTypes) || entry.supportedSubjectTypes.length === 0 || entry.supportedSubjectTypes.length > 3 ||
        !entry.supportedSubjectTypes.every((type: unknown) => type === 'person' || type === 'business' || type === 'transaction') ||
        new Set(entry.supportedSubjectTypes).size !== entry.supportedSubjectTypes.length ||
        !Array.isArray(entry.assuranceLevels) || entry.assuranceLevels.length === 0 || entry.assuranceLevels.length > 32 ||
        !entry.assuranceLevels.every((level: unknown) => typeof level === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(level)) ||
        new Set(entry.assuranceLevels).size !== entry.assuranceLevels.length ||
        !Array.isArray(entry.approvedAdapterKeys) || entry.approvedAdapterKeys.length > 64 ||
        !entry.approvedAdapterKeys.every((key: unknown) => typeof key === 'string' && /^[a-z][a-z0-9-]{1,63}$/.test(key)) ||
        new Set(entry.approvedAdapterKeys).size !== entry.approvedAdapterKeys.length ||
        !entry.approvals || typeof entry.approvals !== 'object' ||
        !approvalKeys.every((key) => typeof entry.approvals[key] === 'boolean')) {
      throw new Error('Invalid country coverage entry.');
    }
    const key = entry.countryCode + ':' + entry.productId;
    if (seen.has(key)) throw new Error('Duplicate country/product coverage entry.');
    seen.add(key);
    if (entry.status === 'live' &&
        (!approvalKeys.every((approval) => entry.approvals[approval] === true) ||
         entry.approvedAdapterKeys.length === 0)) {
      throw new Error('Live coverage requires every approval gate and an approved adapter.');
    }
  }
}

/** Resolve only an explicitly live country/product/assurance route. */
export function resolveCountryCoverage<T extends ApprovedProviderAdapter & { capabilities?: { verificationKinds: readonly import('./contracts.js').VerificationKind[] } }>(
  registry: CountryCoverageRegistry,
  adapters: readonly T[],
  request: CoverageRequest,
): { coverage: CountryProductCoverage; adapter: ApprovedProviderAdapter } {
  validateCoverageRegistry(registry);
  if (!request || typeof request !== 'object' ||
      !['person', 'business', 'transaction'].includes(request.subjectType) ||
      typeof request.assuranceLevel !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(request.assuranceLevel) ||
      !Array.isArray(adapters) || adapters.length > 256) throw new CoverageUnavailableError();
  const now = request.now ?? new Date();
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) ||
      !isAfricanCountryCode(request.countryCode) ||
      typeof request.productId !== 'string' || !PRODUCT_ID.test(request.productId)) throw new CoverageUnavailableError();
  if (request.verificationKind !== undefined &&
      !['individual_identity', 'government_id', 'face_match', 'liveness', 'business_registry', 'business_ownership', 'age_verification', 'address_verification', 'phone_verification', 'email_verification', 'aml_screening', 'sanctions_screening', 'pep_screening', 'fraud_risk_assessment', 'transaction_monitoring', 'travel_rule'].includes(request.verificationKind)) {
    throw new CoverageUnavailableError();
  }

  const coverage = registry.entries.find((entry) =>
    entry.countryCode === request.countryCode && entry.productId === request.productId);
  if (!coverage || coverage.status !== 'live' ||
      Date.parse(coverage.effectiveFrom) > now.getTime() ||
      Date.parse(coverage.reviewedAt) > now.getTime() ||
      now.getTime() - Date.parse(coverage.reviewedAt) > MAX_COVERAGE_REVIEW_AGE_MS ||
      !coverage.supportedSubjectTypes.includes(request.subjectType) ||
      !coverage.assuranceLevels.includes(request.assuranceLevel)) {
    throw new CoverageUnavailableError();
  }

  // The coverage record, not runtime array order, owns provider priority.
  // This keeps routing deterministic when adapters are registered in a different
  // order across otherwise equivalent service instances.
  const adapter = coverage.approvedAdapterKeys
    .map((adapterKey) => adapters.find((candidate) => candidate.adapterKey === adapterKey))
    .find((candidate) => candidate !== undefined &&
      typeof candidate.adapterKey === 'string' &&
      candidate.status === 'enabled' &&
      Array.isArray(candidate.countryCodes) && candidate.countryCodes.includes(coverage.countryCode) &&
      Array.isArray(candidate.productIds) && candidate.productIds.includes(coverage.productId) &&
      Array.isArray(candidate.assuranceLevels) && candidate.assuranceLevels.includes(request.assuranceLevel) &&
      (request.verificationKind === undefined ||
        (candidate.capabilities !== undefined &&
         Array.isArray(candidate.capabilities.countryCodes) &&
         candidate.capabilities.countryCodes.includes(coverage.countryCode) &&
         Array.isArray(candidate.capabilities.verificationKinds) &&
         candidate.capabilities.verificationKinds.includes(request.verificationKind)));
  if (!adapter) throw new CoverageUnavailableError();
  return { coverage, adapter };
}
