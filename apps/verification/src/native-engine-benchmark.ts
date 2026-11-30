import type { NativeVerificationStageKey, NativeVerificationStageResult } from './native-verification-pipeline.js';

export type SyntheticFixtureLabel = 'positive' | 'negative';

export interface SyntheticBenchmarkFixture {
  readonly synthetic: true;
  readonly label: SyntheticFixtureLabel;
  readonly bytes: Uint8Array;
}

export interface SyntheticBenchmarkAdapter {
  readonly key: NativeVerificationStageKey;
  runSyntheticFixture(bytes: Uint8Array): Promise<NativeVerificationStageResult>;
}

export interface SyntheticBenchmarkMetrics {
  readonly stage: NativeVerificationStageKey;
  readonly fixtureCount: number;
  readonly positiveCount: number;
  readonly negativeCount: number;
  readonly trueAccepts: number;
  readonly falseRejects: number;
  readonly falseAccepts: number;
  readonly trueRejects: number;
  readonly inconclusivePositive: number;
  readonly inconclusiveNegative: number;
  readonly falseAcceptRate: number | null;
  readonly falseRejectRate: number | null;
  readonly inconclusiveRate: number | null;
}

const POSITIVE_SIGNAL: Readonly<Record<NativeVerificationStageKey, string>> = {
  document_detection: 'DOCUMENT_VALID',
  document_authenticity: 'DOCUMENT_AUTHENTICITY_CONFIRMED',
  face_match: 'FACE_MATCH',
  liveness: 'LIVENESS_CONFIRMED',
};
const NEGATIVE_SIGNALS: Readonly<Record<NativeVerificationStageKey, ReadonlySet<string>>> = {
  document_detection: new Set(['DOCUMENT_INVALID', 'DOCUMENT_EXPIRED', 'DOCUMENT_UNREADABLE']),
  document_authenticity: new Set(['DOCUMENT_AUTHENTICITY_FAILED']),
  face_match: new Set(['IDENTITY_MISMATCH', 'FACE_MISMATCH']),
  liveness: new Set(['LIVENESS_FAILED']),
};
const ALLOWED_REASON_CODES = new Set([
  'DOCUMENT_VALID', 'DOCUMENT_AUTHENTICITY_CONFIRMED', 'DOCUMENT_AUTHENTICITY_FAILED',
  'DOCUMENT_INVALID', 'DOCUMENT_EXPIRED', 'DOCUMENT_UNREADABLE', 'IDENTITY_MATCH',
  'IDENTITY_MISMATCH', 'FACE_MATCH', 'FACE_MISMATCH', 'LIVENESS_CONFIRMED',
  'LIVENESS_FAILED', 'RECORD_FOUND', 'RECORD_NOT_FOUND', 'OWNERSHIP_CONFIRMED',
  'OWNERSHIP_MISMATCH', 'INSUFFICIENT_EVIDENCE', 'DATA_MISMATCH',
  'MANUAL_REVIEW_REQUIRED', 'SOURCE_UNAVAILABLE', 'CONSENT_REQUIRED',
]);
const OUTCOMES = new Set(['verified', 'not_verified', 'inconclusive', 'manual_review', 'not_supported']);
const MAX_FIXTURES = 10_000;
const MAX_FIXTURE_BYTES = 5 * 1024 * 1024;

/**
 * In-memory measurement harness for a reviewed synthetic corpus. The synthetic
 * flag is caller-attested, not cryptographic proof. This is not model qualification
 * or a production decision policy. Only aggregate metrics leave this function.
 * Mutable fixture buffers are best-effort cleared on every path after an array
 * is accepted; JavaScript/runtime copies cannot be guaranteed erased.
 */
export async function runSyntheticStageBenchmark(
  adapter: SyntheticBenchmarkAdapter,
  fixtures: readonly SyntheticBenchmarkFixture[],
): Promise<SyntheticBenchmarkMetrics> {
  if (!Array.isArray(fixtures)) throw new TypeError('A bounded synthetic fixture array is required.');
  try {
    if (!adapter || !Object.hasOwn(POSITIVE_SIGNAL, adapter.key) ||
        fixtures.length === 0 || fixtures.length > MAX_FIXTURES) {
      throw new TypeError('A supported stage and bounded synthetic fixture set are required.');
    }
    for (const fixture of fixtures) {
      if (!fixture || fixture.synthetic !== true || !(fixture.bytes instanceof Uint8Array) ||
          fixture.bytes.byteLength === 0 || fixture.bytes.byteLength > MAX_FIXTURE_BYTES ||
          (fixture.label !== 'positive' && fixture.label !== 'negative')) {
        throw new TypeError('Only bounded, explicitly synthetic fixtures are accepted.');
      }
    }

    let positiveCount = 0, negativeCount = 0;
    let trueAccepts = 0, falseRejects = 0, falseAccepts = 0, trueRejects = 0;
    let inconclusivePositive = 0, inconclusiveNegative = 0;
    for (const fixture of fixtures) {
      if (fixture.label === 'positive') positiveCount++;
      else negativeCount++;

      let result: NativeVerificationStageResult;
      try {
        result = await adapter.runSyntheticFixture(fixture.bytes);
      } catch {
        throw new Error('Synthetic benchmark stage execution failed.');
      }
      if (!result || !OUTCOMES.has(result.outcome) || !Array.isArray(result.reasonCodes) ||
          result.reasonCodes.length > 12 ||
          result.reasonCodes.some(code => typeof code !== 'string' || !ALLOWED_REASON_CODES.has(code))) {
        throw new Error('Synthetic benchmark stage returned an invalid result.');
      }

      const codes = new Set(result.reasonCodes);
      const hasPositive = codes.has(POSITIVE_SIGNAL[adapter.key]);
      const hasNegative = [...NEGATIVE_SIGNALS[adapter.key]].some(code => codes.has(code));
      if ((result.outcome === 'verified' && (!hasPositive || hasNegative)) ||
          (result.outcome === 'not_verified' && (!hasNegative || hasPositive))) {
        throw new Error('Synthetic benchmark stage returned a contradictory or unsupported decision.');
      }

      if (result.outcome === 'inconclusive' || result.outcome === 'manual_review' || result.outcome === 'not_supported') {
        if (fixture.label === 'positive') inconclusivePositive++;
        else inconclusiveNegative++;
      } else if (fixture.label === 'positive') {
        if (result.outcome === 'verified') trueAccepts++;
        else falseRejects++;
      } else if (result.outcome === 'verified') {
        falseAccepts++;
      } else {
        trueRejects++;
      }
    }

    const total = positiveCount + negativeCount;
    return {
      stage: adapter.key, fixtureCount: total, positiveCount, negativeCount,
      trueAccepts, falseRejects, falseAccepts, trueRejects,
      inconclusivePositive, inconclusiveNegative,
      falseAcceptRate: negativeCount ? falseAccepts / negativeCount : null,
      falseRejectRate: positiveCount ? falseRejects / positiveCount : null,
      inconclusiveRate: total ? (inconclusivePositive + inconclusiveNegative) / total : null,
    };
  } finally {
    for (const fixture of fixtures) {
      try { if (fixture?.bytes instanceof Uint8Array) fixture.bytes.fill(0); } catch { /* best effort */ }
    }
  }
}
