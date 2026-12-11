export const VERIFICATION_API_VERSION = 'v1' as const;

/** Canonical user-facing government ID classes. Provider mappings translate these labels where required. */
export const GOVERNMENT_ID_CLASSES = ['Passport','Driver’s Licence','Voter’s Card','National ID','Passport Card','Permanent Resident Card','Non-Citizen Travel Documents','Visa','Work Permit'] as const;
export type GovernmentIdClass = typeof GOVERNMENT_ID_CLASSES[number];

export const VERIFICATION_KINDS = [
  'individual_identity',
  'government_id',
  'face_match',
  'liveness',
  'business_registry',
  'business_ownership',
  'age_verification',
  'address_verification',
  'phone_verification',
  'email_verification',
  'aml_screening',
  'sanctions_screening',
  'pep_screening',
  'fraud_risk_assessment',
  'transaction_monitoring',
  'travel_rule',
] as const;

export type VerificationKind = typeof VERIFICATION_KINDS[number];

export type VerificationOutcome =
  | 'verified'
  | 'not_verified'
  | 'inconclusive'
  | 'manual_review'
  | 'not_supported';

export type VerificationStatus = 'accepted' | 'processing' | 'completed' | 'failed';

export type VerificationEvidenceType =
  | 'government_id_front'
  | 'government_id_back'
  | 'selfie'
  | 'selfie_center'
  | 'selfie_left'
  | 'selfie_right'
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
  readAt: string;
  sodBase64: string;
  dataGroups: readonly PassportChipDataGroup[];
}

export interface TransactionVerificationContext {
  assetCode: string;
  assetType: 'fiat' | 'virtual_asset';
  amount: string;
  originCountry: string;
  destinationCountry: string;
  originatorReference: string;
  beneficiaryReference: string;
  network?: string;
  transactionHash?: string;
}

export interface IdentityProfileAddress {
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode?: string;
  countryCode: string;
}

export interface IdentityProfileIdentifier {
  type: string;
  value: string;
  issuingCountry: string;
}

export interface IdentityProfile {
  givenName: string;
  middleName?: string;
  familyName: string;
  dateOfBirth: string;
  address?: IdentityProfileAddress;
  identifiers?: readonly IdentityProfileIdentifier[];
}

export interface CreateVerificationRequest {
  kind: VerificationKind;
  /** Customer-generated opaque reference used only for asynchronous callback correlation. */
  correlationId?: string;
  /** Exact country-specific government ID class selected by the user; validated against provider configuration. */
  selectedIdClass?: GovernmentIdClass;
  countryCode: string;
  subject: { reference: string; type: 'individual' | 'business' | 'transaction' };
  consent: { captured: boolean; capturedAt: string; noticeVersion: string };
  /** Optional request-scoped profile for approved individual identity checks. Never persisted or returned. */
  identityProfile?: IdentityProfile;
  /** Empty for reference-based checks, including customer-resolved government ID number checks; age, address, phone and email checks are also evidence-free. */
  evidence: readonly VerificationEvidence[];
  transaction?: TransactionVerificationContext;
  passportChip?: PassportChipBundle;
}

export interface VerificationCheckResult {
  check: VerificationKind;
  outcome: VerificationOutcome;
  reasonCodes: string[];
  checkedAt: string;
  source: { provider: 'metadusk-identity' };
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
  error: { code: string; message: string; requestId: string };
}

export const ALLOWED_OUTCOMES: readonly VerificationOutcome[] = [
  'verified', 'not_verified', 'inconclusive', 'manual_review', 'not_supported',
] as const;

export function isCountryCode(value: string): boolean {
  return /^[A-Z]{2}$/.test(value);
}
