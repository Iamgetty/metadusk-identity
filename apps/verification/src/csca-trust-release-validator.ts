import { createHash } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { verify as verifySignature } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { validateDefiniteDerFraming } from './der-framing.js';

const MAX_RELEASE_BYTES = 4 * 1024 * 1024;
const MAX_CERT_BYTES = 1024 * 1024;
const MAX_ANCHORS = 256;
const RELEASE_FORMAT = 'metadusk-csca-trust-release-v1';
const KEY_USAGE_OID = '2.5.29.15';
const BASIC_CONSTRAINTS_OID = '2.5.29.19';
const COUNTRY_NAME_OID = '2.5.4.6';

export interface CscaTrustAnchorRecord {
  countryCode: string;
  certificateBase64: string;
  sha256Fingerprint: string;
  sourceReference: string;
  acquiredAt: string;
  effectiveFrom: string;
  expiresAt: string;
}

export interface CscaValidatedTrustRelease {
  releaseId: string;
  sequence: number;
  effectiveFrom: Date;
  expiresAt: Date;
  issuer: string;
  anchors: Array<{ countryCode: string; certificateDer: Uint8Array; sha256Fingerprint: string }>;
}

export type CscaTrustReleaseValidation =
  | { status: 'passed'; reasonCode: 'TRUST_RELEASE_VALID'; release: CscaValidatedTrustRelease }
  | { status: 'unavailable'; reasonCode: 'TRUST_RELEASE_INVALID' };

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function strictBase64(value: unknown, maxBytes: number): Uint8Array | null {
  // Bound encoded input before regex scanning or Buffer allocation. Checking
  // decoded length only would allow an arbitrarily large attacker string to
  // trigger a correspondingly large temporary allocation.
  const maxEncodedLength = Math.ceil(maxBytes / 3) * 4;
  if (typeof value !== 'string' || value.length === 0 ||
      value.length > maxEncodedLength || value.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null;
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length > maxBytes || decoded.toString('base64') !== value) {
    decoded.fill(0); return null;
  }
  const result = new Uint8Array(decoded);
  decoded.fill(0);
  return result;
}

function validIso(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().replace(/\.000Z$/, 'Z') === value.replace(/\.\d+Z$/, 'Z');
}

function certificateFromDer(bytes: Uint8Array): pkijs.Certificate | null {
  if (!validateDefiniteDerFraming(bytes)) return null;
  const parsed = asn1js.fromBER(bytes);
  if (parsed.offset < 0 || parsed.offset !== bytes.length) return null;
  try { return new pkijs.Certificate({ schema: parsed.result }); } catch { return null; }
}

function exactKeys(obj: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
}

function isAcceptableCa(cert: pkijs.Certificate, at: Date, countryCode: string): boolean {
  if (!pkijs.checkCA(cert) || cert.notBefore.value.getTime() > at.getTime() || cert.notAfter.value.getTime() <= at.getTime()) return false;
  const countryAttributes = cert.subject.typesAndValues.filter(attribute => attribute.type === COUNTRY_NAME_OID);
  if (countryAttributes.length !== 1) return false;
  const subjectCountry = (countryAttributes[0]?.value as unknown as { valueBlock?: { value?: unknown } } | undefined)?.valueBlock?.value;
  if (subjectCountry !== countryCode) return false;
  // PKIjs exposes certificate extensions through a nested schema type in
  // some published declarations; normalize to the runtime Extension shape.
  const extensions = (cert.extensions ?? []) as unknown as Array<{
    extnID: string;
    critical: boolean;
    parsedValue?: unknown;
  }>;
  const basicConstraints = extensions.filter(ext => ext.extnID === BASIC_CONSTRAINTS_OID);
  const keyUsages = extensions.filter(ext => ext.extnID === KEY_USAGE_OID);
  if (basicConstraints.length !== 1 || !basicConstraints[0]?.critical ||
      keyUsages.length !== 1 || !keyUsages[0]?.critical ||
      !(keyUsages[0]?.parsedValue instanceof asn1js.BitString)) return false;
  const bytes = new Uint8Array((keyUsages[0].parsedValue as asn1js.BitString).valueBlock.valueHex);
  if (bytes.length === 0 || (bytes[0]! & 0x04) === 0) return false; // keyCertSign
  return true;
}

