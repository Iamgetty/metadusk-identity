import type {
  CreateVerificationRequest,
  VerificationCheckResult,
  VerificationKind,
} from './contracts.js';

export interface ProviderCapabilities {
  countryCodes: readonly string[];
  verificationKinds: readonly VerificationKind[];
}

export interface ProviderVerificationContext {
  tenantId: string;
  verificationId: string;
  policyVersion: string;
  requestedAt: string;
}

/** Optional callback delivery material for providers that use callback ingress. */
export interface ProviderAsyncCallbackContext {
  mtsCallbackBaseUrl: string;
  allowedMtsCallbackHosts: readonly string[];
  tenantCallbackRegistry: import('./tenant-callback-configuration.js').TenantCallbackRegistry;
}

/** Request-scoped cryptographic context for asynchronous provider submissions. */
export interface ProviderAsyncSubmissionContext extends ProviderVerificationContext {
  correlationId: string;
  stateEncryptionKey: Uint8Array;
  expiresAt: number;
  /** Delivery configuration is optional; polling providers do not need a callback. */
  callback?: ProviderAsyncCallbackContext;
}

/** Safe signal that submitted evidence is malformed or unsupported. */
export class ProviderEvidenceValidationError extends Error {
  constructor() {
    super('The submitted evidence is invalid or unsupported.');
    this.name = 'ProviderEvidenceValidationError';
  }
}

export type ProviderAdapterCheckResult = Omit<VerificationCheckResult, 'source'> & {
  source: { provider: string };
};

export interface ProviderAdapter {
  readonly key: string;
  readonly capabilities: ProviderCapabilities;

  /**
   * Fully parse and validate every submitted evidence file before any provider
   * call. Implementations must use bounded, safe decoding and reject malformed,
   * truncated, polyglot, unsupported or policy-incompatible content. Signature
   * sniffing in the generic HTTP layer is only an early filter, not validation.
   */
  validateEvidence(request: CreateVerificationRequest, signal?: AbortSignal): Promise<void>;

  verify(
    request: CreateVerificationRequest,
    context: ProviderVerificationContext,
    signal?: AbortSignal,
  ): Promise<ProviderAdapterCheckResult>;

  /** Optional asynchronous submission path; it returns no provider identifiers or payloads. */
  submitAsync?(
    request: CreateVerificationRequest,
    context: ProviderAsyncSubmissionContext,
    signal?: AbortSignal,
  ): Promise<string | void>;

  /** Retrieves a provider run without retaining verification state in MTS. */
  pollAsync?(providerRunId: string, signal?: AbortSignal, correlationToken?: string): Promise<{ status: 'processing' | 'completed'; outcome?: 'verified' | 'not_verified' }>;
}

/**
 * Adapters may only be registered after legal authorization, provider access,
 * data-processing terms, retention and country coverage have been reviewed.
 * Implementations must return normalized/redacted results and must not persist,
 * log, trace, cache or retain raw identity documents, biometrics, national
 * identifiers, credentials or provider payloads. Do not retain request or
 * response object references after verify() settles. Implementations must honor
 * the supplied AbortSignal for validation, synchronous verification and asynchronous job submission; a timeout is
 * enforced by the service, but an adapter that ignores cancellation may continue
 * its own underlying work. The service clears
 * writable references as defense-in-depth; that is not a substitute for this
 * adapter contract or a provider's contractual no-retention commitment.
 */
export function assertAdapterSupports(
  adapter: ProviderAdapter,
  countryCode: string,
  kind: VerificationKind,
): void {
  if (!adapter.capabilities.countryCodes.includes(countryCode)) {
    throw new Error(`Provider "${adapter.key}" is not approved for ${countryCode}.`);
  }
  if (!adapter.capabilities.verificationKinds.includes(kind)) {
    throw new Error(`Provider "${adapter.key}" does not support ${kind}.`);
  }
}
