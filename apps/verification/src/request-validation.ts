import { GOVERNMENT_ID_CLASSES, VERIFICATION_KINDS, type CreateVerificationRequest, type GovernmentIdClass, type VerificationEvidence } from './contracts.js';
import { validateEvidenceInIsolatedProcess } from './evidence-validation-process.js';
import { validatePassportChipBundle } from './passport-chip-validation.js';
import { getProductCapability } from './product-capabilities.js';
import { validateIdentityProfile } from './identity-profile-validation.js';

export class VerificationRequestValidationError extends Error {
  constructor() {
    super('The verification request is invalid.');
    this.name = 'VerificationRequestValidationError';
  }
}

const MAX_EVIDENCE_ITEMS = 7;
const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const MAX_EVIDENCE_BASE64_LENGTH = Math.ceil(MAX_EVIDENCE_BYTES / 3) * 4;
const MAX_TOTAL_EVIDENCE_BYTES = 10 * 1024 * 1024;
const MAX_SUBJECT_REFERENCE = 128;
const MAX_NOTICE_VERSION = 64;
const MAX_FUTURE_CONSENT_SKEW_MS = 5 * 60 * 1000;
const KINDS: ReadonlySet<string> = new Set(VERIFICATION_KINDS);
const EVIDENCE_TYPES = new Set(['government_id_front', 'government_id_back', 'selfie', 'selfie_center', 'selfie_left', 'selfie_right', 'business_registration']);
const MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'application/pdf']);
const TRANSACTION_KINDS = new Set(['transaction_monitoring', 'travel_rule']);
const PERSONAL_IDENTITY_KINDS = new Set(['age_verification', 'address_verification', 'phone_verification', 'email_verification']);
const EVIDENCE_FREE_KINDS = new Set(['age_verification', 'address_verification', 'phone_verification', 'email_verification', 'aml_screening', 'sanctions_screening', 'pep_screening', 'fraud_risk_assessment', 'transaction_monitoring', 'travel_rule']);

/** Whether a verification kind is part of a product's implemented request contract. */
export function isVerificationKindSupportedByProduct(productId: string, kind: string): boolean {
  return getProductCapability(productId)?.supportedVerificationKinds.includes(kind) ?? false;
}

function isGovernmentIdClass(value: unknown): value is GovernmentIdClass {\n  return typeof value === 'string' && (GOVERNMENT_ID_CLASSES as readonly string[]).includes(value);\n}\n\nfunction plainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isBase64Character(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) || code === 43 || code === 47;
}

function base64Value(code: number): number {
  if (code >= 65 && code <= 90) return code - 65;
  if (code >= 97 && code <= 122) return code - 97 + 26;
  if (code >= 48 && code <= 57) return code - 48 + 52;
  return code === 43 ? 62 : 63;
}

function decodedBase64Length(value: string): number | null {
  if (!value || value.length > MAX_EVIDENCE_BASE64_LENGTH || value.length % 4 !== 0) return null;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const dataEnd = value.length - padding;
  if (dataEnd < 2) return null;
  for (let index = 0; index < dataEnd; index += 1) {
    if (!isBase64Character(value.charCodeAt(index))) return null;
  }
  if (padding === 2 && (base64Value(value.charCodeAt(dataEnd - 1)) & 15) !== 0) return null;
  if (padding === 1 && (base64Value(value.charCodeAt(dataEnd - 1)) & 3) !== 0) return null;
  return (value.length / 4) * 3 - padding;
}


function hasDeclaredFileSignature(value: string, mediaType: string): boolean {
  const decodedLength = decodedBase64Length(value);
  if (decodedLength === null || decodedLength < 1 || decodedLength > MAX_EVIDENCE_BYTES) return false;
  // Cheap signature screening only. All structural image checks and bounded
  // decompression run in a disposable child process, never on the API event loop.
  const prefix = Buffer.from(value.slice(0, 24), 'base64');
  if (mediaType === 'image/png') {
    return prefix.length >= 8 && prefix.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mediaType === 'image/jpeg') return prefix.length >= 3 && prefix[0] === 0xff && prefix[1] === 0xd8 && prefix[2] === 0xff;
  if (mediaType === 'application/pdf') return prefix.length >= 5 && prefix.subarray(0, 5).toString('ascii') === '%PDF-';
  return false;
}

function validEvidence(value: unknown): value is VerificationEvidence {
  if (!plainRecord(value) || !hasOnlyKeys(value, ['type', 'mediaType', 'data']) ||
      typeof value.type !== 'string' || !EVIDENCE_TYPES.has(value.type) ||
      typeof value.mediaType !== 'string' || !MEDIA_TYPES.has(value.mediaType) ||
      typeof value.data !== 'string') return false;
  if ((value.type === 'selfie' || value.type === 'selfie_center' || value.type === 'selfie_left' || value.type === 'selfie_right') && value.mediaType === 'application/pdf') return false;
  if (!hasDeclaredFileSignature(value.data, value.mediaType)) return false;
  return true;
}

