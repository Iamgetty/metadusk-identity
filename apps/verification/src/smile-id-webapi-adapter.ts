import { isAfricanCountryCode } from './country-coverage.js';
import type { AfricanCountryCode } from './country-coverage.js';
import { VERIFICATION_KINDS, type CreateVerificationRequest, type VerificationEvidenceType, type VerificationKind } from './contracts.js';
import { ProviderEvidenceValidationError, type ProviderAdapter, type ProviderAdapterCheckResult, type ProviderAsyncSubmissionContext, type ProviderVerificationContext } from './provider-adapter.js';
import type { SmileIdConfiguration } from './smile-id-auth.js';
import { submitSmileIdWebApiJobWithCustomerCallback, validateSmileIdEvidenceImages, type SmileIdEvidenceImage } from './smile-id-webapi.js';
import { clearSensitiveMemory } from './sensitive-memory.js';

const ADAPTER_KEY = /^[a-z][a-z0-9-]{1,63}$/;
const PRODUCT_ID = /^[a-z][a-z0-9-]{1,63}$/;
const ASSURANCE_LEVEL = /^[a-z][a-z0-9_-]{0,31}$/;
const EVIDENCE_TYPES = new Set<VerificationEvidenceType>([
  'government_id_front', 'government_id_back', 'selfie', 'business_registration',
]);

export interface SmileIdWebApiAdapterOptions {
  /** Internal route key; never returned to the customer. */
  adapterKey: string;
  countryCodes: readonly AfricanCountryCode[];
  productIds: readonly string[];
  assuranceLevels: readonly string[];
  verificationKinds: readonly VerificationKind[];
  /** Partner-account-approved job type. */
  jobType: 2 | 4;
  /** Explicit mapping from MTS evidence categories to supported upstream image types. */
  imageTypeIds: Partial<Readonly<Record<VerificationEvidenceType, 0 | 2>>>;
  configuration: SmileIdConfiguration;
  /** Test-only transport injection. Production uses the native fetch implementation. */
  fetcher?: typeof fetch;
  /** Defaults to disabled so constructing an adapter cannot activate a route. */
  status?: 'enabled' | 'disabled';
}

function validateOptions(options: SmileIdWebApiAdapterOptions): void {
  if (!options || typeof options !== 'object' ||
      !ADAPTER_KEY.test(options.adapterKey) ||
      !Array.isArray(options.countryCodes) || options.countryCodes.length < 1 || options.countryCodes.length > 54 ||
      !Array.isArray(options.productIds) || options.productIds.length < 1 || options.productIds.length > 64 ||
      !Array.isArray(options.assuranceLevels) || options.assuranceLevels.length < 1 || options.assuranceLevels.length > 16 ||
      !Array.isArray(options.verificationKinds) || options.verificationKinds.length < 1 ||
      ![2, 4].includes(options.jobType) ||
      !options.configuration || options.configuration.environment !== 'sandbox' ||
      typeof options.configuration.partnerId !== 'string' || !options.configuration.partnerId ||
      typeof options.configuration.apiKey !== 'string' || !options.configuration.apiKey ||
      (options.fetcher !== undefined && typeof options.fetcher !== 'function') ||
      (options.fetcher !== undefined && process.env.NODE_ENV === 'production') ||
      (options.status !== undefined && options.status !== 'enabled' && options.status !== 'disabled') ||
      !options.imageTypeIds || typeof options.imageTypeIds !== 'object' || Array.isArray(options.imageTypeIds)) {
    throw new TypeError('The internal asynchronous adapter configuration is invalid.');
  }
  if (new Set(options.countryCodes).size !== options.countryCodes.length ||
      options.countryCodes.some(value => !isAfricanCountryCode(value)) ||
      new Set(options.productIds).size !== options.productIds.length ||
      new Set(options.assuranceLevels).size !== options.assuranceLevels.length ||
      new Set(options.verificationKinds).size !== options.verificationKinds.length ||
      options.productIds.some(value => !PRODUCT_ID.test(value)) ||
      options.assuranceLevels.some(value => !ASSURANCE_LEVEL.test(value)) ||
      options.verificationKinds.some(value => !VERIFICATION_KINDS.includes(value))) {
    throw new TypeError('The internal asynchronous adapter configuration is invalid.');
  }
  const allowedKeys = new Set(EVIDENCE_TYPES);
  if (Object.keys(options.imageTypeIds).some(key => !allowedKeys.has(key as VerificationEvidenceType)) ||
      Object.values(options.imageTypeIds).some(value => value !== 0 && value !== 2) ||
      Object.keys(options.imageTypeIds).length < 1) {
    throw new TypeError('The internal asynchronous adapter configuration is invalid.');
  }
}

