import { MIVC_INITIAL_LAUNCH_COUNTRIES, type MivcLaunchCountryCode } from './launch-markets.js';

const MAX_PARTNER_CONFIRMATION_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const EVIDENCE_REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{7,255}$/;

export interface SmileIdCountryIdTypeActivation {
  countryCode: MivcLaunchCountryCode;
  /** Exact provider ID-type identifiers copied from the approved partner configuration. */
  idTypes: readonly string[];
  /** Explicit operator assertion; it is not sufficient without the evidence metadata below. */
  partnerActivationConfirmed: true;
  /** Opaque ticket/document reference; never put names, email addresses or credentials here. */
  partnerEvidenceRef: string;
  /** UTC timestamp of the partner administrator's confirmation. */
  partnerConfirmedAt: string;
  /** Confirms the evidence came from a partner administrator, not an internal assumption. */
  partnerConfirmedBy: 'partner_admin';
}

function isCanonicalUtcTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

function isCurrentPartnerEvidence(value: SmileIdCountryIdTypeActivation, now: Date): boolean {
  if (!isCanonicalUtcTimestamp(value.partnerConfirmedAt) ||
      !EVIDENCE_REFERENCE.test(value.partnerEvidenceRef) ||
      value.partnerConfirmedBy !== 'partner_admin') return false;
  const confirmedAt = Date.parse(value.partnerConfirmedAt);
  return confirmedAt <= now.getTime() &&
    now.getTime() - confirmedAt <= MAX_PARTNER_CONFIRMATION_AGE_MS;
}

export class SmileIdIdTypeRegistry {
  readonly #enabled: ReadonlyMap<string, ReadonlySet<string>>;

  constructor(activations: readonly SmileIdCountryIdTypeActivation[], now: Date = new Date()) {
    const allowedCountries = new Set(MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => code));
    const enabled = new Map<string, Set<string>>();
    const allowedKeys = new Set([
      'countryCode', 'idTypes', 'partnerActivationConfirmed',
      'partnerEvidenceRef', 'partnerConfirmedAt', 'partnerConfirmedBy',
    ]);
    if (!Array.isArray(activations) || activations.length > MIVC_INITIAL_LAUNCH_COUNTRIES.length ||
        !(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new Error('Smile ID country ID-type activation configuration is invalid.');
    }
    for (const activation of activations) {
      if (!activation || typeof activation !== 'object' || Array.isArray(activation) ||
          Object.keys(activation).some(key => !allowedKeys.has(key)) ||
          !allowedCountries.has(activation.countryCode) ||
          activation.partnerActivationConfirmed !== true ||
          !isCurrentPartnerEvidence(activation, now) ||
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
    return MIVC_INITIAL_LAUNCH_COUNTRIES
      .filter(({ code }) => this.#enabled.has(code))
      .map(({ code }) => code);
  }
}

/**
 * ID types are intentionally not guessed from a global catalogue. Operators
 * must configure exact country/type identifiers and current partner-admin
 * evidence. A boolean alone is never sufficient to enable an ID type.
 * An absent setting produces an empty, fail-closed registry.
 */
export function loadSmileIdIdTypeRegistry(
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): SmileIdIdTypeRegistry {
  const raw = env.SMILE_ID_ENABLED_ID_TYPES_JSON;
  if (raw === undefined || raw === '') return new SmileIdIdTypeRegistry([], now);
  if (raw.length > 32_768) throw new Error('SMILE_ID_ENABLED_ID_TYPES_JSON exceeds the configuration size limit.');
  let parsed: unknown;
  try { parsed = JSON.parse(raw) as unknown; }
  catch { throw new Error('SMILE_ID_ENABLED_ID_TYPES_JSON must contain valid JSON.'); }
  if (!Array.isArray(parsed)) throw new Error('SMILE_ID_ENABLED_ID_TYPES_JSON must be an array.');
  return new SmileIdIdTypeRegistry(parsed as SmileIdCountryIdTypeActivation[], now);
}
