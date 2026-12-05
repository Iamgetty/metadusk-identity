import type { CreateVerificationRequest, VerificationOutcome, VerificationKind, VerificationCheckResult } from './contracts.js';
import { OperationAbortedError, runWithTimeout } from './operation-timeout.js';
import { clearSensitiveMemory } from './sensitive-memory.js';

export type NativeVerificationStageKey = 'document_detection' | 'document_authenticity' | 'face_match' | 'liveness';

export interface NativeVerificationStageResult {
  outcome: VerificationOutcome;
  reasonCodes: string[];
}

export interface NativeVerificationStage {
  readonly key: NativeVerificationStageKey;
  /** Required in production and matched against an independently approved qualification record. */
  readonly engineId?: string;
  readonly engineVersion?: string;
  /** SHA-256 of the exact model/runtime artifact qualified for production. */
  readonly artifactSha256?: string;
  /** Stage implementations must process evidence transiently and must not log, retain, or persist it. */
  run(request: CreateVerificationRequest, signal?: AbortSignal): Promise<NativeVerificationStageResult>;
}

const STAGE_TO_CHECK: Readonly<Record<NativeVerificationStageKey, VerificationKind>> = {
  document_detection: 'government_id',
  document_authenticity: 'individual_identity',
  face_match: 'face_match',
  liveness: 'liveness',
};

const ALLOWED_OUTCOMES = new Set<VerificationOutcome>([
  'verified', 'not_verified', 'inconclusive', 'manual_review', 'not_supported',
]);
const ALLOWED_REASON_CODES = new Set([
  'DOCUMENT_VALID', 'DOCUMENT_AUTHENTICITY_CONFIRMED', 'DOCUMENT_AUTHENTICITY_FAILED', 'DOCUMENT_INVALID', 'DOCUMENT_EXPIRED', 'DOCUMENT_UNREADABLE',
  'IDENTITY_MATCH', 'IDENTITY_MISMATCH', 'FACE_MATCH', 'FACE_MISMATCH',
  'LIVENESS_CONFIRMED', 'LIVENESS_FAILED', 'RECORD_FOUND', 'RECORD_NOT_FOUND',
  'OWNERSHIP_CONFIRMED', 'OWNERSHIP_MISMATCH', 'INSUFFICIENT_EVIDENCE',
  'DATA_MISMATCH', 'MANUAL_REVIEW_REQUIRED', 'SOURCE_UNAVAILABLE', 'CONSENT_REQUIRED',
]);

export const DEFAULT_NATIVE_STAGE_TIMEOUT_MS = 12_000;

export class NativePipelineConfigurationError extends Error {
  constructor() {
    super('The native verification pipeline is not fully configured.');
    this.name = 'NativePipelineConfigurationError';
  }
}

export class NativeStageExecutionError extends Error {
  constructor() {
    super('A native verification stage could not safely complete.');
    this.name = 'NativeStageExecutionError';
  }
}

function clearRequest(request: CreateVerificationRequest): void {
  clearSensitiveMemory(request);
}

function clearStageOutput(
  value: unknown,
  seen = new WeakSet<object>(),
  depth = 0,
  budget = { visited: 0 },
): void {
  if (!value || typeof value !== 'object' || depth > 32 || budget.visited >= 10_000) return;
  if (seen.has(value)) return;
  seen.add(value);
  budget.visited += 1;
  try {
    if (ArrayBuffer.isView(value)) {
      new Uint8Array(value.buffer, value.byteOffset, value.byteLength).fill(0);
      return;
    }
    if (value instanceof ArrayBuffer) {
      new Uint8Array(value).fill(0);
      return;
    }
    if (value instanceof Map) {
      for (const [key, item] of value) {
        if (budget.visited >= 10_000) break;
        budget.visited += 1;
        clearStageOutput(key, seen, depth + 1, budget);
        clearStageOutput(item, seen, depth + 1, budget);
      }
      value.clear();
      return;
    }
    if (value instanceof Set) {
      for (const item of value) {
        if (budget.visited >= 10_000) break;
        budget.visited += 1;
        clearStageOutput(item, seen, depth + 1, budget);
      }
      value.clear();
      return;
    }
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length && budget.visited < 10_000; index += 1) {
        budget.visited += 1;
        const item = value[index];
        if (typeof item === 'string') value[index] = '';
        else clearStageOutput(item, seen, depth + 1, budget);
      }
      value.length = 0;
      return;
    }
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
      if (!('value' in descriptor)) continue;
      if (typeof descriptor.value === 'string') {
        if (descriptor.writable) Reflect.set(value, key, '');
      } else {
        clearStageOutput(descriptor.value, seen, depth + 1, budget);
      }
    }
  } catch {
    // Stage-owned objects may be frozen, proxied or non-mutable.
  }
}

const REQUIRED_FAILURE_SIGNAL: Readonly<Record<NativeVerificationStageKey, readonly string[]>> = {
  document_detection: ['DOCUMENT_INVALID', 'DOCUMENT_EXPIRED', 'DOCUMENT_UNREADABLE'],
  document_authenticity: ['DOCUMENT_AUTHENTICITY_FAILED'],
  face_match: ['IDENTITY_MISMATCH', 'FACE_MISMATCH'],
  liveness: ['LIVENESS_FAILED'],
};