/**
 * Validates a signed trust release using externally configured Ed25519
 * verification material. Signature covers exact payload bytes. Payload JSON
 * must be compact and preserve this schema's field order, preventing duplicate
 * keys and ambiguous serialization. This does not persist anti-rollback state.
 */
export function validateCscaTrustRelease(input: {
  envelope: unknown;
  releaseSigningPublicKey: string | Buffer | KeyObject;
  highestAcceptedSequence: number;
  countryCode: string;
  validationTime: Date;
}): CscaTrustReleaseValidation {
  const unavailable = (): CscaTrustReleaseValidation => ({ status: 'unavailable', reasonCode: 'TRUST_RELEASE_INVALID' });
  if (!isRecord(input.envelope) ||
      !exactKeys(input.envelope, ['payloadBase64', 'signatureBase64']) ||
      !Number.isSafeInteger(input.highestAcceptedSequence) || input.highestAcceptedSequence < 0 ||
      !/^[A-Z]{2}$/.test(input.countryCode) ||
      !(input.validationTime instanceof Date) || !Number.isFinite(input.validationTime.getTime())) return unavailable();

  const payloadBytes = strictBase64(input.envelope.payloadBase64, MAX_RELEASE_BYTES);
  const signatureBytes = strictBase64(input.envelope.signatureBase64, 1024);
  if (!payloadBytes || !signatureBytes || signatureBytes.length !== 64) {
    payloadBytes?.fill(0); signatureBytes?.fill(0); return unavailable();
  }
  const allocatedAnchorBuffers: Uint8Array[] = [];
  let anchorsTransferredToCaller = false;
  try {
    if (!verifySignature(null, payloadBytes, input.releaseSigningPublicKey, signatureBytes)) return unavailable();
    const payloadText = new TextDecoder('utf-8', { fatal: true }).decode(payloadBytes);
    const payload = JSON.parse(payloadText) as unknown;
    if (!isRecord(payload) ||
        !exactKeys(payload, ['format', 'releaseId', 'sequence', 'createdAt', 'effectiveFrom', 'expiresAt', 'issuer', 'anchors']) ||
        JSON.stringify(payload) !== payloadText ||
        payload.format !== RELEASE_FORMAT ||
        typeof payload.releaseId !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(payload.releaseId) ||
        !Number.isSafeInteger(payload.sequence) || (payload.sequence as number) <= input.highestAcceptedSequence ||
        typeof payload.issuer !== 'string' || payload.issuer.length < 1 || payload.issuer.length > 100 ||
        !validIso(payload.createdAt) || !validIso(payload.effectiveFrom) || !validIso(payload.expiresAt) ||
        !Array.isArray(payload.anchors) || payload.anchors.length < 1 || payload.anchors.length > MAX_ANCHORS) return unavailable();

    const now = input.validationTime.getTime();
    const created = Date.parse(payload.createdAt);
    const effective = Date.parse(payload.effectiveFrom);
    const expiry = Date.parse(payload.expiresAt);
    if (created > now || effective > now || expiry <= now || expiry <= effective || created > expiry) return unavailable();

    const seen = new Set<string>();
    const anchors: CscaValidatedTrustRelease['anchors'] = [];
    const anchorKeys = ['countryCode', 'certificateBase64', 'sha256Fingerprint', 'sourceReference', 'acquiredAt', 'effectiveFrom', 'expiresAt'];
    for (const record of payload.anchors) {
      if (!isRecord(record) || !exactKeys(record, anchorKeys) ||
          typeof record.countryCode !== 'string' || !/^[A-Z]{2}$/.test(record.countryCode) ||
          typeof record.sha256Fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(record.sha256Fingerprint) ||
          typeof record.sourceReference !== 'string' || record.sourceReference.length < 1 || record.sourceReference.length > 500 ||
          !validIso(record.acquiredAt) || !validIso(record.effectiveFrom) || !validIso(record.expiresAt)) return unavailable();
      const der = strictBase64(record.certificateBase64, MAX_CERT_BYTES);
      if (!der) return unavailable();
      allocatedAnchorBuffers.push(der);
      const fingerprint = createHash('sha256').update(der).digest('hex');
      const uniqueKey = record.countryCode + ':' + fingerprint;
      if (seen.has(uniqueKey) || fingerprint !== record.sha256Fingerprint ||
          Date.parse(record.acquiredAt) > created || Date.parse(record.effectiveFrom) > now || Date.parse(record.expiresAt) <= now ||
          Date.parse(record.expiresAt) <= Date.parse(record.effectiveFrom) ||
          record.countryCode !== input.countryCode) { der.fill(0); return unavailable(); }
      const cert = certificateFromDer(der);
      if (!cert || !isAcceptableCa(cert, input.validationTime, record.countryCode)) { der.fill(0); return unavailable(); }
      seen.add(uniqueKey);
      anchors.push({ countryCode: record.countryCode, certificateDer: der, sha256Fingerprint: fingerprint });
    }
    anchorsTransferredToCaller = true;
    return { status: 'passed', reasonCode: 'TRUST_RELEASE_VALID', release: {
      releaseId: payload.releaseId, sequence: payload.sequence as number,
      effectiveFrom: new Date(effective), expiresAt: new Date(expiry), issuer: payload.issuer, anchors,
    }};
  } catch {
    return unavailable();
  } finally {
    payloadBytes.fill(0);
    signatureBytes.fill(0);
    if (!anchorsTransferredToCaller) {
      for (const anchorBuffer of allocatedAnchorBuffers) anchorBuffer.fill(0);
    }
  }
}

