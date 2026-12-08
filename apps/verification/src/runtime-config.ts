import { OidcTokenValidator, type OidcIssuerConfiguration } from './oidc-token-validation.js';
import { validateCoverageRegistry, type CountryCoverageRegistry } from './country-coverage.js';
import { normalizeProviderAdapterRegistry, type RuntimeProviderAdapter } from './provider-runtime-registry.js';
import type { VerificationServerRuntime } from './server.js';
import type { TenantCallbackRegistry } from './tenant-callback-configuration.js';

function parseJson(value: string, label: string): unknown {
  if (typeof value !== 'string' || value.length > 1_048_576) throw new Error(`${label} exceeds the configuration size limit.`);
  try { return JSON.parse(value) as unknown; }
  catch { throw new Error(`${label} must contain valid JSON.`); }
}

function readIssuerConfigurations(value: unknown): OidcIssuerConfiguration[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 32) {
    throw new Error('METADUSK_OIDC_ISSUERS_JSON must be an array containing 1 to 32 issuer configurations.');
  }
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('An OIDC issuer configuration is invalid.');
    const candidate = item as Record<string, unknown>;
    if (Object.keys(candidate).some(key => !['issuer', 'audience', 'jwksUri'].includes(key)) ||
        typeof candidate.issuer !== 'string' || typeof candidate.audience !== 'string' ||
        typeof candidate.jwksUri !== 'string' || !candidate.issuer || !candidate.audience || !candidate.jwksUri ||
        candidate.issuer.length > 512 || candidate.audience.length > 256 || candidate.jwksUri.length > 2_048 ||
        candidate.issuer.trim() !== candidate.issuer || candidate.audience.trim() !== candidate.audience ||
        candidate.jwksUri.trim() !== candidate.jwksUri || /[\u0000-\u0020\u007f]/.test(candidate.audience)) {
      throw new Error('OIDC issuer configuration is invalid.');
    }
    return { issuer: candidate.issuer, audience: candidate.audience, jwksUri: candidate.jwksUri };
  });
}

function readCoverageRegistry(value: unknown): CountryCoverageRegistry {
  if (!value || typeof value !== 'object') throw new Error('METADUSK_COVERAGE_REGISTRY_JSON must be a JSON object.');
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.version !== 'string' || !Array.isArray(candidate.entries)) {
    throw new Error('Coverage registry requires a version and entries array.');
  }
  const registry = candidate as unknown as CountryCoverageRegistry;
  validateCoverageRegistry(registry);
  return registry;
}

export interface VerificationRuntimeDependencies {
  /**
   * Provider implementations must be constructed in reviewed source code.
   * Environment configuration cannot import modules or synthesize adapters.
   */
  providerAdapters?: readonly RuntimeProviderAdapter[];
  /** Supplied only by trusted deployment composition; never parsed from customer requests. */
  tenantCallbackRegistry?: TenantCallbackRegistry;
}

/**
 * Compose metadata-backed runtime dependencies from explicit environment
 * configuration plus separately reviewed, statically constructed adapters.
 * No provider adapter is synthesized or loaded by name from the environment.
 */
export function loadVerificationRuntimeFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  dependencies: VerificationRuntimeDependencies = {},
): VerificationServerRuntime | undefined {
  const issuerJson = env.METADUSK_OIDC_ISSUERS_JSON;
  const coverageJson = env.METADUSK_COVERAGE_REGISTRY_JSON;
  const mode = env.METADUSK_ABUSE_CONTROL_MODE ?? 'process-local-single-instance';
  if (mode !== 'process-local-single-instance') {
    throw new Error('METADUSK_ABUSE_CONTROL_MODE must be process-local-single-instance under the strict no-persistence policy.');
  }
  if (issuerJson === undefined && coverageJson === undefined) return undefined;
  if (issuerJson === undefined || coverageJson === undefined) {
    throw new Error('Both METADUSK_OIDC_ISSUERS_JSON and METADUSK_COVERAGE_REGISTRY_JSON are required together.');
  }

  const issuers = readIssuerConfigurations(parseJson(issuerJson, 'METADUSK_OIDC_ISSUERS_JSON'));
  const coverageRegistry = readCoverageRegistry(parseJson(coverageJson, 'METADUSK_COVERAGE_REGISTRY_JSON'));
  const providerAdapters = normalizeProviderAdapterRegistry(dependencies.providerAdapters ?? []);
  return {
    oidcValidator: new OidcTokenValidator({ issuers }),
    coverageRegistry,
    providerAdapters,
    ...(dependencies.tenantCallbackRegistry ? { tenantCallbackRegistry: dependencies.tenantCallbackRegistry } : {}),
    abuseControlMode: mode,
  };
}