/**
 * Validate a bounded evidence envelope and declared media-type signature before
 * any provider is invoked. Signature sniffing is not a full file parser: each
 * approved provider adapter must still perform strict format/content validation.
 * Evidence stays as base64 text in the request lifecycle; this module never
 * writes it to disk, logs it, or returns it as part of a verification result.
 */
export async function validateCreateVerificationRequest(
  value: unknown,
  now: Date = new Date(),
  productId?: string,
  signal?: AbortSignal,
): Promise<CreateVerificationRequest> {
  if (!plainRecord(value) ||
      !hasOnlyKeys(value, ['kind', 'countryCode', 'subject', 'consent', 'evidence', 'transaction', 'passportChip', 'correlationId', 'identityProfile', 'selectedIdClass']) ||
      typeof value.kind !== 'string' || !KINDS.has(value.kind) ||
      (productId !== undefined && !isVerificationKindSupportedByProduct(productId, value.kind)) ||
      typeof value.countryCode !== 'string' || !/^[A-Z]{2}$/.test(value.countryCode) ||
      (value.selectedIdClass !== undefined && !isGovernmentIdClass(value.selectedIdClass)) ||
      (value.correlationId !== undefined && (typeof value.correlationId !== 'string' ||
        !/^[A-Za-z0-9._:-]{1,128}$/.test(value.correlationId))) ||
      !plainRecord(value.subject) ||
      !hasOnlyKeys(value.subject, ['reference', 'type']) ||
      typeof value.subject.reference !== 'string' ||
      value.subject.reference.length < 1 || value.subject.reference.length > MAX_SUBJECT_REFERENCE ||
      /[\u0000-\u001f\u007f]/.test(value.subject.reference) ||
      (value.subject.type !== 'individual' && value.subject.type !== 'business' && value.subject.type !== 'transaction') ||
      !plainRecord(value.consent) ||
      !hasOnlyKeys(value.consent, ['captured', 'capturedAt', 'noticeVersion']) ||
      value.consent.captured !== true ||
      typeof value.consent.capturedAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value.consent.capturedAt) ||
      !Number.isFinite(Date.parse(value.consent.capturedAt)) ||
      Date.parse(value.consent.capturedAt) > now.getTime() + MAX_FUTURE_CONSENT_SKEW_MS ||
      typeof value.consent.noticeVersion !== 'string' ||
      value.consent.noticeVersion.length < 1 || value.consent.noticeVersion.length > MAX_NOTICE_VERSION ||
      !Array.isArray(value.evidence) || value.evidence.length < (EVIDENCE_FREE_KINDS.has(value.kind) || value.kind === 'government_id' ? 0 : 1) ||
      value.evidence.length > MAX_EVIDENCE_ITEMS || !value.evidence.every(validEvidence)) {
    throw new VerificationRequestValidationError();
  }

  let identityProfile: CreateVerificationRequest['identityProfile'];
  if (value.selectedIdClass !== undefined && value.kind !== 'government_id') throw new VerificationRequestValidationError();
  if (value.identityProfile !== undefined) {
    if (value.subject.type !== 'individual' || value.kind !== 'government_id') throw new VerificationRequestValidationError();
    try {
      identityProfile = validateIdentityProfile(value.identityProfile, now);
    } catch {
      throw new VerificationRequestValidationError();
    }
  }

  const evidence = value.evidence as VerificationEvidence[];
  const transactionKind = TRANSACTION_KINDS.has(value.kind);
  const transaction = value.transaction;
  if (transactionKind) {
    if (!plainRecord(transaction) || !hasOnlyKeys(transaction, ['assetCode', 'assetType', 'amount', 'originCountry', 'destinationCountry', 'originatorReference', 'beneficiaryReference', 'network', 'transactionHash']) ||
        typeof transaction.assetCode !== 'string' || !/^[A-Z0-9]{2,12}$/.test(transaction.assetCode) ||
        (transaction.assetType !== 'fiat' && transaction.assetType !== 'virtual_asset') ||
        typeof transaction.amount !== 'string' || !/^(?:0|[1-9]\d{0,29})(?:\.\d{1,18})?$/.test(transaction.amount) || !/[1-9]/.test(transaction.amount) ||
        typeof transaction.originCountry !== 'string' || !/^[A-Z]{2}$/.test(transaction.originCountry) ||
        typeof transaction.destinationCountry !== 'string' || !/^[A-Z]{2}$/.test(transaction.destinationCountry) ||
        typeof transaction.originatorReference !== 'string' || transaction.originatorReference.length < 1 || transaction.originatorReference.length > MAX_SUBJECT_REFERENCE || /[\u0000-\u001f\u007f]/.test(transaction.originatorReference) ||
        typeof transaction.beneficiaryReference !== 'string' || transaction.beneficiaryReference.length < 1 || transaction.beneficiaryReference.length > MAX_SUBJECT_REFERENCE || /[\u0000-\u001f\u007f]/.test(transaction.beneficiaryReference) ||
        (transaction.network !== undefined && (typeof transaction.network !== 'string' || transaction.network.length < 1 || transaction.network.length > 64 || /[\u0000-\u001f\u007f]/.test(transaction.network))) ||
        (transaction.transactionHash !== undefined && (typeof transaction.transactionHash !== 'string' || transaction.transactionHash.length < 8 || transaction.transactionHash.length > 128 || !/^[A-Za-z0-9:_-]+$/.test(transaction.transactionHash))) ||
        transaction.originCountry !== value.countryCode || value.subject.type !== 'transaction') throw new VerificationRequestValidationError();
  } else if (transaction !== undefined || value.subject.type === 'transaction') {
    throw new VerificationRequestValidationError();
  }
  let passportChip: ReturnType<typeof validatePassportChipBundle> = null;
  if (value.passportChip !== undefined) {
    if (EVIDENCE_FREE_KINDS.has(value.kind) || value.kind === 'liveness' || value.kind === 'business_registry' || value.kind === 'business_ownership' ||
        value.subject.type !== 'individual') throw new VerificationRequestValidationError();
    passportChip = validatePassportChipBundle(value.passportChip, now);
    if (!passportChip) throw new VerificationRequestValidationError();
  }
  if (evidence.length > 0 && !await validateEvidenceInIsolatedProcess(evidence, signal)) throw new VerificationRequestValidationError();
  const seen = new Set<string>();
  let totalBytes = 0;
  for (const item of evidence) {
    if (seen.has(item.type)) throw new VerificationRequestValidationError();
    seen.add(item.type);
    const bytes = decodedBase64Length(item.data);
    if (bytes === null || bytes < 1 || bytes > MAX_EVIDENCE_BYTES) throw new VerificationRequestValidationError();
    totalBytes += bytes;
    if (totalBytes > MAX_TOTAL_EVIDENCE_BYTES) throw new VerificationRequestValidationError();
  }

  const requiresFront = value.kind === 'individual_identity' || value.kind === 'face_match';
  const evidenceFreePersonalCheck = PERSONAL_IDENTITY_KINDS.has(value.kind);
  const requiresSelfie = value.kind === 'face_match' || value.kind === 'liveness';
  const requiresBusinessDocument = value.kind === 'business_registry' || value.kind === 'business_ownership';
  if ((evidenceFreePersonalCheck && (value.subject.type !== 'individual' || evidence.length !== 0)) ||
      (EVIDENCE_FREE_KINDS.has(value.kind) && evidence.length !== 0) ||
      (requiresFront && !seen.has('government_id_front')) ||
      (requiresSelfie && !seen.has('selfie')) ||
      (requiresBusinessDocument && !seen.has('business_registration')) ||
      (value.subject.type === 'business' && !requiresBusinessDocument && !EVIDENCE_FREE_KINDS.has(value.kind)) ||
      (value.subject.type === 'individual' && (requiresBusinessDocument || transactionKind)) ||
      (value.subject.type === 'transaction' && !transactionKind)) {
    throw new VerificationRequestValidationError();
  }

  const transactionContext = transactionKind && plainRecord(transaction) ? {
    assetCode: transaction.assetCode as string,
    assetType: transaction.assetType as 'fiat' | 'virtual_asset',
    amount: transaction.amount as string,
    originCountry: transaction.originCountry as string,
    destinationCountry: transaction.destinationCountry as string,
    originatorReference: transaction.originatorReference as string,
    beneficiaryReference: transaction.beneficiaryReference as string,
    ...(typeof transaction.network === 'string' ? { network: transaction.network } : {}),
    ...(typeof transaction.transactionHash === 'string' ? { transactionHash: transaction.transactionHash } : {}),
  } : undefined;

  return {
    kind: value.kind as CreateVerificationRequest['kind'],
    ...(typeof value.correlationId === 'string' ? { correlationId: value.correlationId } : {}),
    ...(isGovernmentIdClass(value.selectedIdClass) ? { selectedIdClass: value.selectedIdClass } : {}),
    countryCode: value.countryCode,
    subject: { reference: value.subject.reference, type: value.subject.type as 'individual' | 'business' | 'transaction' },
    consent: {
      captured: true,
      capturedAt: value.consent.capturedAt,
      noticeVersion: value.consent.noticeVersion,
    },
    ...(identityProfile ? { identityProfile } : {}),
    evidence: evidence.map((item) => ({ type: item.type, mediaType: item.mediaType, data: item.data })),
    ...(transactionContext ? { transaction: transactionContext } : {}),
    ...(passportChip ? { passportChip } : {}),
  };
}
