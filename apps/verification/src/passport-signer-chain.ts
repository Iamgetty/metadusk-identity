import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';

const MAX_TRUST_ANCHORS = 256;
const MAX_CERTIFICATE_BYTES = 1024 * 1024;
const MAX_TOTAL_TRUST_BYTES = 8 * 1024 * 1024;
const MAX_INTERMEDIATES = 32;
const MAX_CRLS = 32;
const MAX_CRL_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_CRL_BYTES = 8 * 1024 * 1024;

export type PassportSignerChainAssessment =
  | {
      status: 'inconclusive';
      reasonCode: 'REVOCATION_NOT_ASSESSED';
      pathStatus: 'passed';
      revocationStatus: 'unavailable';
    }
  | {
      status: 'inconclusive';
      reasonCode: 'DOCUMENT_SIGNER_PROFILE_PENDING';
      pathStatus: 'passed';
      revocationStatus: 'passed';
    }
  | {
      status: 'failed';
      reasonCode: 'DOCUMENT_SIGNER_UNTRUSTED';
      pathStatus: 'failed';
      revocationStatus: 'unavailable';
    }
  | {
      status: 'unavailable';
      reasonCode: 'INSUFFICIENT_EVIDENCE';
      pathStatus: 'unavailable';
      revocationStatus: 'unavailable';
    };

function parseCertificate(der: Uint8Array): pkijs.Certificate | null {
  if (!(der instanceof Uint8Array) || der.byteLength < 8 || der.byteLength > MAX_CERTIFICATE_BYTES) {
    return null;
  }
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
  const parsed = asn1js.fromBER(Uint8Array.from(der));
  if (parsed.offset < 0 || parsed.offset !== der.byteLength) return null;
  try {
    return new pkijs.CertificateRevocationList({ schema: parsed.result });
  } catch {
    return null;
  }
}

/**
 * Validates a document-signer certification path only against caller-supplied,
 * independently provisioned CSCA anchors. It deliberately never returns a
 * fully trusted/pass result because revocation and the full DSC profile are
 * not assessed by this component.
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
        revocationStatus: 'unavailable',
      };
    }
    totalBytes += raw.byteLength;
    if (totalBytes > MAX_TOTAL_TRUST_BYTES) {
      return {
        status: 'unavailable',
        reasonCode: 'INSUFFICIENT_EVIDENCE',
        pathStatus: 'unavailable',
        revocationStatus: 'unavailable',
      };
    }
    const certificate = parseCertificate(raw);
    if (!certificate || !pkijs.checkCA(certificate)) {
      return {
        status: 'unavailable',
        reasonCode: 'INSUFFICIENT_EVIDENCE',
        pathStatus: 'unavailable',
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

    // The path result is deliberately separated from revocation. This option
    // lets PKIjs assess the path without missing revocation objects making the
    // path check fail; this function ALWAYS reports revocation as unavailable.
    const path = await engine.verify({ passedWhenNotRevValues: true });
    if (!path.result) {
      return {
        status: 'failed',
        reasonCode: 'DOCUMENT_SIGNER_UNTRUSTED',
        pathStatus: 'failed',
        revocationStatus: 'unavailable',
      };
    }

    const rawCrls = input.crls ?? [];
    if (!Array.isArray(rawCrls) || rawCrls.length === 0 || rawCrls.length > MAX_CRLS) {
      return {
        status: 'inconclusive',
        reasonCode: 'REVOCATION_NOT_ASSESSED',
        pathStatus: 'passed',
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
          revocationStatus: 'unavailable',
        };
      }
      totalCrlBytes += rawCrl.byteLength;
      if (totalCrlBytes > MAX_TOTAL_CRL_BYTES) {
        return {
          status: 'inconclusive',
          reasonCode: 'REVOCATION_NOT_ASSESSED',
          pathStatus: 'passed',
          revocationStatus: 'unavailable',
        };
      }
      const crl = parseCrl(rawCrl);
      if (!crl) {
        return {
          status: 'inconclusive',
          reasonCode: 'REVOCATION_NOT_ASSESSED',
          pathStatus: 'passed',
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
      return {
        status: 'inconclusive',
        reasonCode: 'REVOCATION_NOT_ASSESSED',
        pathStatus: 'passed',
        revocationStatus: 'unavailable',
      };
    }

    return {
      status: 'inconclusive',
      reasonCode: 'DOCUMENT_SIGNER_PROFILE_PENDING',
      pathStatus: 'passed',
      revocationStatus: 'passed',
    };
  } catch {
    return {
      status: 'unavailable',
      reasonCode: 'INSUFFICIENT_EVIDENCE',
      pathStatus: 'unavailable',
      revocationStatus: 'unavailable',
    };
  }
}
