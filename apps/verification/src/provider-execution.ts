import { ALLOWED_OUTCOMES, type CreateVerificationRequest, type VerificationCheckResult } from './contracts.js';
import { assertAdapterSupports, ProviderEvidenceValidationError, type ProviderAdapter, type ProviderAdapterCheckResult, type ProviderAsyncSubmissionContext, type ProviderVerificationContext } from './provider-adapter.js';
import { OperationAbortedError, runWithTimeout } from './operation-timeout.js';

export const DEFAULT_PROVIDER_CHECK_TIMEOUT_MS = 20_000;

export class AsyncVerificationStateUnavailableError extends Error {
  constructor() {
    super('Asynchronous verification state protection is not configured for this service instance.');
    this.name = 'AsyncVerificationStateUnavailableError';
  }
}

export class AsyncCallbackUnavailableError extends Error {
  constructor() {
    super('Asynchronous verification callbacks are not configured for this service instance.');
    this.name = 'AsyncCallbackUnavailableError';
  }
}

export class ProviderExecutionError extends Error {
  constructor() {
    super('The verification provider could not complete this check.');
    this.name = 'ProviderExecutionError';
  }
}

// Provider-supplied strings must never be copied into a response merely because
// they look code-like: identifiers can be embedded in otherwise valid strings.
export const ALLOWED_REASON_CODES: ReadonlySet<string> = new Set([
  'DOCUMENT_VALID',
  'DOCUMENT_INVALID',
  'DOCUMENT_EXPIRED',
  'DOCUMENT_UNREADABLE',
  'IDENTITY_MATCH',
  'IDENTITY_MISMATCH',
  'FACE_MATCH',
  'FACE_MISMATCH',
  'LIVENESS_CONFIRMED',
  'LIVENESS_FAILED',
  'RECORD_FOUND',
  'RECORD_NOT_FOUND',
  'OWNERSHIP_CONFIRMED',
  'OWNERSHIP_MISMATCH',
  'INSUFFICIENT_EVIDENCE',
  'DATA_MISMATCH',
  'MANUAL_REVIEW_REQUIRED',
  'SOURCE_UNAVAILABLE',
  'CONSENT_REQUIRED',
  'AGE_THRESHOLD_MET',
  'AGE_THRESHOLD_NOT_MET',
  'AGE_THRESHOLD_UNDETERMINED',
  'ADDRESS_CONFIRMED',
  'ADDRESS_NOT_CONFIRMED',
  'PHONE_OWNERSHIP_CONFIRMED',
  'PHONE_OWNERSHIP_NOT_CONFIRMED',
  'EMAIL_OWNERSHIP_CONFIRMED',
  'EMAIL_OWNERSHIP_NOT_CONFIRMED',
  'SOURCE_DATA_MISMATCH',
  'SOURCE_DATA_STALE',
  'SANCTIONS_MATCH_FOUND',
  'SANCTIONS_NO_MATCH',
  'PEP_MATCH_FOUND',
  'PEP_NO_MATCH',
  'AML_ALERT_FOUND',
  'AML_NO_ALERT',
  'FRAUD_SIGNAL_FOUND',
  'FRAUD_SIGNAL_NOT_FOUND',
  'TRANSACTION_RISK_LOW',
  'TRANSACTION_RISK_ELEVATED',
  'TRANSACTION_RISK_HIGH',
  'TRAVEL_RULE_DATA_COMPLETE',
  'TRAVEL_RULE_DATA_INCOMPLETE',
  'BENEFICIARY_VASP_IDENTIFIED',
  'BENEFICIARY_VASP_UNAVAILABLE',
]);

/**
 * Execute one provider check outside any database transaction.
 *
 * The adapter boundary is deliberately narrow: provider output is validated
 * and rebuilt from an allowlisted result vocabulary before it can enter
 * Metadusk Identity's domain model. Raw provider payloads and arbitrary
 * provider error messages are discarded.
 */
