import { randomUUID } from 'node:crypto';
import type { CreateVerificationRequest, VerificationResult } from './contracts.js';
import { CoverageUnavailableError, resolveCountryCoverage, type ApprovedProviderAdapter, type CountryCoverageRegistry } from './country-coverage.js';
import { AsyncCallbackUnavailableError, AsyncVerificationStateUnavailableError, ProviderExecutionError, executeAsyncProviderSubmission, executeProviderCheck } from './provider-execution.js';
import type { ProviderAdapter, ProviderAsyncSubmissionContext } from './provider-adapter.js';
import { validateCreateVerificationRequest, VerificationRequestValidationError } from './request-validation.js';
import { aggregateNativeOutcome, executeNativeVerificationPipeline, type NativeVerificationStage } from './native-verification-pipeline.js';
import { assertEngineQualificationScope, assertProductionEngineQualifications, type EngineQualificationRecord } from './engine-qualification.js';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { createPersonaAttemptAccountReferenceId, createPersonaVerificationId } from './persona-verification-id.js';

export interface StatelessVerificationOptions {
  /** Must come from a separately validated, trusted authorization context. */
  tenantId: string;
  request: CreateVerificationRequest;
  productId: string;
  registry: CountryCoverageRegistry;
  adapters: readonly (ApprovedProviderAdapter & ProviderAdapter)[];
  /** Optional local engines; face_match requests use these when all four stages are installed. */
  nativeVerificationStages?: readonly NativeVerificationStage[];
  nativeEngineQualifications?: readonly EngineQualificationRecord[];
  /** Encryption material for opaque asynchronous verification IDs; independent of callback delivery. */
  asyncVerificationIdEncryption?: { stateEncryptionKey: Uint8Array; expiresAt: number };
  /** Present only for providers that deliver results through a callback. */
  asyncCallback?: { stateEncryptionKey: Uint8Array; expiresAt: number } & NonNullable<ProviderAsyncSubmissionContext['callback']>;
  now?: () => Date;
  signal?: AbortSignal;
}

/**
 * Execute a verification entirely within the request lifecycle.
 *
 * No case, result, evidence, provider response, idempotency record or audit
 * event is persisted. The returned result is delivered to the caller; Metadusk Identity
 * retains no result history. Evidence references are cleared in this process
 * after execution. Provider adapters must not log or persist submitted data.
 */
function clearRequestReferences(value: unknown): void {
  clearSensitiveMemory(value);
}

