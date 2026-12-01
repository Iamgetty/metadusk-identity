import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { validateDefiniteDerFraming } from './der-framing.js';

export const ICAO_LDS_SECURITY_OBJECT_OID = '2.23.136.1.1.1';

const MAX_SOD_BYTES = 2 * 1024 * 1024;
const MAX_DER_DEPTH = 32;
const MAX_DER_NODES = 20_000;

const DIGEST_OIDS = new Set([
  '2.16.840.1.101.3.4.2.1', // SHA-256
  '2.16.840.1.101.3.4.2.2', // SHA-384
  '2.16.840.1.101.3.4.2.3', // SHA-512
]);

const SIGNATURE_DIGEST_BY_OID = new Map<string, string>([
  ['1.2.840.113549.1.1.11', '2.16.840.1.101.3.4.2.1'], // sha256WithRSAEncryption
  ['1.2.840.113549.1.1.12', '2.16.840.1.101.3.4.2.2'], // sha384WithRSAEncryption
  ['1.2.840.113549.1.1.13', '2.16.840.1.101.3.4.2.3'], // sha512WithRSAEncryption
  ['1.2.840.10045.4.3.2', '2.16.840.1.101.3.4.2.1'], // ecdsa-with-SHA256
  ['1.2.840.10045.4.3.3', '2.16.840.1.101.3.4.2.2'], // ecdsa-with-SHA384
  ['1.2.840.10045.4.3.4', '2.16.840.1.101.3.4.2.3'], // ecdsa-with-SHA512
]);

export type PassportSodSignatureFailure =
  | 'INSUFFICIENT_EVIDENCE'
  | 'UNSUPPORTED_SOD_CONTENT'
  | 'UNSUPPORTED_SOD_ALGORITHM'
  | 'SOD_SIGNATURE_INVALID';

export type PassportSodSignatureResult =
  | {
      status: 'passed';
      reasonCode: 'SOD_SIGNATURE_VALID';
      /** Authenticated eContent bytes. Still requires a separate CSCA trust decision. */
      authenticatedLdsSecurityObject: Uint8Array;
      /** Embedded signer certificate; never trusted solely because it is embedded. */
      signerCertificate: pkijs.Certificate;
      /** Other embedded X.509 certificates are path-building candidates only. */
      embeddedCertificates: readonly pkijs.Certificate[];
    }
  | {
      status: 'failed' | 'unavailable';
      reasonCode: PassportSodSignatureFailure;
    };

function isNullOrAbsent(value: unknown): boolean {
  return value === undefined || value === null || value instanceof asn1js.Null;
}

/**
 * Verifies the CMS signature in an EF.SOD and extracts its authenticated LDS
 * Security Object content. This deliberately does NOT establish CSCA trust,
 * certificate profile compliance, revocation status, or passport authenticity.
 */
export async function verifyPassportSodSignature(
  rawSod: Uint8Array,
): Promise<PassportSodSignatureResult> {
  if (!(rawSod instanceof Uint8Array) || rawSod.byteLength < 8 || rawSod.byteLength > MAX_SOD_BYTES) {
    return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
  }

  const sodBytes = Uint8Array.from(rawSod);
  if (!validateDefiniteDerFraming(sodBytes)) {
    sodBytes.fill(0);
    return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
  }

  try {
    const decoded = asn1js.fromBER(sodBytes);
    if (decoded.offset !== sodBytes.byteLength || decoded.offset < 0) {
      return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
    }

    const contentInfo = new pkijs.ContentInfo({ schema: decoded.result });
    if (contentInfo.contentType !== pkijs.ContentInfo.SIGNED_DATA) {
      return { status: 'unavailable', reasonCode: 'UNSUPPORTED_SOD_CONTENT' };
    }

    const signedData = new pkijs.SignedData({ schema: contentInfo.content });
    if (signedData.signerInfos.length !== 1 ||
        (signedData.certificates?.length ?? 0) > 32 ||
        (signedData.crls?.length ?? 0) > 32 ||
        (signedData.ocsps?.length ?? 0) > 32) {
      return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
    }

    if (signedData.encapContentInfo.eContentType !== ICAO_LDS_SECURITY_OBJECT_OID ||
        !(signedData.encapContentInfo.eContent instanceof asn1js.OctetString)) {
      return { status: 'unavailable', reasonCode: 'UNSUPPORTED_SOD_CONTENT' };
    }

    const signerInfo = signedData.signerInfos[0];
    if (!signerInfo) return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };

    const digestOid = signerInfo.digestAlgorithm.algorithmId;
    const signatureOid = signerInfo.signatureAlgorithm.algorithmId;
    const expectedDigestOid = SIGNATURE_DIGEST_BY_OID.get(signatureOid);

    if (signedData.digestAlgorithms.length !== 1 ||
        signedData.digestAlgorithms[0]?.algorithmId !== digestOid ||
        !isNullOrAbsent(signedData.digestAlgorithms[0]?.algorithmParams) ||
        !DIGEST_OIDS.has(digestOid) || expectedDigestOid !== digestOid ||
        !isNullOrAbsent(signerInfo.digestAlgorithm.algorithmParams)) {
      return { status: 'unavailable', reasonCode: 'UNSUPPORTED_SOD_ALGORITHM' };
    }

    const isRsa = signatureOid.startsWith('1.2.840.113549.1.1.');
    if (isRsa && !(signerInfo.signatureAlgorithm.algorithmParams instanceof asn1js.Null)) {
      return { status: 'unavailable', reasonCode: 'UNSUPPORTED_SOD_ALGORITHM' };
    }
    if (!isRsa && !isNullOrAbsent(signerInfo.signatureAlgorithm.algorithmParams)) {
      return { status: 'unavailable', reasonCode: 'UNSUPPORTED_SOD_ALGORITHM' };
    }

    const verification = await signedData.verify({
      signer: 0,
      checkChain: false,
      extendedMode: true,
    });

    if (typeof verification === 'boolean' || verification.signatureVerified !== true) {
      return { status: 'failed', reasonCode: 'SOD_SIGNATURE_INVALID' };
    }
    if (!(verification.signerCertificate instanceof pkijs.Certificate)) {
      return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
    }

    const eContent = signedData.encapContentInfo.eContent;
    const authenticatedLdsSecurityObject = new Uint8Array(eContent.getValue());
    if (authenticatedLdsSecurityObject.byteLength === 0 ||
        authenticatedLdsSecurityObject.byteLength > MAX_SOD_BYTES) {
      authenticatedLdsSecurityObject.fill(0);
      return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
    }

    return {
      status: 'passed',
      reasonCode: 'SOD_SIGNATURE_VALID',
      authenticatedLdsSecurityObject,
      signerCertificate: verification.signerCertificate,
      embeddedCertificates: (signedData.certificates ?? []).filter(
        (certificate): certificate is pkijs.Certificate => certificate instanceof pkijs.Certificate,
      ),
    };
  } catch {
    return { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' };
  } finally {
    sodBytes.fill(0);
  }
}