function clearProviderOutput(value: unknown): void {
  const seen = new WeakSet<object>();
  let visited = 0;
  const clear = (current: unknown, depth: number): void => {
    if (!current || typeof current !== 'object' || depth > 32 || visited >= 10_000) return;
    if (seen.has(current)) return;
    seen.add(current);
    visited += 1;

    try {
      if (ArrayBuffer.isView(current)) {
        new Uint8Array(current.buffer, current.byteOffset, current.byteLength).fill(0);
        return;
      }
      if (current instanceof ArrayBuffer) {
        new Uint8Array(current).fill(0);
        return;
      }
      if (current instanceof Map) {
        for (const [key, item] of current) {
          if (visited >= 10_000) break;
          visited += 1;
          clear(key, depth + 1);
          clear(item, depth + 1);
        }
        current.clear();
        return;
      }
      if (current instanceof Set) {
        for (const item of current) {
          if (visited >= 10_000) break;
          visited += 1;
          clear(item, depth + 1);
        }
        current.clear();
        return;
      }
      if (Array.isArray(current)) {
        for (let index = 0; index < current.length && visited < 10_000; index += 1) {
          visited += 1;
          const item = current[index];
          if (typeof item === 'string') current[index] = '';
          else clear(item, depth + 1);
        }
        current.length = 0;
        return;
      }

      for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(current))) {
        if (!('value' in descriptor)) continue;
        if (typeof descriptor.value === 'string') {
          if (descriptor.writable) Reflect.set(current, key, '');
        } else {
          clear(descriptor.value, depth + 1);
        }
      }
    } catch {
      // Provider objects may be frozen, proxied or otherwise non-mutable.
    }
  };
  clear(value, 0);
}

/**
 * Execute one provider check outside any database transaction.
 *
 * Provider output is validated and rebuilt from an allowlisted result
 * vocabulary. The adapter-owned result graph is then best-effort scrubbed,
 * including unexpected nested payloads and binary buffers, before returning.
 */
export async function executeProviderCheck(
  adapter: ProviderAdapter,
  request: CreateVerificationRequest,
  context: ProviderVerificationContext,
  timeoutMs = DEFAULT_PROVIDER_CHECK_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<VerificationCheckResult> {
  assertAdapterSupports(adapter, request.countryCode, request.kind);

  let providerResult: unknown;
  try {
    providerResult = await runWithTimeout(async (signal) => {
      if (signal.aborted) throw new OperationAbortedError();
      await adapter.validateEvidence(request, signal);
      if (signal.aborted) throw new OperationAbortedError();
      return adapter.verify(request, context, signal);
    }, timeoutMs, clearProviderOutput, signal);
    const result = providerResult as ProviderAdapterCheckResult;

    if (
      !result ||
      result.check !== request.kind ||
      !ALLOWED_OUTCOMES.includes(result.outcome) ||
      typeof result.checkedAt !== 'string' ||
      !Number.isFinite(Date.parse(result.checkedAt)) ||
      !Array.isArray(result.reasonCodes) ||
      result.reasonCodes.length > 32 ||
      !result.reasonCodes.every((code) => typeof code === 'string' && ALLOWED_REASON_CODES.has(code)) ||
      !result.source ||
      result.source.provider !== adapter.key
    ) {
      throw new ProviderExecutionError();
    }

    return {
      check: request.kind,
      outcome: result.outcome,
      reasonCodes: [...result.reasonCodes],
      checkedAt: new Date(result.checkedAt).toISOString(),
      source: { provider: 'metadusk-identity' },
    };
  } catch (error) {
    if (error instanceof OperationAbortedError || error instanceof ProviderExecutionError || error instanceof ProviderEvidenceValidationError) throw error;
    // Provider exceptions can contain credentials, identifiers or raw payloads.
    throw new ProviderExecutionError();
  } finally {
    clearProviderOutput(providerResult);
  }
}


/**
 * Submit an asynchronous provider job without exposing upstream job identifiers.
 * The callback target and signing secret are resolved from trusted tenant runtime
 * configuration; the customer request contributes only its opaque correlation ID.
 */
export async function executeAsyncProviderSubmission(
  adapter: ProviderAdapter,
  request: CreateVerificationRequest,
  context: ProviderAsyncSubmissionContext,
  timeoutMs = 60_000,
  signal?: AbortSignal,
): Promise<string | void> {
  assertAdapterSupports(adapter, request.countryCode, request.kind);
  if (typeof adapter.submitAsync !== 'function') throw new ProviderExecutionError();

  try {
    return await runWithTimeout(async (operationSignal) => {
      if (operationSignal.aborted) throw new OperationAbortedError();
      await adapter.validateEvidence(request, operationSignal);
      if (operationSignal.aborted) throw new OperationAbortedError();
      return await adapter.submitAsync!(request, context, operationSignal);
    }, timeoutMs, undefined, signal);
  } catch (error) {
    if (error instanceof OperationAbortedError || error instanceof ProviderEvidenceValidationError) throw error;
    throw new ProviderExecutionError();
  }
}
