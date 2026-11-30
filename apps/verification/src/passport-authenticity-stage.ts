import type { CreateVerificationRequest } from './contracts.js';
import type { NativeVerificationStage, NativeVerificationStageResult } from './native-verification-pipeline.js';
import { OperationAbortedError } from './operation-timeout.js';

/**
 * Required passive-authentication evidence for an ePassport authenticity decision.
 * Chip authentication is deliberately not mandatory because support varies by
 * document generation; it must never be inferred from passive authentication.
 */
export type PassportAuthenticityCheck =
  | 'sod_signature'
  | 'document_signer_trust'
  | 'data_group_hashes'
  | 'mrz_data_group_consistency';

export type PassportAuthenticityCheckStatus = 'passed' | 'failed' | 'unavailable';

export interface PassportAuthenticityAssessment {
  check: PassportAuthenticityCheck;
  status: PassportAuthenticityCheckStatus;
}

/**
 * The verifier is a first-party cryptographic implementation boundary. It must
 * verify CMS/SOD signatures, the document-signer certificate chain against an
 * approved CSCA trust set, the hashes of supplied data groups, and consistency
 * between the parsed MRZ and DG1. It must not log, retain or persist evidence.
 *
 * This module enforces the decision contract; it does not implement CMS, PKI,
 * CSCA trust distribution or chip protocols and therefore is not itself a
 * cryptographic authenticity engine.
 */
export interface PassportAuthenticityVerifier {
  verify(
    request: CreateVerificationRequest,
    signal?: AbortSignal,
  ): Promise<readonly PassportAuthenticityAssessment[]>;
}

const REQUIRED_CHECKS: readonly PassportAuthenticityCheck[] = [
  'sod_signature',
  'document_signer_trust',
  'data_group_hashes',
  'mrz_data_group_consistency',
];

const ALLOWED_CHECKS = new Set<string>(REQUIRED_CHECKS);

/**
 * Converts a first-party passport passive-authentication verifier into the
 * native document-authenticity stage. Only a complete set of positive
 * cryptographic/integrity results can produce DOCUMENT_AUTHENTICITY_CONFIRMED.
 */
export function createPassportAuthenticityStage(
  verifier: PassportAuthenticityVerifier,
): NativeVerificationStage {
  if (!verifier || typeof verifier.verify !== 'function') {
    throw new TypeError('A first-party passport authenticity verifier is required.');
  }

  return {
    key: 'document_authenticity',
    async run(request, signal): Promise<NativeVerificationStageResult> {
      if (signal?.aborted) throw new OperationAbortedError();
      // A verifier must never claim passport authenticity without the raw chip files.
      if (!request.passportChip) {
        return { outcome: 'inconclusive', reasonCodes: ['INSUFFICIENT_EVIDENCE'] };
      }
      let assessments: readonly PassportAuthenticityAssessment[] | undefined;
      try {
        let onAbort: (() => void) | undefined;
        const verification = verifier.verify(request, signal);
        if (!signal) {
          assessments = await verification;
        } else {
          const aborted = new Promise<never>((_resolve, reject) => {
            onAbort = () => reject(new OperationAbortedError());
            signal.addEventListener('abort', onAbort, { once: true });
            if (signal.aborted) onAbort();
          });
          try {
            assessments = await Promise.race([verification, aborted]);
          } finally {
            if (onAbort) signal.removeEventListener('abort', onAbort);
          }
        }
      } catch (error) {
        if (error instanceof OperationAbortedError || signal?.aborted) {
          throw new OperationAbortedError();
        }
        return { outcome: 'inconclusive', reasonCodes: ['SOURCE_UNAVAILABLE'] };
      }

      if (signal?.aborted) throw new OperationAbortedError();
      if (!Array.isArray(assessments) || assessments.length !== REQUIRED_CHECKS.length) {
        return { outcome: 'inconclusive', reasonCodes: ['INSUFFICIENT_EVIDENCE'] };
      }

      const observed = new Map<string, PassportAuthenticityCheckStatus>();
      for (const assessment of assessments) {
        if (!assessment || typeof assessment !== 'object' ||
            !ALLOWED_CHECKS.has(assessment.check) ||
            !['passed', 'failed', 'unavailable'].includes(assessment.status) ||
            observed.has(assessment.check)) {
          return { outcome: 'inconclusive', reasonCodes: ['INSUFFICIENT_EVIDENCE'] };
        }
        observed.set(assessment.check, assessment.status);
      }

      if (REQUIRED_CHECKS.some(check => !observed.has(check))) {
        return { outcome: 'inconclusive', reasonCodes: ['INSUFFICIENT_EVIDENCE'] };
      }
      if (REQUIRED_CHECKS.some(check => observed.get(check) === 'failed')) {
        return { outcome: 'not_verified', reasonCodes: ['DOCUMENT_AUTHENTICITY_FAILED'] };
      }
      if (REQUIRED_CHECKS.some(check => observed.get(check) !== 'passed')) {
        return { outcome: 'inconclusive', reasonCodes: ['SOURCE_UNAVAILABLE'] };
      }
      return { outcome: 'verified', reasonCodes: ['DOCUMENT_AUTHENTICITY_CONFIRMED'] };
    },
  };
}
