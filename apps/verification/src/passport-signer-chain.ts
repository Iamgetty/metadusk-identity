import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { assessPassportDocumentSignerProfile } from './passport-document-signer-profile.js';
import { validateDefiniteDerFraming } from './der-framing.js';

const MAX_TRUST_ANCHORS = 256;
const MAX_CERTIFICATE_BYTES = 1024 * 1024;
const MAX_TOTAL_TRUST_BYTES = 8 * 1024 * 1024;
const MAX_INTERMEDIATES = 32;
const MAX_CRLS = 32;
const MAX_CRL_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_CRL_BYTES = 8 * 1024 * 1024;

export type PassportSignerChainAssessment =
  | { status: 'passed'; reasonCode: 'SIGNER_PATH_PROFILE_AND_CRL_VALID'; pathStatus: 'passed'; profileStatus: 'passed'; revocationStatus: 'passed' }
  | { status: 'inconclusive'; reasonCode: 'REVOCATION_NOT_ASSESSED' | 'DOCUMENT_SIGNER_PROFILE_UNAVAILABLE'; pathStatus: 'passed'; profileStatus: 'passed' | 'unavailable'; revocationStatus: 'unavailable' }
  | { status: 'failed'; reasonCode: 'DOCUMENT_SIGNER_UNTRUSTED' | 'DOCUMENT_SIGNER_REVOKED' | 'DOCUMENT_SIGNER_PROFILE_INVALID'; pathStatus: 'failed' | 'passed'; profileStatus: 'failed' | 'passed' | 'unavailable'; revocationStatus: 'failed' | 'unavailable' | 'passed' }
  | { status: 'unavailable'; reasonCode: 'INSUFFICIENT_EVIDENCE'; pathStatus: 'unavailable'; profileStatus: 'unavailable'; revocationStatus: 'unavailable' };

function parseCertificate(der: Uint8Array): pkijs.Certificate | null {
  if (!(der instanceof Uint8Array) || der.byteLength < 8 || der.byteLength > MAX_CERTIFICATE_BYTES) {
    return null;
  }
  if (!validateDefiniteDerFraming(der)) return null;
  const parsed = asn1js.fromBER(Uint8Array.from(der));
  if (parsed.offset < 0 || parsed.offset !== der.byteLength) return null;
  try {
    return new pkijs.Certificate({ schema: parsed.result });
  } catch {
    return null;
  }
}

function parseCrl(der: Uint8Array): pkijs.CertificateRevocationList | null {
  if (!(der instanceof Uint8Array) || der.byteLength < 8 || der.byteLength > MAX_CRL_BYTES) {
    return null;
  }
  if (!validateDefiniteDerFraming(der)) return null;
  const parsed = asn1js.fromBER(Uint8Array.from(der));
  if (parsed.offset < 0 || parsed.offset !== der.byteLength) return null;
  try {
    return new pkijs.CertificateRevocationList({ schema: parsed.result });
  } catch {
    return null;
  }
}

/**
 * Validates the signer path against explicit CSCA anchors, applies the
 * conservative core DSC profile, and requires CRL coverage for the path.
 * A pass is limited to these checks; it is not a complete country-policy or
 * trust-store governance decision.
 */