/**
 * Durable anti-rollback boundary for integrators. The backing store must
 * implement compare-and-set atomically (for example, a database transaction
 * with a row lock); a process-local counter is not sufficient across replicas.
 */
export interface CscaTrustSequenceStore {
  getHighestAcceptedSequence(countryCode: string): Promise<number>;
  compareAndSetHighestAcceptedSequence(
    countryCode: string,
    expectedSequence: number,
    nextSequence: number,
  ): Promise<boolean>;
}

/**
 * Validates and atomically advances the accepted sequence for one country.
 * A valid signature is not accepted until the durable high-water mark advances.
 */
export async function validateAndAdvanceCscaTrustRelease(input: {
  envelope: unknown;
  releaseSigningPublicKey: string | Buffer | KeyObject;
  countryCode: string;
  validationTime: Date;
  sequenceStore: CscaTrustSequenceStore;
}): Promise<CscaTrustReleaseValidation> {
  const unavailable = (): CscaTrustReleaseValidation => ({
    status: 'unavailable',
    reasonCode: 'TRUST_RELEASE_INVALID',
  });
  try {
    const highestAcceptedSequence = await input.sequenceStore.getHighestAcceptedSequence(input.countryCode);
    if (!Number.isSafeInteger(highestAcceptedSequence) || highestAcceptedSequence < 0) return unavailable();
    const result = validateCscaTrustRelease({
      envelope: input.envelope,
      releaseSigningPublicKey: input.releaseSigningPublicKey,
      highestAcceptedSequence,
      countryCode: input.countryCode,
      validationTime: input.validationTime,
    });
    if (result.status !== 'passed') return result;
    const advanced = await input.sequenceStore.compareAndSetHighestAcceptedSequence(
      input.countryCode,
      highestAcceptedSequence,
      result.release.sequence,
    );
    if (!advanced) {
      for (const anchor of result.release.anchors) anchor.certificateDer.fill(0);
      return unavailable();
    }
    return result;
  } catch {
    return unavailable();
  }
}