const FAILURE_REASON_CODES = new Set([
  'DOCUMENT_INVALID', 'DOCUMENT_EXPIRED', 'DOCUMENT_UNREADABLE', 'DOCUMENT_AUTHENTICITY_FAILED',
  'IDENTITY_MISMATCH', 'FACE_MISMATCH', 'LIVENESS_FAILED',
  'RECORD_NOT_FOUND', 'OWNERSHIP_MISMATCH', 'DATA_MISMATCH',
]);
function normalizeStageResult(key: NativeVerificationStageKey, result: NativeVerificationStageResult): NativeVerificationStageResult {
  if (!result || !ALLOWED_OUTCOMES.has(result.outcome) || !Array.isArray(result.reasonCodes) ||
      result.reasonCodes.length > 12 || result.reasonCodes.some(code =>
        typeof code !== 'string' || !ALLOWED_REASON_CODES.has(code))) {
    throw new NativeStageExecutionError();
  }
  const reasonCodes = [...new Set(result.reasonCodes)];
  // An engine cannot claim success while simultaneously reporting a negative signal.
  const requiredPositiveSignal: Record<NativeVerificationStageKey, string> = {
    document_detection: 'DOCUMENT_VALID',
    document_authenticity: 'DOCUMENT_AUTHENTICITY_CONFIRMED',
    face_match: 'FACE_MATCH',
    liveness: 'LIVENESS_CONFIRMED',
  };
  const hasPositiveSignal = reasonCodes.includes(requiredPositiveSignal[key]);
  const hasFailureSignal = REQUIRED_FAILURE_SIGNAL[key].some(code => reasonCodes.includes(code));
  if (result.outcome === 'verified') {
    if (reasonCodes.some(code => FAILURE_REASON_CODES.has(code)) || !hasPositiveSignal) {
      throw new NativeStageExecutionError();
    }
  } else if (result.outcome === 'not_verified') {
    if (hasPositiveSignal || !hasFailureSignal) throw new NativeStageExecutionError();
  }
  return { outcome: result.outcome, reasonCodes };
}

/** Verified requires every stage to pass. A negative result dominates, then review, unsupported, inconclusive. */
export function aggregateNativeOutcome(outcomes: readonly VerificationOutcome[]): VerificationOutcome {
  if (!outcomes.length) return 'inconclusive';
  if (outcomes.includes('not_verified')) return 'not_verified';
  if (outcomes.includes('manual_review')) return 'manual_review';
  if (outcomes.includes('not_supported')) return 'not_supported';
  if (outcomes.includes('inconclusive')) return 'inconclusive';
  return outcomes.every(value => value === 'verified') ? 'verified' : 'inconclusive';
}

/**
 * Executes a multi-stage native ID/selfie pipeline sequentially in-memory.
 * This orchestrates engines but does not itself perform OCR, image authenticity,
 * face matching, or liveness; production stages must be backed by vetted engines.
 */
export async function executeNativeVerificationPipeline(
  request: CreateVerificationRequest,
  stages: readonly NativeVerificationStage[],
  now: () => Date = () => new Date(),
  stageTimeoutMs = DEFAULT_NATIVE_STAGE_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<VerificationCheckResult[]> {
  const required: NativeVerificationStageKey[] = ['document_detection', 'document_authenticity', 'face_match', 'liveness'];
  try {
    if (stages.length !== required.length || new Set(stages.map(stage => stage.key)).size !== required.length ||
        required.some(key => !stages.some(stage => stage.key === key))) {
      throw new NativePipelineConfigurationError();
    }
    const hasFront = request.evidence.some(item => item.type === 'government_id_front');
    const hasSelfie = request.evidence.some(item => item.type === 'selfie');
    if (!hasFront || !hasSelfie) throw new NativePipelineConfigurationError();

    const checks: VerificationCheckResult[] = [];
    for (const key of required) {
      const stage = stages.find(item => item.key === key)!;
      let raw: NativeVerificationStageResult;
      try {
        raw = await runWithTimeout(stageSignal => {
          if (stageSignal.aborted) throw new OperationAbortedError();
          return stage.run(request, stageSignal);
        }, stageTimeoutMs, clearStageOutput, signal);
      } catch (error) {
        if (error instanceof OperationAbortedError) throw error;
        throw new NativeStageExecutionError();
      }
      let normalized: NativeVerificationStageResult;
      try {
        normalized = normalizeStageResult(key, raw);
      } finally {
        clearStageOutput(raw);
      }
      const checkedAt = now();
      if (!(checkedAt instanceof Date) || !Number.isFinite(checkedAt.getTime())) throw new NativeStageExecutionError();
      checks.push({
        check: STAGE_TO_CHECK[key],
        outcome: normalized.outcome,
        reasonCodes: normalized.reasonCodes,
        checkedAt: checkedAt.toISOString(),
        source: { provider: 'metadusk-identity' },
      });
    }
    return checks;
  } finally {
    clearRequest(request);
  }
}