export async function assessPassportSignerCertificationPath(input: {
  signerCertificate: pkijs.Certificate;
  embeddedCertificates?: readonly pkijs.Certificate[];
  trustedCscaCertificates: readonly Uint8Array[];
  /** Independently obtained, issuer-signed CRLs. Empty/missing means revocation is unknown. */
  crls?: readonly Uint8Array[];
  validationTime: Date;
}): Promise<PassportSignerChainAssessment> {
  if (!(input.signerCertificate instanceof pkijs.Certificate) ||
      !Array.isArray(input.trustedCscaCertificates) ||
      input.trustedCscaCertificates.length === 0 ||
      input.trustedCscaCertificates.length > MAX_TRUST_ANCHORS ||
      !(input.validationTime instanceof Date) ||
      !Number.isFinite(input.validationTime.getTime())) {
    return {
      status: 'unavailable',
      reasonCode: 'INSUFFICIENT_EVIDENCE',
      pathStatus: 'unavailable',
      profileStatus: 'unavailable',
      revocationStatus: 'unavailable',
    };
  }

  const embedded = input.embeddedCertificates ?? [];
  if (!Array.isArray(embedded) || embedded.length > MAX_INTERMEDIATES ||
      embedded.some(certificate => !(certificate instanceof pkijs.Certificate))) {
    return {
      status: 'unavailable',
      reasonCode: 'INSUFFICIENT_EVIDENCE',
      pathStatus: 'unavailable',
      profileStatus: 'unavailable',
      revocationStatus: 'unavailable',
    };
  }

  let totalBytes = 0;
  const trustedAnchors: pkijs.Certificate[] = [];
  for (const raw of input.trustedCscaCertificates) {
    if (!(raw instanceof Uint8Array) || raw.byteLength < 8 || raw.byteLength > MAX_CERTIFICATE_BYTES) {
      return {
        status: 'unavailable',
        reasonCode: 'INSUFFICIENT_EVIDENCE',
        pathStatus: 'unavailable',
        profileStatus: 'unavailable',
        revocationStatus: 'unavailable',
      };
    }
    totalBytes += raw.byteLength;
    if (totalBytes > MAX_TOTAL_TRUST_BYTES) {
      return {
        status: 'unavailable',
        reasonCode: 'INSUFFICIENT_EVIDENCE',
        pathStatus: 'unavailable',
        profileStatus: 'unavailable',
        revocationStatus: 'unavailable',
      };
    }
    const certificate = parseCertificate(raw);
    if (!certificate || !pkijs.checkCA(certificate)) {
      return {
        status: 'unavailable',
        reasonCode: 'INSUFFICIENT_EVIDENCE',
        pathStatus: 'unavailable',
        profileStatus: 'unavailable',
        revocationStatus: 'unavailable',
      };
    }
    trustedAnchors.push(certificate);
  }

  try {
    const candidates = [
      input.signerCertificate,
      ...embedded.filter(certificate => certificate !== input.signerCertificate),
    ];
    const engine = new pkijs.CertificateChainValidationEngine({
      certs: candidates,
      trustedCerts: trustedAnchors,
      checkDate: new Date(input.validationTime.getTime()),
    });

    // First validate path construction and certificate validity independently
    // of revocation. A separate pass below requires CRL coverage.
    const path = await engine.verify({ passedWhenNotRevValues: true });
    if (!path.result) {
      return {
        status: 'failed',
        reasonCode: 'DOCUMENT_SIGNER_UNTRUSTED',
        pathStatus: 'failed',
        profileStatus: 'unavailable',
        revocationStatus: 'unavailable',
      };
    }

    const profile = assessPassportDocumentSignerProfile(input.signerCertificate);
    if (profile.status === 'failed') {
      return { status: 'failed', reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID', pathStatus: 'passed', profileStatus: 'failed', revocationStatus: 'unavailable' };
    }
    if (profile.status !== 'passed') {
      return { status: 'inconclusive', reasonCode: 'DOCUMENT_SIGNER_PROFILE_UNAVAILABLE', pathStatus: 'passed', profileStatus: 'unavailable', revocationStatus: 'unavailable' };
    }

    const rawCrls = input.crls ?? [];
    if (!Array.isArray(rawCrls) || rawCrls.length === 0 || rawCrls.length > MAX_CRLS) {
      return {
        status: 'inconclusive',
        reasonCode: 'REVOCATION_NOT_ASSESSED',
        pathStatus: 'passed',
        profileStatus: 'passed',
        revocationStatus: 'unavailable',
      };
    }

    let totalCrlBytes = 0;
    const crls: pkijs.CertificateRevocationList[] = [];
    for (const rawCrl of rawCrls) {
      if (!(rawCrl instanceof Uint8Array) || rawCrl.byteLength < 8 || rawCrl.byteLength > MAX_CRL_BYTES) {
        return {
          status: 'inconclusive',
          reasonCode: 'REVOCATION_NOT_ASSESSED',
          pathStatus: 'passed',
          profileStatus: 'passed',
          revocationStatus: 'unavailable',
        };
      }
      totalCrlBytes += rawCrl.byteLength;
      if (totalCrlBytes > MAX_TOTAL_CRL_BYTES) {
        return {
          status: 'inconclusive',
          reasonCode: 'REVOCATION_NOT_ASSESSED',
          pathStatus: 'passed',
          profileStatus: 'passed',
          revocationStatus: 'unavailable',
        };
      }
      const crl = parseCrl(rawCrl);
      if (!crl) {
        return {
          status: 'inconclusive',
          reasonCode: 'REVOCATION_NOT_ASSESSED',
          pathStatus: 'passed',
          profileStatus: 'passed',
          revocationStatus: 'unavailable',
        };
      }
      crls.push(crl);
    }

    const revocationEngine = new pkijs.CertificateChainValidationEngine({
      certs: candidates,
      trustedCerts: trustedAnchors,
      crls,
      checkDate: new Date(input.validationTime.getTime()),
    });
    const revocation = await revocationEngine.verify({ passedWhenNotRevValues: false });
    if (!revocation.result) {
      if (revocation.resultCode === 12) {
        return { status: 'failed', reasonCode: 'DOCUMENT_SIGNER_REVOKED', pathStatus: 'passed', profileStatus: 'passed', revocationStatus: 'failed' };
      }
      return { status: 'inconclusive', reasonCode: 'REVOCATION_NOT_ASSESSED', pathStatus: 'passed', profileStatus: 'passed', revocationStatus: 'unavailable' };
    }

    return { status: 'passed', reasonCode: 'SIGNER_PATH_PROFILE_AND_CRL_VALID', pathStatus: 'passed', profileStatus: 'passed', revocationStatus: 'passed' };
  } catch {
    return {
      status: 'unavailable',
      reasonCode: 'INSUFFICIENT_EVIDENCE',
      pathStatus: 'unavailable',
      profileStatus: 'unavailable',
      revocationStatus: 'unavailable',
    };
  }
}
