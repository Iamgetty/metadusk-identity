import { timingSafeEqual } from 'node:crypto';
import { parsePassportDg1 } from './passport-dg1.js';
import type { Td3PassportMrz } from './mrz-td3.js';

export type PassportDg1MrzConsistency =
  | { status: 'passed'; reasonCode: 'DG1_MRZ_MATCHES_DOCUMENT_MRZ' }
  | { status: 'failed'; reasonCode: 'DG1_MRZ_MISMATCH' | 'DG1_MRZ_INVALID' }
  | { status: 'unavailable'; reasonCode: 'INSUFFICIENT_EVIDENCE' };

function mrzFields(value: Td3PassportMrz): readonly string[] {
  return [
    value.documentCode,
    value.issuingState,
    value.surname,
    value.givenNames,
    value.documentNumber,
    value.nationality,
    value.birthDateYYMMDD,
    value.sex,
    value.expiryDateYYMMDD,
  ];
}

function hasConsistentMrzChecks(value: unknown): value is Td3PassportMrz {
  if (!value || typeof value !== 'object') return false;
  const mrz = value as Td3PassportMrz;
  const fields = mrzFields(mrz);
  return fields.every(field => typeof field === 'string') &&
    (mrz.sex === 'M' || mrz.sex === 'F' || mrz.sex === 'X' || mrz.sex === '<') &&
    Boolean(mrz.checks) &&
    mrz.checks.documentNumber === true &&
    mrz.checks.birthDate === true &&
    mrz.checks.expiryDate === true &&
    mrz.checks.composite === true &&
    mrz.birthDateCalendarValid === true &&
    mrz.expiryDateCalendarValid === true;
}

/**
 * Compares chip DG1 MRZ data with independently extracted document MRZ data.
 * It intentionally returns no MRZ fields and does not treat expiry as an
 * authenticity mismatch; expiry belongs to a separate document-validity policy.
 */
export function assessPassportDg1MrzConsistency(
  rawDg1: Uint8Array,
  independentlyExtractedMrz: Td3PassportMrz | null,
  referenceDate: Date = new Date(),
): PassportDg1MrzConsistency {
  if (!(rawDg1 instanceof Uint8Array) ||
      !independentlyExtractedMrz ||
      typeof independentlyExtractedMrz !== 'object' ||
      !(referenceDate instanceof Date) ||
      !Number.isFinite(referenceDate.getTime())) {
    return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
  }

  if (!hasConsistentMrzChecks(independentlyExtractedMrz)) {
    return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
  }

  const chipMrz = parsePassportDg1(rawDg1, referenceDate);
  if (!chipMrz || !hasConsistentMrzChecks(chipMrz)) {
    return { status: 'failed', reasonCode: 'DG1_MRZ_INVALID' };
  }

  let chipBytes: Buffer | undefined;
  let documentBytes: Buffer | undefined;
  let paddedChip: Buffer | undefined;
  let paddedDocument: Buffer | undefined;
  try {
    chipBytes = Buffer.from(JSON.stringify(mrzFields(chipMrz)), 'utf8');
    documentBytes = Buffer.from(JSON.stringify(mrzFields(independentlyExtractedMrz)), 'utf8');
    const length = Math.max(chipBytes.length, documentBytes.length);
    paddedChip = Buffer.alloc(length);
    paddedDocument = Buffer.alloc(length);
    chipBytes.copy(paddedChip);
    documentBytes.copy(paddedDocument);
    const matches = chipBytes.length === documentBytes.length &&
      timingSafeEqual(paddedChip, paddedDocument);
    return matches
      ? { status: 'passed', reasonCode: 'DG1_MRZ_MATCHES_DOCUMENT_MRZ' }
      : { status: 'failed', reasonCode: 'DG1_MRZ_MISMATCH' };
  } catch {
    return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
  } finally {
    chipBytes?.fill(0);
    documentBytes?.fill(0);
    paddedChip?.fill(0);
    paddedDocument?.fill(0);
  }
}
