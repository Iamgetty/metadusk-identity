import { createHash } from 'node:crypto';
import type { CreateVerificationRequest, VerificationKind } from './contracts.js';
import type { ProviderAdapter, ProviderAdapterCheckResult, ProviderAsyncSubmissionContext, ProviderVerificationContext } from './provider-adapter.js';
import { buildPersonaDatabaseVerificationInput, type PersonaCountryFieldMapping } from './persona-database-fields.js';
import { createMtsCallbackStateToken } from './provider-callback-relay.js';
import { resolveTenantCallbackTarget, type TenantCallbackRegistry } from './tenant-callback-configuration.js';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { isMtsInitialLaunchCountry, type MtsInitialLaunchCountryCode } from './mts-launch-countries.js';

export interface PersonaDatabaseTransactionSubmitter {
  (input: { transactionTypeId: string; referenceId: string; fields: Record<string, string>; idempotencyKey?: string }, signal?: AbortSignal): Promise<void>;
}

export interface PersonaDatabaseAdapterOptions {
  countryMapping: PersonaCountryFieldMapping;
  productIds: readonly string[];
  assuranceLevels: readonly string[];
  submitTransaction: PersonaDatabaseTransactionSubmitter;
  status?: 'enabled' | 'disabled';
  adapterKey?: string;
}

const ADAPTER_KEY = 'persona-database';
const ADAPTER_KEY_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;
const PRODUCT = /^[a-z][a-z0-9-]{1,63}$/;
const ASSURANCE = /^[a-z][a-z0-9_-]{0,31}$/;
const KINDS: readonly VerificationKind[] = ['government_id'];

/**
 * Persona's private database-verification adapter. It accepts only the
 * validated MTS identity profile, resolves the tenant callback from the
 * operator registry, and sends a short-lived encrypted state token as the
 * provider reference_id. No Persona identifier or response reaches callers.
 *
 * The submitter is an internal transport dependency, never customer input.
 * The adapter is disabled by default and country-specific instances must be
 * independently qualified before registration.
 */
export function createPersonaDatabaseAdapter(options: PersonaDatabaseAdapterOptions): ProviderAdapter & {
  readonly adapterKey: string;
  readonly countryCodes: readonly MtsInitialLaunchCountryCode[];
  readonly productIds: readonly string[];
  readonly assuranceLevels: readonly string[];
  readonly status: 'enabled' | 'disabled';
} {
  const mapping = options?.countryMapping;
  if (!mapping || !isMtsInitialLaunchCountry(mapping.countryCode) ||
      !Array.isArray(options.productIds) || options.productIds.length < 1 || options.productIds.length > 64 ||
      options.productIds.some(value => typeof value !== 'string' || !PRODUCT.test(value)) ||
      new Set(options.productIds).size !== options.productIds.length ||
      !Array.isArray(options.assuranceLevels) || options.assuranceLevels.length < 1 || options.assuranceLevels.length > 16 ||
      options.assuranceLevels.some(value => typeof value !== 'string' || !ASSURANCE.test(value)) ||
      new Set(options.assuranceLevels).size !== options.assuranceLevels.length ||
      typeof options.submitTransaction !== 'function' ||
      (options.adapterKey !== undefined && (typeof options.adapterKey !== 'string' || !ADAPTER_KEY_PATTERN.test(options.adapterKey))) ||
      (options.status !== undefined && options.status !== 'enabled' && options.status !== 'disabled')) {
    throw new TypeError('The internal Persona adapter configuration is invalid.');
  }

  const countryCodes = Object.freeze([mapping.countryCode as MtsInitialLaunchCountryCode]);
  const productIds = Object.freeze([...options.productIds]);
  const assuranceLevels = Object.freeze([...options.assuranceLevels]);
  const status = options.status ?? 'disabled';
  const adapterKey = options.adapterKey ?? ADAPTER_KEY;

  const validateRequest = (request: CreateVerificationRequest): void => {
    if (!request || request.kind !== 'government_id' || request.subject.type !== 'individual' ||
        request.countryCode !== mapping.countryCode || request.evidence.length !== 0 ||
        !request.identityProfile) {
      throw new Error('The submitted identity profile is not supported.');
    }
    // Build once during validation to ensure all country-required fields exist.
    // The synthetic reference is never submitted or retained.
    buildPersonaDatabaseVerificationInput(request.identityProfile, 'A'.repeat(256), mapping);
  };

  const adapter: ProviderAdapter & {
    readonly adapterKey: string;
    readonly countryCodes: readonly MtsInitialLaunchCountryCode[];
    readonly productIds: readonly string[];
    readonly assuranceLevels: readonly string[];
    readonly status: 'enabled' | 'disabled';
  } = {
    key: adapterKey,
    adapterKey,
    countryCodes,
    productIds,
    assuranceLevels,
    status,
    capabilities: Object.freeze({ countryCodes, verificationKinds: KINDS }),
    async validateEvidence(request: CreateVerificationRequest): Promise<void> {
      validateRequest(request);
    },
    async verify(_request: CreateVerificationRequest, _context: ProviderVerificationContext): Promise<ProviderAdapterCheckResult> {
      throw new Error('Persona database verification requires asynchronous submission.');
    },
    async submitAsync(
      request: CreateVerificationRequest,
      context: ProviderAsyncSubmissionContext,
      signal?: AbortSignal,
    ): Promise<void> {
      if (status !== 'enabled') throw new Error('Persona verification is unavailable.');
      validateRequest(request);
      const target = resolveTenantCallbackTarget(
        context.callback.tenantCallbackRegistry as TenantCallbackRegistry,
        context.tenantId,
      );
      const stateToken = createMtsCallbackStateToken(context.callback.stateEncryptionKey, {
        callbackUrl: target.callbackUrl,
        callbackSecret: target.callbackSecret,
        correlationId: context.callback.correlationId,
        allowedCustomerCallbackHosts: target.allowedHosts,
        expiresAt: context.callback.expiresAt,
      });
      const transaction = buildPersonaDatabaseVerificationInput(
        request.identityProfile!,
        stateToken,
        mapping,
      );
      // Repeated submissions for the same tenant/correlation and Transaction
      // Type reuse one Persona idempotency key even though a fresh encrypted
      // callback-state token is generated for each attempt.
      transaction.idempotencyKey = 'mts-' + createHash('sha256')
        .update('metadusk-persona-verification-v1\\0')
        .update(context.tenantId).update('\\0')
        .update(context.callback.correlationId).update('\\0')
        .update(mapping.transactionTypeId).digest('hex');
      try {
        await options.submitTransaction(transaction, signal);
      } finally {
        clearSensitiveMemory(transaction);
      }
    },
  };
  return Object.freeze(adapter);
}
