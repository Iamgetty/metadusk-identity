import type { SmileIdConfiguration } from './smile-id-auth.js';
import { submitSmileIdBasicKyc, type SmileIdFetch } from './smile-id-client.js';
import type { SmileIdIdTypeRegistry } from './smile-id-id-types.js';
import type { RuntimeProviderAdapter } from './provider-runtime-registry.js';
import type { CreateVerificationRequest } from './contracts.js';
import type { ProviderVerificationContext } from './provider-adapter.js';
import type { CustomerSourceResolverRuntime } from './customer-source-resolver-config.js';
import { resolveCustomerBasicKycSource, type CustomerSourceResolverTransport } from './customer-source-resolver.js';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { ProviderEvidenceValidationError, type ProviderAdapterCheckResult } from './provider-adapter.js';

export const SMILE_ID_BASIC_KYC_ADAPTER_KEY = 'smile-id-basic-kyc';

/**
 * Private provider adapter. It consumes transient customer-owned source
 * attributes and returns only MTS reason codes/outcome. Provider job IDs,
 * user IDs, result codes and raw attributes never leave this adapter.
 */
export function createSmileIdBasicKycAdapter(
  configuration: SmileIdConfiguration,
  idTypeRegistry: SmileIdIdTypeRegistry,
  resolverRuntime: CustomerSourceResolverRuntime,
  resolverTransport: CustomerSourceResolverTransport,
  options: { enabled?: boolean; audience?: string; fetcher?: SmileIdFetch } = {},
): RuntimeProviderAdapter | undefined {
  const countryCodes = idTypeRegistry.getConfiguredCountries();
  if (countryCodes.length === 0) return undefined;
  const key = SMILE_ID_BASIC_KYC_ADAPTER_KEY;
  return Object.freeze({
    key,
    adapterKey: key,
    status: options.enabled === true && configuration.environment === 'sandbox' ? 'enabled' as const : 'disabled' as const,
    countryCodes,
    productIds: ['kyc'],
    assuranceLevels: ['standard'],
    capabilities: {
      countryCodes,
      verificationKinds: ['government_id' as const],
    },
    async validateEvidence(request: CreateVerificationRequest, signal?: AbortSignal) {
      if (signal?.aborted || request.kind !== 'government_id' ||
          request.subject.type !== 'individual' || request.evidence.length !== 0) {
        throw new ProviderEvidenceValidationError();
      }
    },
    async verify(request: CreateVerificationRequest, context: ProviderVerificationContext, signal?: AbortSignal): Promise<ProviderAdapterCheckResult> {
      const tenant = resolverRuntime.tenants.get(context.tenantId);
      if (!tenant || signal?.aborted) {
        throw new Error('Customer source resolution is unavailable.');
      }
      let attributes: Awaited<ReturnType<typeof resolveCustomerBasicKycSource>> | undefined;
      try {
        attributes = await resolveCustomerBasicKycSource(
          request,
          tenant,
          resolverRuntime.signing,
          resolverTransport,
          { audience: options.audience ?? 'metadusk-mts-basic-kyc', ...(signal ? { signal } : {}) },
        );
        const providerResult = await submitSmileIdBasicKyc(configuration, attributes, {
          idTypeRegistry,
          ...(signal ? { signal } : {}),
          ...(options.fetcher ? { fetcher: options.fetcher } : {}),
        });
        const reasonCode = providerResult.outcome === 'verified'
          ? 'IDENTITY_MATCH'
          : providerResult.outcome === 'not_verified'
            ? 'IDENTITY_MISMATCH'
            : 'SOURCE_UNAVAILABLE';
        return {
          check: 'government_id',
          outcome: providerResult.outcome,
          reasonCodes: [reasonCode],
          checkedAt: providerResult.checkedAt,
          source: { provider: key },
        };
      } finally {
        if (attributes) clearSensitiveMemory(attributes);
      }
    },
  });
}
