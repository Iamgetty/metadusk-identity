/**
 * Initial MIVC launch cohort.
 *
 * The eight markets are one release cohort: readiness is all-or-nothing.
 * Provider document support is not treated as proof of legal approval,
 * production access, biometric availability, or government-database access.
 */
export const MIVC_INITIAL_LAUNCH_COUNTRIES = [
  { code: 'NG', name: 'Nigeria' },
  { code: 'KE', name: 'Kenya' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'GH', name: 'Ghana' },
  { code: 'EG', name: 'Egypt' },
  { code: 'UG', name: 'Uganda' },
  { code: 'RW', name: 'Rwanda' },
  { code: 'SN', name: 'Senegal' },
] as const;

export type MivcLaunchCountryCode = typeof MIVC_INITIAL_LAUNCH_COUNTRIES[number]['code'];
export const MIVC_LAUNCH_COHORT_ID = 'africa-eight-country-launch' as const;
export const MIVC_PRIMARY_KYC_PROVIDER = 'smile-id' as const;

export type CountryVerificationCapability =
  | 'confirmed'
  | 'not_confirmed'
  | 'unavailable';

export interface CountryProviderReadiness {
  countryCode: MivcLaunchCountryCode;
  /** Identity-document verification for at least one nationally accepted ID. */
  documentVerification: CountryVerificationCapability;
  /** Government-source identity-number lookup; distinct from document checks. */
  governmentDatabaseVerification: CountryVerificationCapability;
  /** Selfie-to-document or selfie-to-authority comparison. */
  biometricFaceMatch: CountryVerificationCapability;
  /** Active/passive liveness and presentation-attack detection. */
  liveness: CountryVerificationCapability;
  /** All contractual, legal, privacy, security and operational approvals. */
  launchApprovalsComplete: boolean;
}

export interface MivcLaunchReadiness {
  cohortId: typeof MIVC_LAUNCH_COHORT_ID;
  provider: typeof MIVC_PRIMARY_KYC_PROVIDER;
  countries: readonly CountryProviderReadiness[];
}

export class MivcLaunchCohortNotReadyError extends Error {
  readonly blockedCountries: readonly MivcLaunchCountryCode[];

  constructor(blockedCountries: readonly MivcLaunchCountryCode[]) {
    super('The eight-country MIVC launch cohort is not fully ready.');
    this.name = 'MivcLaunchCohortNotReadyError';
    this.blockedCountries = [...blockedCountries];
  }
}

/**
 * Enforce the agreed simultaneous launch. A market cannot be silently omitted,
 * and a country is not considered ready merely because a document type exists.
 */
export function assertMivcLaunchCohortReady(
  readiness: MivcLaunchReadiness,
): void {
  if (readiness.cohortId !== MIVC_LAUNCH_COHORT_ID ||
      readiness.provider !== MIVC_PRIMARY_KYC_PROVIDER ||
      !Array.isArray(readiness.countries)) {
    throw new MivcLaunchCohortNotReadyError(MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => code));
  }

  const expectedCodes = new Set(MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => code));
  const validCapabilities = new Set<CountryVerificationCapability>([
    'confirmed', 'not_confirmed', 'unavailable',
  ]);
  const entriesValid = readiness.countries.every((entry) =>
    Boolean(entry) && typeof entry === 'object' &&
    expectedCodes.has(entry.countryCode) &&
    validCapabilities.has(entry.documentVerification) &&
    validCapabilities.has(entry.governmentDatabaseVerification) &&
    validCapabilities.has(entry.biometricFaceMatch) &&
    validCapabilities.has(entry.liveness) &&
    typeof entry.launchApprovalsComplete === 'boolean');
  if (!entriesValid) {
    throw new MivcLaunchCohortNotReadyError(MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => code));
  }

  const byCountry = new Map(readiness.countries.map((entry) => [entry.countryCode, entry]));
  const blocked = MIVC_INITIAL_LAUNCH_COUNTRIES
    .filter(({ code }) => {
      const country = byCountry.get(code);
      return !country ||
        country.documentVerification !== 'confirmed' ||
        country.biometricFaceMatch !== 'confirmed' ||
        country.liveness !== 'confirmed' ||
        country.launchApprovalsComplete !== true;
    })
    .map(({ code }) => code);

  if (readiness.countries.length !== MIVC_INITIAL_LAUNCH_COUNTRIES.length ||
      byCountry.size !== MIVC_INITIAL_LAUNCH_COUNTRIES.length ||
      readiness.countries.some(({ countryCode }) =>
        !MIVC_INITIAL_LAUNCH_COUNTRIES.some(({ code }) => code === countryCode)) ||
      blocked.length > 0) {
    throw new MivcLaunchCohortNotReadyError(blocked.length > 0
      ? blocked
      : MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => code));
  }
}

/** Safe public metadata; no country is advertised as live by default. */
export function getMivcInitialLaunchCountries() {
  return MIVC_INITIAL_LAUNCH_COUNTRIES.map((country) => ({
    ...country,
    provider: MIVC_PRIMARY_KYC_PROVIDER,
    rollout: 'single-cohort',
    status: 'planned' as const,
  }));
}
