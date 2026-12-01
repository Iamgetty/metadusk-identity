import type { CreateVerificationRequest } from './contracts.js';
import type { NativeVerificationStage, NativeVerificationStageResult } from './native-verification-pipeline.js';
import { parseTd3PassportMrz } from './mrz-td3.js';
import { OperationAbortedError } from './operation-timeout.js';

export type MrzTextExtractor = (request: CreateVerificationRequest, signal?: AbortSignal) => Promise<string | null>;

/**
 * Adapts an injected OCR/MRZ text extractor to the document-detection stage.
 * OCR itself is not included here. Parsed personal fields are deliberately not
 * returned, logged, or retained; only a normalized check outcome is emitted.
 */
export function createTd3MrzValidationStage(extractMrz: MrzTextExtractor, referenceDate: () => Date = () => new Date()): NativeVerificationStage {
  return {
    key: 'document_detection',
    async run(request, signal): Promise<NativeVerificationStageResult> {
      if (signal?.aborted) throw new OperationAbortedError();
      let text: string | null;
      try {
        if (!signal) {
          text = await extractMrz(request);
        } else {
          let onAbort: (() => void) | undefined;
          const aborted = new Promise<never>((_resolve, reject) => {
            onAbort = () => reject(new OperationAbortedError());
            signal.addEventListener('abort', onAbort, { once: true });
            if (signal.aborted) onAbort();
          });
          try { text = await Promise.race([extractMrz(request, signal), aborted]); }
          finally { if (onAbort) signal.removeEventListener('abort', onAbort); }
        }
      } catch (error) {
        if (error instanceof OperationAbortedError || signal?.aborted) throw new OperationAbortedError();
        return { outcome: 'inconclusive', reasonCodes: ['DOCUMENT_UNREADABLE'] };
      }
      if (signal?.aborted) throw new OperationAbortedError();
      if (!text) return { outcome: 'inconclusive', reasonCodes: ['DOCUMENT_UNREADABLE'] };
      // TD3 is exactly two 44-character lines; reject oversized OCR output before parsing.
      if (text.length > 256) return { outcome: 'inconclusive', reasonCodes: ['DOCUMENT_UNREADABLE'] };
      const parsed = parseTd3PassportMrz(text, referenceDate());
      text = null;
      if (!parsed) return { outcome: 'inconclusive', reasonCodes: ['DOCUMENT_UNREADABLE'] };
      const expired = parsed.expired;
      const valid = parsed.valid;
      // Clear parsed identity fields best-effort before returning the normalized result.
      parsed.surname = '';
      parsed.givenNames = '';
      parsed.documentNumber = '';
      parsed.nationality = '';
      parsed.birthDateYYMMDD = '';
      parsed.expiryDateYYMMDD = '';
      parsed.issuingState = '';
      parsed.documentCode = '';
      if (expired) return { outcome: 'not_verified', reasonCodes: ['DOCUMENT_EXPIRED'] };
      if (!parsed.expiryDateCalendarValid) return { outcome: 'not_verified', reasonCodes: ['DOCUMENT_INVALID'] };
      return valid
        ? { outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'] }
        : { outcome: 'not_verified', reasonCodes: ['DOCUMENT_INVALID'] };
    },
  };
}
