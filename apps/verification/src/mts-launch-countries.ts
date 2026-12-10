/**
 * Metadusk Trust Services — initial African launch scope.
 *
 * This is a product-scope registry, not a statement of provider coverage.
 * Every country-specific verification route remains disabled until its
 * accepted identifiers, required attributes, provider entitlement, matching
 * policy, legal basis and sandbox behavior have been independently qualified.
 */
export const MTS_INITIAL_LAUNCH_COUNTRIES = [
  { code: 'NG', name: 'Nigeria', region: 'West Africa' },
  { code: 'KE', name: 'Kenya', region: 'East Africa' },
  { code: 'ZA', name: 'South Africa', region: 'Southern Africa' },
  { code: 'GH', name: 'Ghana', region: 'West Africa' },
  { code: 'EG', name: 'Egypt', region: 'North Africa' },
  { code: 'UG', name: 'Uganda', region: 'East Africa' },
  { code: 'RW', name: 'Rwanda', region: 'East Africa' },
  { code: 'SN', name: 'Senegal', region: 'West Africa' },
] as const;

export type MtsInitialLaunchCountryCode =
  typeof MTS_INITIAL_LAUNCH_COUNTRIES[number]['code'];

const INITIAL_LAUNCH_COUNTRY_CODES: ReadonlySet<string> = new Set(
  MTS_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => code),
);

/** Scope membership only; this does not imply that a provider route is live. */
export function isMtsInitialLaunchCountry(
  countryCode: string,
): countryCode is MtsInitialLaunchCountryCode {
  return INITIAL_LAUNCH_COUNTRY_CODES.has(countryCode);
}

/** Returns the approved launch-scope entry, or undefined outside the scope. */
export function getMtsInitialLaunchCountry(countryCode: string) {
  return MTS_INITIAL_LAUNCH_COUNTRIES.find(({ code }) => code === countryCode);
}
