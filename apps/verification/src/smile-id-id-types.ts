import { MIVC_INITIAL_LAUNCH_COUNTRIES, type MivcLaunchCountryCode } from './launch-markets.js';

export interface SmileIdCountryIdTypeActivation {
  countryCode: MivcLaunchCountryCode;
  /** Exact provider ID-type identifiers copied from the approved partner configuration. */
  idTypes: readonly string[];
  /** Must be explicitly confirmed by the Smile ID partner administrator. */
  partnerActivationConfirmed: true;
}

export class SmileIdIdTypeRegistry {
  readonly #enabled: ReadonlyMap<string, ReadonlySet<string>>;

  constructor(activations: readonly SmileIdCountryIdTypeActivation[]) {
    const allowedCountries = new Set(MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => code));
    const enabled = new Map<string, Set<string>>();
    if (!Array.isArray(activations) || activations.length > MIVC_INITIAL_LAUNCH_COUNTRIES.length) {
      throw new Error('Smile ID country ID-type activation configuration is invalid.');
    }
    for (const activation of activations) {
      if (!activation || !allowedCountries.has(activation.countryCode) ||
          activation.partnerActivationConfirmed !== true ||
          !Array.isArray(activation.idTypes) || activation.idTypes.length < 1 ||
          activation.idTypes.length > 50 || enabled.has(activation.countryCode)) {
        throw new Error('Smile ID country ID-type activation configuration is invalid.');
      }
      const types = new Set<string>();
      for (const idType of activation.idTypes) {
        if (typeof idType !== 'string' || !/^[A-Z][A-Z0-9_-]{0,63}$/.test(idType) || types.has(idType)) {
          throw new Error('Smile ID country ID-type activation configuration is invalid.');
        }
        types.add(idType);
      }
      enabled.set(activation.countryCode, types);
    }
    this.#enabled = new Map([...enabled].map(([country, types]) => [country, new Set(types)]));
  }

  isEnabled(countryCode: string, idType: string): boolean {
    return this.#enabled.get(countryCode)?.has(idType) === true;
  }

  getConfiguredCountries(): readonly MivcLaunchCountryCode[] {
    return [...this.#enabled.keys()] as MivcLaunchCountryCode[];
  }
}

/**
 * ID types are intentionally not guessed from a global catalogue. Operators
 * must configure exact country/type identifiers and affirm partner activation.
 * An absent setting produces an empty, fail-closed registry.
 */
export function loadSmileIdIdTypeRegistry(
  env: NodeJS.ProcessEnv = process.env,
): SmileIdIdTypeRegistry {
  const raw = env.SMILE_ID_ENABLED_ID_TYPES_JSON;
  if (raw === undefined || raw === '') return new SmileIdIdTypeRegistry([]);
  if (raw.length > 32_768) throw new Error('SMILE_ID_ENABLED_ID_TYPES_JSON exceeds the configuration size limit.');
  let parsed: unknown;
  try { parsed = JSON.parse(raw) as unknown; }
  catch { throw new Error('SMILE_ID_ENABLED_ID_TYPES_JSON must contain valid JSON.'); }
  if (!Array.isArray(parsed)) throw new Error('SMILE_ID_ENABLED_ID_TYPES_JSON must be an array.');
  return new SmileIdIdTypeRegistry(parsed as SmileIdCountryIdTypeActivation[]);
}
