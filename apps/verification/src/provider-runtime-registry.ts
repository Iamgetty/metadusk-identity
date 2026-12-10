import { VERIFICATION_KINDS, type CreateVerificationRequest, type VerificationKind } from './contracts.js';
import { isAfricanCountryCode, type ApprovedProviderAdapter } from './country-coverage.js';
import type { ProviderAdapter, ProviderAdapterCheckResult, ProviderVerificationContext } from './provider-adapter.js';

export type RuntimeProviderAdapter = ApprovedProviderAdapter & ProviderAdapter;

const ADAPTER_KEY = /^[a-z][a-z0-9-]{1,63}$/;
const PRODUCT_ID = /^[a-z][a-z0-9-]{1,63}$/;
const ASSURANCE_LEVEL = /^[a-z][a-z0-9_-]{0,31}$/;

/**
 * Validate and snapshot the reviewed, code-registered provider adapters.
 *
 * This deliberately accepts adapter instances, not module names, URLs,
 * executable configuration, or credentials from environment variables.
 * The default runtime therefore remains empty and fail-closed.
 */
export function normalizeProviderAdapterRegistry(
  input: readonly RuntimeProviderAdapter[],
): readonly RuntimeProviderAdapter[] {
  if (!Array.isArray(input) || input.length > 256) {
    throw new TypeError('Provider adapter registry is invalid.');
  }

  const seen = new Set<string>();
  const normalized: RuntimeProviderAdapter[] = [];

  for (const candidate of input) {
    if (!candidate || typeof candidate !== 'object' ||
        !ADAPTER_KEY.test(candidate.key) ||
        candidate.adapterKey !== candidate.key ||
        seen.has(candidate.key) ||
        !['enabled', 'disabled'].includes(candidate.status) ||
        typeof candidate.validateEvidence !== 'function' ||
        typeof candidate.verify !== 'function' ||
        !candidate.capabilities ||
        !Array.isArray(candidate.countryCodes) ||
        !Array.isArray(candidate.productIds) ||
        !Array.isArray(candidate.assuranceLevels) ||
        !Array.isArray(candidate.capabilities.countryCodes) ||
        !Array.isArray(candidate.capabilities.verificationKinds) ||
        candidate.countryCodes.length < 1 || candidate.countryCodes.length > 54 ||
        candidate.productIds.length < 1 || candidate.productIds.length > 64 ||
        candidate.assuranceLevels.length < 1 || candidate.assuranceLevels.length > 16 ||
        candidate.capabilities.countryCodes.length < 1 ||
        candidate.capabilities.verificationKinds.length < 1) {
      throw new TypeError('Provider adapter registry is invalid.');
    }

    const countries = [...candidate.countryCodes];
    const products = [...candidate.productIds];
    const assurance = [...candidate.assuranceLevels];
    const capabilityCountries = [...candidate.capabilities.countryCodes];
    const kinds = [...candidate.capabilities.verificationKinds] as VerificationKind[];

    if (new Set(countries).size !== countries.length ||
        new Set(products).size !== products.length ||
        new Set(assurance).size !== assurance.length ||
        new Set(capabilityCountries).size !== capabilityCountries.length ||
        new Set(kinds).size !== kinds.length ||
        countries.some(country => !isAfricanCountryCode(country)) ||
        products.some(product => typeof product !== 'string' || !PRODUCT_ID.test(product)) ||
        assurance.some(level => typeof level !== 'string' || !ASSURANCE_LEVEL.test(level)) ||
        capabilityCountries.some(country => !countries.includes(country)) ||
        kinds.some(kind => !(VERIFICATION_KINDS as readonly string[]).includes(kind))) {
      throw new TypeError('Provider adapter registry is invalid.');
    }

    seen.add(candidate.key);
    const adapter = candidate;
    normalized.push(Object.freeze({
      adapterKey: candidate.adapterKey,
      status: candidate.status,
      countryCodes: Object.freeze(countries),
      productIds: Object.freeze(products),
      assuranceLevels: Object.freeze(assurance),
      key: candidate.key,
      capabilities: Object.freeze({
        countryCodes: Object.freeze(capabilityCountries),
        verificationKinds: Object.freeze(kinds),
      }),
      validateEvidence: (request: CreateVerificationRequest, signal?: AbortSignal) => adapter.validateEvidence(request, signal),
      verify: (request: CreateVerificationRequest, context: ProviderVerificationContext, signal?: AbortSignal): Promise<ProviderAdapterCheckResult> => adapter.verify(request, context, signal),
      ...(typeof candidate.submitAsync === 'function' ? {
        submitAsync: (request: CreateVerificationRequest, context: ProviderVerificationContext & { callback: import('./provider-adapter.js').ProviderAsyncSubmissionContext['callback'] }, signal?: AbortSignal): Promise<string | void> => adapter.submitAsync!(request, context, signal),
      } : {}),
      ...(typeof candidate.pollAsync === 'function' ? {\n        pollAsync: (providerRunId: string, signal?: AbortSignal) => adapter.pollAsync!(providerRunId, signal),\n      } : {}),\n    }));
  }

  return Object.freeze(normalized);
}
