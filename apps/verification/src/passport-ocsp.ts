import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { validateDefiniteDerFraming } from './der-framing.js';

const MAX_OCSP_RESPONSE_BYTES = 1024 * 1024;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_RESPONSE_AGE_MS = 24 * 60 * 60 * 1000;

export type PassportOcspAssessment =
  | { status: 'passed'; reasonCode: 'OCSP_STATUS_GOOD' }
  | { status: 'failed'; reasonCode: 'OCSP_CERTIFICATE_REVOKED' }
  | { status: 'unavailable'; reasonCode: 'OCSP_STATUS_UNAVAILABLE' };

/**
 * Verifies an OCSP Basic response and checks a single target certificate.
 * The issuer must already be authenticated by the separate CSCA path stage.
 * Only a fresh, authenticated "good" status passes.
 */
export async function assessPassportOcspResponse(input: {
  rawResponse: Uint8Array;
  certificate: pkijs.Certificate;
  issuerCertificate: pkijs.Certificate;
  validationTime: Date;
}): Promise<PassportOcspAssessment> {
  if (!(input.rawResponse instanceof Uint8Array) ||
      input.rawResponse.byteLength < 8 ||
      input.rawResponse.byteLength > MAX_OCSP_RESPONSE_BYTES ||
      !(input.certificate instanceof pkijs.Certificate) ||
      !(input.issuerCertificate instanceof pkijs.Certificate) ||
      !(input.validationTime instanceof Date) ||
      !Number.isFinite(input.validationTime.getTime())) {
    return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
  }

  let raw: Uint8Array | undefined;
  try {
    raw = Uint8Array.from(input.rawResponse);
    if (!validateDefiniteDerFraming(raw)) return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    const decoded = asn1js.fromBER(raw);
    if (decoded.offset < 0 || decoded.offset !== raw.byteLength) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }

    const response = new pkijs.OCSPResponse({ schema: decoded.result });
    if (response.responseStatus.valueBlock.valueDec !== 0 ||
        !response.responseBytes ||
        response.responseBytes.responseType !== pkijs.id_PKIX_OCSP_Basic) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }

    const basicBytes = response.responseBytes.response.valueBlock.valueHexView;
    if (!(basicBytes instanceof Uint8Array) ||
        basicBytes.byteLength < 8 ||
        basicBytes.byteLength > MAX_OCSP_RESPONSE_BYTES) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }
    if (!validateDefiniteDerFraming(basicBytes)) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }
    const basicDecoded = asn1js.fromBER(basicBytes);
    if (basicDecoded.offset < 0 || basicDecoded.offset !== basicBytes.byteLength) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }

    const basic = new pkijs.BasicOCSPResponse({ schema: basicDecoded.result });
    if ((basic.certs?.length ?? 0) > 16 ||
        basic.tbsResponseData.responses.length !== 1) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }

    const producedAt = basic.tbsResponseData.producedAt;
    const single = basic.tbsResponseData.responses[0];
    const thisUpdate = single?.thisUpdate;
    const nextUpdate = single?.nextUpdate;
    const at = input.validationTime.getTime();

    if (!(producedAt instanceof Date) || !Number.isFinite(producedAt.getTime()) ||
        !(thisUpdate instanceof Date) || !Number.isFinite(thisUpdate.getTime()) ||
        !(nextUpdate instanceof Date) || !Number.isFinite(nextUpdate.getTime()) ||
        producedAt.getTime() > at + MAX_CLOCK_SKEW_MS ||
        thisUpdate.getTime() > at + MAX_CLOCK_SKEW_MS ||
        nextUpdate.getTime() <= at ||
        nextUpdate.getTime() <= thisUpdate.getTime() ||
        at - thisUpdate.getTime() > MAX_RESPONSE_AGE_MS ||
        producedAt.getTime() < thisUpdate.getTime() - MAX_CLOCK_SKEW_MS) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }

    // Include the already-authenticated issuer as a responder candidate. It is
    // still required to match ResponderID and pass PKIjs signature/authorization
    // checks; trust is not inferred from arbitrary response-embedded certs.
    basic.certs = [...(basic.certs ?? []), input.issuerCertificate];
    const signatureAndResponderAuthorized = await basic.verify({
      trustedCerts: [input.issuerCertificate],
      issuerCerts: [input.issuerCertificate],
    });
    if (!signatureAndResponderAuthorized) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }

    const certificateStatus = await basic.getCertificateStatus(
      input.certificate,
      input.issuerCertificate,
    );
    if (!certificateStatus.isForCertificate) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }
    if (certificateStatus.status === 1) {
      return { status: 'failed', reasonCode: 'OCSP_CERTIFICATE_REVOKED' };
    }
    if (certificateStatus.status !== 0) {
      return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
    }

    return { status: 'passed', reasonCode: 'OCSP_STATUS_GOOD' };
  } catch {
    return { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' };
  } finally {
    raw?.fill(0);
  }
}
