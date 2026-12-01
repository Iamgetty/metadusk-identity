import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';

export type PassportDocumentSignerProfileAssessment =
  | { status: 'passed'; reasonCode: 'DOCUMENT_SIGNER_PROFILE_CORE_VALID' }
  | { status: 'failed'; reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID' }
  | { status: 'unavailable'; reasonCode: 'DOCUMENT_SIGNER_PROFILE_UNAVAILABLE' };

const KEY_USAGE_OID = '2.5.29.15';
const BASIC_CONSTRAINTS_OID = '2.5.29.19';
const EXTENDED_KEY_USAGE_OID = '2.5.29.37';
const COUNTRY_NAME_OID = '2.5.4.6';

function countryName(name: pkijs.RelativeDistinguishedNames): string | null {
  const values = name.typesAndValues
    .filter(attribute => attribute.type === COUNTRY_NAME_OID);
  if (values.length !== 1) return null;
  const raw = (values[0]?.value as unknown as {
    valueBlock?: { value?: unknown };
  } | undefined)?.valueBlock?.value;
  return typeof raw === 'string' && /^[A-Z]{2}$/.test(raw) ? raw : null;
}

/**
 * Checks a conservative core of the ICAO eMRTD Document Signer profile.
 * This is not a complete Doc 9303 profile or country policy implementation.
 */
export function assessPassportDocumentSignerProfile(
  certificate: pkijs.Certificate,
): PassportDocumentSignerProfileAssessment {
  if (!(certificate instanceof pkijs.Certificate) ||
      !Array.isArray(certificate.extensions)) {
    return { status: 'unavailable', reasonCode: 'DOCUMENT_SIGNER_PROFILE_UNAVAILABLE' };
  }

  const extensions = certificate.extensions;
  const extensionIds = extensions.map(extension => extension.extnID);
  if (new Set(extensionIds).size !== extensionIds.length) {
    return { status: 'unavailable', reasonCode: 'DOCUMENT_SIGNER_PROFILE_UNAVAILABLE' };
  }

  const keyUsageExtensions = extensions.filter(extension => extension.extnID === KEY_USAGE_OID);
  if (keyUsageExtensions.length !== 1) {
    return { status: 'failed', reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID' };
  }

  // ICAO eMRTD DSC profile: KeyUsage is critical and digitalSignature is set.
  // CA-signing and CRL-signing usages are not permitted for a document signer.
  const keyUsageExtension = keyUsageExtensions[0];
  const keyUsage = keyUsageExtension?.parsedValue;
  if (!keyUsageExtension?.critical || !(keyUsage instanceof asn1js.BitString)) {
    return { status: 'failed', reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID' };
  }

  const usageBytes = new Uint8Array(keyUsage.valueBlock.valueHex);
  if (usageBytes.length === 0) {
    return { status: 'failed', reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID' };
  }
  const digitalSignature = (usageBytes[0]! & 0x80) !== 0;
  const keyCertSign = (usageBytes[0]! & 0x04) !== 0;
  const crlSign = (usageBytes[0]! & 0x02) !== 0;
  if (!digitalSignature || keyCertSign || crlSign) {
    return { status: 'failed', reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID' };
  }

  // ICAO's eMRTD DSC profile is an end-entity certificate: these extensions
  // are not present for a Document Signer.
  if (extensionIds.includes(BASIC_CONSTRAINTS_OID) ||
      extensionIds.includes(EXTENDED_KEY_USAGE_OID)) {
    return { status: 'failed', reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID' };
  }

  const issuerCountry = countryName(certificate.issuer);
  const subjectCountry = countryName(certificate.subject);
  if (!issuerCountry || !subjectCountry) {
    return { status: 'unavailable', reasonCode: 'DOCUMENT_SIGNER_PROFILE_UNAVAILABLE' };
  }
  if (issuerCountry !== subjectCountry) {
    return { status: 'failed', reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID' };
  }

  return { status: 'passed', reasonCode: 'DOCUMENT_SIGNER_PROFILE_CORE_VALID' };
}
