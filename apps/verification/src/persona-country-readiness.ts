import {
  MTS_INITIAL_LAUNCH_COUNTRIES,
  type MtsInitialLaunchCountryCode,
} from './mts-launch-countries.js';

export type PersonaCountryQualificationState =
  | 'not_assessed'
  | 'coverage_confirmed'
  | 'sandbox_qualified'
  | 'production_approved';

export interface PersonaCountryQualification {
  countryCode: MtsInitialLaunchCountryCode;
  state: PersonaCountryQualificationState;
  /** Internal evidence reference; never returned through customer APIs. */
  evidenceRef?: string;
  confirmedAt?: string;
  confirmedBy?: 'provider_admin' | 'metadusk_security' | 'metadusk_compliance';
}

export interface PersonaLaunchReadiness {
  launchCountryCount: 8;
  qualifiedCountryCount: number;
  productionApprovedCountryCount: number;
  canEnableSandboxLaunch: boolean;
  canEnableProductionLaunch: boolean;
  blockedCountries: readonly MtsInitialLaunchCountryCode[];
}

const STATES = new Set<PersonaCountryQualificationState>([
  'not_assessed',
  'coverage_confirmed',
  'sandbox_qualified',
  'production_approved',
]);

const EVIDENCE_REF = /^[A-Za-z0-9][A-Za-z0-9._:/-]{7,255}$/;

/**
 * Evaluate readiness across the complete initial eight-country launch.
 * A partial country set can never satisfy the launch gate. This is a gate
 * evaluator only: it does not activate providers or make API calls.
 */
export function evaluatePersonaLaunchReadiness(
  qualifications: readonly PersonaCountryQualification[],
): PersonaLaunchReadiness {
  if (!Array.isArray(qualifications) || qualifications.length !== MTS_INITIAL_LAUNCH_COUNTRIES.length) {
    throw new Error('Persona qualification must cover the complete eight-country launch scope.');
  }

  const byCountry = new Map<string, PersonaCountryQualification>();
  for (const item of qualifications) {
    if (!item || typeof item !== 'object' ||
        !MTS_INITIAL_LAUNCH_COUNTRIES.some(country => country.code === item.countryCode) ||
        !STATES.has(item.state) || byCountry.has(item.countryCode)) {
      throw new Error('Persona country qualification is invalid.');
    }
    if (item.state === 'not_assessed') {
      if (item.evidenceRef !== undefined || item.confirmedAt !== undefined || item.confirmedBy !== undefined) {
        throw new Error('Unassessed country cannot carry approval evidence.');
      }
    } else if (typeof item.evidenceRef !== 'string' || !EVIDENCE_REF.test(item.evidenceRef) ||
        typeof item.confirmedAt !== 'string' || !Number.isFinite(Date.parse(item.confirmedAt)) ||
        new Date(item.confirmedAt).toISOString() !== item.confirmedAt ||
        !['provider_admin', 'metadusk_security', 'metadusk_compliance'].includes(item.confirmedBy ?? '')) {
      throw new Error('Persona country qualification evidence is incomplete.');
    }
    byCountry.set(item.countryCode, item);
  }

  const ordered = MTS_INITIAL_LAUNCH_COUNTRIES.map(country => byCountry.get(country.code));
  if (ordered.some(item => item === undefined)) {
    throw new Error('Persona qualification is missing a launch country.');
  }
  const qualifiedCountryCount = ordered.filter(item =>
    item!.state === 'sandbox_qualified' || item!.state === 'production_approved').length;
  const productionApprovedCountryCount = ordered.filter(item =>
    item!.state === 'production_approved').length;
  const blockedCountries = ordered
    .filter(item => item!.state !== 'sandbox_qualified' && item!.state !== 'production_approved')
    .map(item => item!.countryCode);

  return Object.freeze({
    launchCountryCount: 8,
    qualifiedCountryCount,
    productionApprovedCountryCount,
    canEnableSandboxLaunch: qualifiedCountryCount === 8,
    canEnableProductionLaunch: productionApprovedCountryCount === 8,
    blockedCountries: Object.freeze(blockedCountries),
  });
}