/**
 * Creates a provider-private asynchronous adapter. It is sandbox-only and
 * disabled by default. The callback destination is resolved from the trusted
 * tenant registry inside the job-submission helper; no provider identifiers
 * or raw upstream response are returned from submitAsync.
 */
export function createSmileIdWebApiAdapter(options: SmileIdWebApiAdapterOptions): ProviderAdapter & {
  readonly adapterKey: string;
  readonly countryCodes: readonly AfricanCountryCode[];
  readonly productIds: readonly string[];
  readonly assuranceLevels: readonly string[];
  readonly status: 'enabled' | 'disabled';
} {
  validateOptions(options);
  const imageTypeIds = Object.freeze({ ...options.imageTypeIds });
  const countryCodes = Object.freeze([...options.countryCodes]);
  const productIds = Object.freeze([...options.productIds]);
  const assuranceLevels = Object.freeze([...options.assuranceLevels]);
  const verificationKinds = Object.freeze([...options.verificationKinds]);
  const capabilities = Object.freeze({ countryCodes, verificationKinds });
  const status = options.status ?? 'disabled';

  const adapter: ProviderAdapter & {
    readonly adapterKey: string;
    readonly countryCodes: readonly AfricanCountryCode[];
    readonly productIds: readonly string[];
    readonly assuranceLevels: readonly string[];
    readonly status: 'enabled' | 'disabled';
  } = {
    key: options.adapterKey,
    adapterKey: options.adapterKey,
    countryCodes,
    productIds,
    assuranceLevels,
    status,
    capabilities,
    async validateEvidence(request: CreateVerificationRequest): Promise<void> {
      if (!request || !Array.isArray(request.evidence) || request.evidence.length < 1 || request.evidence.length > 8 ||
          request.evidence.some((item: CreateVerificationRequest['evidence'][number]) => !item || !EVIDENCE_TYPES.has(item.type) ||
            imageTypeIds[item.type] === undefined ||
            (item.mediaType !== 'image/jpeg' && item.mediaType !== 'image/png') ||
            typeof item.data !== 'string' || item.data.length < 4)) {
        throw new ProviderEvidenceValidationError();
      }
      const images: SmileIdEvidenceImage[] = request.evidence.map((item: CreateVerificationRequest['evidence'][number]) => ({
        imageTypeId: imageTypeIds[item.type]!,
        imageBase64: item.data,
      }));
      try { validateSmileIdEvidenceImages(images); }
      catch { throw new ProviderEvidenceValidationError(); }
      finally { clearSensitiveMemory(images); }
    },
    async verify(
      _request: CreateVerificationRequest,
      _context: ProviderVerificationContext,
      _signal?: AbortSignal,
    ): Promise<ProviderAdapterCheckResult> {
      throw new Error('This adapter requires asynchronous submission.');
    },
    async submitAsync(
      request: CreateVerificationRequest,
      context: ProviderAsyncSubmissionContext,
      signal?: AbortSignal,
    ): Promise<void> {
      const images: SmileIdEvidenceImage[] = request.evidence.map(item => ({
        imageTypeId: imageTypeIds[item.type]!,
        imageBase64: item.data,
      }));
      let prepared: unknown;
      if (!context.callback.mtsCallbackBaseUrl || !context.callback.allowedMtsCallbackHosts || !context.callback.tenantCallbackRegistry) {
        throw new Error('Smile ID callback configuration is unavailable.');
      }
      try {
        prepared = await submitSmileIdWebApiJobWithCustomerCallback(
          options.configuration,
          context.callback.stateEncryptionKey,
          {
            jobType: options.jobType,
            mtsCallbackBaseUrl: context.callback.mtsCallbackBaseUrl,
            allowedMtsCallbackHosts: context.callback.allowedMtsCallbackHosts,
            tenantId: context.tenantId,
            tenantCallbackRegistry: context.callback.tenantCallbackRegistry,
            correlationId: context.callback.correlationId,
            callbackExpiresAt: context.callback.expiresAt,
            ...(options.jobType === 2 ? { userReference: context.verificationId } : {}),
          },
          images,
          { ...(signal ? { signal } : {}), ...(options.fetcher ? { fetcher: options.fetcher } : {}) },
        );
      } finally {
        clearSensitiveMemory(images);
        clearSensitiveMemory(prepared);
      }
    },
  };
  return Object.freeze(adapter);
}
