import { createHash, timingSafeEqual } from 'node:crypto';

export type LdsHashAssessmentStatus = 'passed' | 'failed' | 'unavailable';

export interface LdsHashAssessment {
  status: LdsHashAssessmentStatus;
  reasonCode: 'DATA_GROUP_HASHES_MATCH' | 'DATA_GROUP_HASH_MISMATCH' | 'INSUFFICIENT_EVIDENCE';
}

export interface RawPassportDataGroup {
  number: number;
  data: Uint8Array;
}

interface Tlv {
  tag: number;
  contentStart: number;
  end: number;
}

interface ParsedDataGroupHash {
  number: number;
  digest: Uint8Array;
}

const MAX_LDS_OBJECT_BYTES = 64 * 1024;
const MAX_DATA_GROUPS = 16;
const MAX_DATA_GROUP_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_DATA_GROUP_BYTES = 8 * 1024 * 1024;

// SHA-1 is deliberately not enabled by this initial policy. Older passports
// using SHA-1 remain inconclusive until a separately reviewed legacy policy exists.
const DIGESTS = new Map<string, { name: 'sha256' | 'sha384' | 'sha512'; bytes: number }>([
  ['2.16.840.1.101.3.4.2.1', { name: 'sha256', bytes: 32 }],
  ['2.16.840.1.101.3.4.2.2', { name: 'sha384', bytes: 48 }],
  ['2.16.840.1.101.3.4.2.3', { name: 'sha512', bytes: 64 }],
]);

function readTlv(bytes: Uint8Array, offset: number, limit: number): Tlv | null {
  if (!Number.isInteger(offset) || offset < 0 || offset + 2 > limit || limit > bytes.length) return null;
  const tag = bytes[offset]!;
  // The LDS Security Object schema uses only single-octet, low-tag-number DER tags.
  if ((tag & 0x1f) === 0x1f) return null;
  const firstLength = bytes[offset + 1]!;
  let length = 0;
  let contentStart = offset + 2;
  if (firstLength < 0x80) {
    length = firstLength;
  } else {
    const count = firstLength & 0x7f;
    if (count < 1 || count > 4 || contentStart + count > limit || bytes[contentStart] === 0) return null;
    if (count === 1 && bytes[contentStart]! < 0x80) return null;
    for (let index = 0; index < count; index += 1) {
      length = length * 256 + bytes[contentStart + index]!;
    }
    if (length < 0x80 || (count > 1 && length < 256 ** (count - 1))) return null;
    contentStart += count;
  }
  if (!Number.isSafeInteger(length) || contentStart + length > limit) return null;
  return { tag, contentStart, end: contentStart + length };
}

function readPositiveInteger(bytes: Uint8Array, tlv: Tlv): number | null {
  const length = tlv.end - tlv.contentStart;
  if (tlv.tag !== 0x02 || length < 1 || length > 4) return null;
  const first = bytes[tlv.contentStart]!;
  if ((first & 0x80) !== 0) return null;
  if (length > 1 && first === 0 && (bytes[tlv.contentStart + 1]! & 0x80) === 0) return null;
  let value = 0;
  for (let index = tlv.contentStart; index < tlv.end; index += 1) {
    value = value * 256 + bytes[index]!;
  }
  return value;
}

function decodeOid(bytes: Uint8Array, tlv: Tlv): string | null {
  if (tlv.tag !== 0x06 || tlv.contentStart === tlv.end) return null;
  const values: bigint[] = [];
  let value = 0n;
  let inValue = false;
  for (let index = tlv.contentStart; index < tlv.end; index += 1) {
    const byte = bytes[index]!;
    if (!inValue && byte === 0x80) return null;
    value = (value << 7n) | BigInt(byte & 0x7f);
    inValue = true;
    if ((byte & 0x80) === 0) {
      values.push(value);
      value = 0n;
      inValue = false;
    }
  }
  if (inValue || values.length === 0) return null;
  const firstCombined = values.shift()!;
  const firstArc = firstCombined < 40n ? 0n : firstCombined < 80n ? 1n : 2n;
  const secondArc = firstCombined - firstArc * 40n;
  return [firstArc, secondArc, ...values].map(String).join('.');
}

function parseAlgorithm(bytes: Uint8Array, tlv: Tlv): string | null {
  if (tlv.tag !== 0x30) return null;
  const oid = readTlv(bytes, tlv.contentStart, tlv.end);
  if (!oid) return null;
  const identifier = decodeOid(bytes, oid);
  if (!identifier) return null;
  let cursor = oid.end;
  if (cursor < tlv.end) {
    const parameters = readTlv(bytes, cursor, tlv.end);
    if (!parameters || parameters.tag !== 0x05 || parameters.contentStart !== parameters.end) return null;
    cursor = parameters.end;
  }
  return cursor === tlv.end ? identifier : null;
}