export async function executeStatelessVerification(
  options: StatelessVerificationOptions,
): Promise<VerificationResult> {
  const now = options.now ?? (() => new Date());
  let request: CreateVerificationRequest | undefined;
  try {
    // Reject unqualified production engines before parsing submitted evidence.
    // This keeps the production gate deterministic and prevents parser availability
    // from masking a missing independent engine qualification decision.
    if (process.env.NODE_ENV === 'production' && options.productId === 'kyc' &&
        options.request?.kind === 'face_match' && options.nativeVerificationStages) {
      assertProductionEngineQualifications(options.nativeVerificationStages,
        options.nativeEngineQualifications ?? [], now());
    }
    request = await validateCreateVerificationRequest(options.request, now(), options.productId, options.signal);
    const { tenantId, registry, adapters } = options;
    if (typeof tenantId !== 'string' || tenantId.length < 1 || tenantId.length > 128 ||
        /[\u0000-\u001f\u007f]/.test(tenantId)) {
      throw new TypeError('A validated tenant context is required.');
    }

    const createdAt = now();
    if (!(createdAt instanceof Date) || !Number.isFinite(createdAt.getTime())) {
      throw new TypeError('The request clock is invalid.');
    }

    // Resolve the country/product approval gate before either provider-backed or
    // native execution. Native local engines must never bypass legal, privacy,
    // security, operations and country-route approvals.
    const usesNativePipeline = options.productId === 'kyc' && request.kind === 'face_match' && Boolean(options.nativeVerificationStages);
    const route = resolveCountryCoverage(registry, adapters, {
      countryCode: request.countryCode,
      productId: options.productId,
      subjectType: request.subject.type === 'individual' ? 'person' :
        request.subject.type === 'business' ? 'business' : 'transaction',
      assuranceLevel: 'standard',
      ...(usesNativePipeline ? {} : { verificationKind: request.kind }),
      now: createdAt,
    });

    // Cross-border transaction products require explicit live approval in both
    // origin and destination jurisdictions, backed by the same adapter. A live
    // origin route alone must never authorize a destination-country transfer.
    const destinationRoute = request.transaction
      ? resolveCountryCoverage(registry, adapters, {
          countryCode: request.transaction.destinationCountry,
          productId: options.productId,
          subjectType: 'transaction',
          assuranceLevel: 'standard',
          verificationKind: request.kind,
          now: createdAt,
        })
      : undefined;
    if (destinationRoute && destinationRoute.adapter.adapterKey !== route.adapter.adapterKey) {
      throw new CoverageUnavailableError();
    }

    const verificationId = randomUUID();

    // Native multi-stage path is opt-in through runtime injection. It currently
    // uses the bundled local passport MRZ OCR stage when explicitly injected; authenticity, face-match and liveness engines must still be supplied.
    if (options.productId === 'kyc' && request.kind === 'face_match' && options.nativeVerificationStages) {
      // The native pipeline owns and clears the validated request in its finally
      // block. Snapshot only the non-sensitive jurisdiction needed for the
      // normalized response before handing over that request.
      const resultCountryCode = request.countryCode;
      if (process.env.NODE_ENV === 'production') {
        const qualifications = options.nativeEngineQualifications ?? [];
        // Scope-only metadata must never be sufficient to enable a biometric engine.
        // The full qualification gate ran before evidence parsing above.
        assertEngineQualificationScope(qualifications, request.countryCode, options.productId,
          request.evidence.map(item => item.type), createdAt);
      }
      const checks = await executeNativeVerificationPipeline(request, options.nativeVerificationStages, now, undefined, options.signal);
      const completedAt = now();
      if (!(completedAt instanceof Date) || !Number.isFinite(completedAt.getTime())) {
        throw new TypeError('The request clock is invalid.');
      }
      return {
        id: verificationId,
        status: 'completed',
        outcome: aggregateNativeOutcome(checks.map(item => item.outcome)),
        countryCode: resultCountryCode,
        policyVersion: route.coverage.policyVersion,
        createdAt: createdAt.toISOString(),
        updatedAt: completedAt.toISOString(),
        checks,
      };
    }

    const adapter = adapters.find((candidate) => candidate.adapterKey === route.adapter.adapterKey);
    if (!adapter || adapter.key !== route.adapter.adapterKey) throw new CoverageUnavailableError();

    const providerContext = {
      tenantId,
      verificationId,
      policyVersion: destinationRoute
        ? route.coverage.policyVersion + '+' + destinationRoute.coverage.policyVersion
        : route.coverage.policyVersion,
      requestedAt: createdAt.toISOString(),
    };

    if (adapter.submitAsync) {
      if (adapter.pollAsync) {
        if (!options.asyncVerificationIdEncryption) throw new AsyncVerificationStateUnavailableError();
        const inquiryReferenceId = createPersonaAttemptAccountReferenceId(tenantId, request.subject.reference, request.correlationId ?? verificationId);
        const providerRunId = await executeAsyncProviderSubmission(adapter, request, {
          ...providerContext,
          correlationId: request.correlationId ?? verificationId,
          stateEncryptionKey: options.asyncVerificationIdEncryption.stateEncryptionKey,
          expiresAt: options.asyncVerificationIdEncryption.expiresAt,
        }, undefined, options.signal);
        if (typeof providerRunId !== 'string' || !/^wfr_[A-Za-z0-9]+$/.test(providerRunId)) {
          throw new ProviderExecutionError();
        }
        const opaqueVerificationId = createPersonaVerificationId(options.asyncVerificationIdEncryption.stateEncryptionKey, {
          tenantId,
          adapterKey: adapter.key,
          workflowRunId: providerRunId,
          inquiryReferenceId,
          expiresAt: options.asyncVerificationIdEncryption.expiresAt,
        }, createdAt.getTime());
        return {
          id: opaqueVerificationId,
          status: 'accepted',
          countryCode: request.countryCode,
          policyVersion: providerContext.policyVersion,
          createdAt: createdAt.toISOString(),
          updatedAt: createdAt.toISOString(),
          checks: [],
        };
      }
      if (!options.asyncCallback) throw new AsyncCallbackUnavailableError();
      await executeAsyncProviderSubmission(adapter, request, {
        ...providerContext,
        correlationId: request.correlationId ?? verificationId,
        stateEncryptionKey: options.asyncCallback.stateEncryptionKey,
        expiresAt: options.asyncCallback.expiresAt,
        callback: {
          ...(options.asyncCallback.mtsCallbackBaseUrl ? { mtsCallbackBaseUrl: options.asyncCallback.mtsCallbackBaseUrl } : {}),
          ...(options.asyncCallback.allowedMtsCallbackHosts ? { allowedMtsCallbackHosts: options.asyncCallback.allowedMtsCallbackHosts } : {}),
          ...(options.asyncCallback.tenantCallbackRegistry ? { tenantCallbackRegistry: options.asyncCallback.tenantCallbackRegistry } : {}),
        },
      }, undefined, options.signal);
      return {
        id: verificationId,
        status: 'accepted',
        countryCode: request.countryCode,
        policyVersion: providerContext.policyVersion,
        createdAt: createdAt.toISOString(),
        updatedAt: createdAt.toISOString(),
        checks: [],
      };
    }
    if (request.correlationId !== undefined) throw new VerificationRequestValidationError();

    const check = await executeProviderCheck(adapter, request, providerContext, undefined, options.signal);
    const completedAt = now();
    if (!(completedAt instanceof Date) || !Number.isFinite(completedAt.getTime())) {
      throw new TypeError('The request clock is invalid.');
    }

    return {
      id: verificationId,
      status: 'completed',
      outcome: check.outcome,
      countryCode: request.countryCode,
      policyVersion: destinationRoute
        ? route.coverage.policyVersion + '+' + destinationRoute.coverage.policyVersion
        : route.coverage.policyVersion,
      createdAt: createdAt.toISOString(),
      updatedAt: completedAt.toISOString(),
      checks: [check],
    };
  } finally {
    // Best-effort reference clearing; managed runtimes do not guarantee physical erasure.
    if (request) clearRequestReferences(request);
    clearRequestReferences(options.request);
  }
}
