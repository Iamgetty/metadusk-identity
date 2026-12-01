export const VERIFICATION_API_VERSION = 'v1' as const;

export type VerificationKind =
  | 'individual_identity'
  | 'government_id'
  | 'face_match'
  | 'liveness'
  | 'business_registry'
  | 'business_ownership';

export type VerificationOutcome =
  | 'verified'
  | 'not_verified'
  | 'inconclusive'
  | 'manual_review'
  | 'not_supported';

export type VerificationStatus =
  | 'accepted'
  | 'processing'
  | 'completed'
  | 'failed';

export type VerificationEvidenceType =
  | 'government_id_front'
  | 'government_id_back'
  | 'selfie'
  | 'business_registration';

export type VerificationEvidenceMediaType = 'image/jpeg' | 'image/png' | 'application/pdf';

export interface VerificationEvidence {
  type: VerificationEvidenceType;
  mediaType: VerificationEvidenceMediaType;
  /** Base64-encoded evidence; processed in memory and never returned or persisted. */
  data: string;
}

export interface PassportChipDataGroup {
  /** ICAO 9303 data-group number (DG1–DG16). */
  number: number;
  /** Base64-encoded raw EF.DG file bytes read from the passport chip. */
  dataBase64: string;
}

export interface PassportChipBundle {
  standard: 'icao9303';
  /** ISO-8601 UTC timestamp when the NFC read completed. */
  readAt: string;
  /** Base64-encoded raw EF.SOD CMS object. */
  sodBase64: string;
  /** Raw EF.DG files; DG1 is mandatory. */
  dataGroups: readonly PassportChipDataGroup[];
}

export interface CreateVerificationRequest {
  kind: VerificationKind;
  countryCode: string;
  subject: {
    reference: string;
    type: 'individual' | 'business';
  };
  consent: {
    captured: boolean;
    capturedAt: string;
    noticeVersion: string;
  };
  evidence: readonly VerificationEvidence[];
  /** Optional first-party NFC chip capture; validated and processed in-memory only. */
  passportChip?: PassportChipBundle;
}

export interface VerificationCheckResult {
  check: VerificationKind;
  outcome: VerificationOutcome;
  reasonCodes: string[];
  checkedAt: string;
  source: {
    provider: string;
  };
}

export interface VerificationResult {
  id: string;
  status: VerificationStatus;
  outcome?: VerificationOutcome;
  countryCode: string;
  policyVersion: string;
  createdAt: string;
  updatedAt: string;
  checks: VerificationCheckResult[];
}

export interface VerificationError {
  error: {
    code: string;
    message: string;
    requestId: string;
  };
}

export const ALLOWED_OUTCOMES: readonly VerificationOutcome[] = [
  'verified',
  'not_verified',
  'inconclusive',
  'manual_review',
  'not_supported',
] as const;

export function isCountryCode(value: string): boolean {
  return /^[A-Z]{2}$/.test(value);
}