function parseDataGroupHashes(bytes: Uint8Array): { algorithm: string; hashes: ParsedDataGroupHash[] } | null {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 8 || bytes.byteLength > MAX_LDS_OBJECT_BYTES) return null;
  const root = readTlv(bytes, 0, bytes.length);
  if (!root || root.tag !== 0x30 || root.end !== bytes.length) return null;

  let cursor = root.contentStart;
  const versionTlv = readTlv(bytes, cursor, root.end);
  if (!versionTlv) return null;
  const version = readPositiveInteger(bytes, versionTlv);
  if (version !== 0 && version !== 1) return null;
  cursor = versionTlv.end;

  const algorithmTlv = readTlv(bytes, cursor, root.end);
  if (!algorithmTlv) return null;
  const algorithm = parseAlgorithm(bytes, algorithmTlv);
  if (!algorithm) return null;
  cursor = algorithmTlv.end;

  const hashesSequence = readTlv(bytes, cursor, root.end);
  if (!hashesSequence || hashesSequence.tag !== 0x30) return null;
  cursor = hashesSequence.end;

  const hashes: ParsedDataGroupHash[] = [];
  const seen = new Set<number>();
  let hashCursor = hashesSequence.contentStart;
  while (hashCursor < hashesSequence.end) {
    if (hashes.length >= MAX_DATA_GROUPS) return null;
    const entry = readTlv(bytes, hashCursor, hashesSequence.end);
    if (!entry || entry.tag !== 0x30) return null;
    const numberTlv = readTlv(bytes, entry.contentStart, entry.end);
    if (!numberTlv) return null;
    const number = readPositiveInteger(bytes, numberTlv);
    if (number === null || number < 1 || number > 16 || seen.has(number)) return null;
    const digestTlv = readTlv(bytes, numberTlv.end, entry.end);
    if (!digestTlv || digestTlv.tag !== 0x04 || digestTlv.end !== entry.end) return null;
    hashes.push({
      number,
      digest: bytes.slice(digestTlv.contentStart, digestTlv.end),
    });
    seen.add(number);
    hashCursor = entry.end;
  }
  if (hashes.length === 0) return null;

  // LDSVersionInfo is optional. If present, validate its exact two-string shape.
  if (cursor < root.end) {
    const versionInfo = readTlv(bytes, cursor, root.end);
    if (!versionInfo || versionInfo.tag !== 0x30) return null;
    let infoCursor = versionInfo.contentStart;
    for (let index = 0; index < 2; index += 1) {
      const text = readTlv(bytes, infoCursor, versionInfo.end);
      if (!text || text.tag !== 0x13 || text.contentStart === text.end ||
          text.end - text.contentStart > 32) return null;
      for (let i = text.contentStart; i < text.end; i += 1) {
        const char = bytes[i]!;
        if (!(char >= 0x20 && char <= 0x7e)) return null;
      }
      infoCursor = text.end;
    }
    if (infoCursor !== versionInfo.end) return null;
    cursor = versionInfo.end;
  }
  if (cursor !== root.end) return null;
  return { algorithm, hashes };
}

/**
 * Verify raw EF.DG bytes against an already-authenticated ICAO LDS Security
 * Object. This function does NOT parse EF.SOD/CMS or authenticate its signature.
 * Callers must only supply LDS Security Object content after successful CMS
 * signature verification and document-signer trust validation.
 *
 * SHA-256/384/512 are enabled. SHA-1 and unknown algorithms fail closed as
 * unavailable pending a separately approved legacy/algorithm policy.
 */
export function verifyLdsSecurityObjectDataGroupHashes(
  authenticatedLdsSecurityObject: Uint8Array,
  dataGroups: readonly RawPassportDataGroup[],
): LdsHashAssessment {
  if (!Array.isArray(dataGroups) || dataGroups.length < 1 || dataGroups.length > MAX_DATA_GROUPS) {
    return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
  }
  const parsed = parseDataGroupHashes(authenticatedLdsSecurityObject);
  if (!parsed) return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
  const digest = DIGESTS.get(parsed.algorithm);
  if (!digest) return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };

  const supplied = new Map<number, Uint8Array>();
  let totalBytes = 0;
  for (const group of dataGroups) {
    if (!group || !Number.isInteger(group.number) || group.number < 1 || group.number > 16 ||
        !(group.data instanceof Uint8Array) || group.data.byteLength < 1 ||
        group.data.byteLength > MAX_DATA_GROUP_BYTES || supplied.has(group.number)) {
      return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
    }
    totalBytes += group.data.byteLength;
    if (totalBytes > MAX_TOTAL_DATA_GROUP_BYTES) {
      return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
    }
    supplied.set(group.number, group.data);
  }

  const expectedNumbers = new Set(parsed.hashes.map(item => item.number));
  if ([...supplied.keys()].some(number => !expectedNumbers.has(number))) {
    return { status: 'failed', reasonCode: 'DATA_GROUP_HASH_MISMATCH' };
  }
  if (supplied.size !== expectedNumbers.size) {
    return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
  }

  for (const item of parsed.hashes) {
    if (item.digest.byteLength !== digest.bytes) {
      return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
    }
    const raw = supplied.get(item.number);
    if (!raw) return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
    const actual = createHash(digest.name).update(raw).digest();
    const matches = timingSafeEqual(actual, item.digest);
    actual.fill(0);
    if (!matches) return { status: 'failed', reasonCode: 'DATA_GROUP_HASH_MISMATCH' };
  }

  return { status: 'passed', reasonCode: 'DATA_GROUP_HASHES_MATCH' };
}
