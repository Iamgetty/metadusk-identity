import * as pkijs from 'pkijs';
import type { CreateVerificationRequest } from './contracts.js';
import type {
  PassportAuthenticityAssessment,
  PassportAuthenticityVerifier,
} from './passport-authenticity-stage.js';
import { assessPassportDg1MrzConsistency } from './passport-dg1-consistency.js';
import type { Td3PassportMrz } from './mrz-td3.js';
import { verifyLdsSecurityObjectDataGroupHashes } from './passport-lds-security-object.js';
import { assessPassportSignerCertificationPath } from './passport-signer-chain.js';
import { verifyPassportSodSignature } from './passport-sod-cms.js';

const MAX_SOD_BYTES = 2 * 1024 * 1024;
const MAX_DATA_GROUP_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_CHIP_BYTES = 8 * 1024 * 1024;
const MAX_DATA_GROUPS = 16;

export interface PassportValidatedTrustMaterial {
  /** CA certificates from a separately authenticated, approved CSCA trust release. */
  trustedCscaCertificates: readonly Uint8Array[];
  /** Independently sourced CRLs for the signer path at validation time. */
  crls: readonly Uint8Array[];
}

export interface PassportTrustMaterialProvider {
  /**
   * Must return only material from a signature-validated, currently effective
   * trust-store release. It must not trust EF.SOD-embedded certificates or
   * fetch unvalidated anchors from the network.
   */
  getValidatedTrustMaterial(input: {
    countryCode: string;
    signerCertificate: pkijs.Certificate;
    validationTime: Date;
    signal?: AbortSignal;
  }): Promise<PassportValidatedTrustMaterial | null>;
}

export interface PassportIndependentMrzExtractor {
  /**
   * Extracts MRZ from the separately submitted document-image evidence.
   * It must never derive the comparison value from passportChip/DG1.
   */
  extract(input: {
    request: CreateVerificationRequest;
    signal?: AbortSignal;
  }): Promise<Td3PassportMrz | null>;
}

export interface FirstPartyPassportAuthenticityVerifierOptions {
  trustMaterialProvider: PassportTrustMaterialProvider;
  independentMrzExtractor: PassportIndependentMrzExtractor;
  now?: () => Date;
}

function decodeCanonicalBase64(value: unknown, maxBytes: number): Uint8Array | null {
  if (typeof value !== 'string' || value.length === 0 ||
      value.length > Math.ceil(maxBytes / 3) * 4 || value.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    return null;
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length > maxBytes || decoded.toString('base64') !== value) {
    decoded.fill(0);
    return null;
  }
  const result = new Uint8Array(decoded);
  decoded.fill(0);
  return result;
}

function assessment(
  check: PassportAuthenticityAssessment['check'],
  status: PassportAuthenticityAssessment['status'],
): PassportAuthenticityAssessment {
  return { check, status };
}

function unavailableAssessments(): PassportAuthenticityAssessment[] {
  return [
    assessment('sod_signature', 'unavailable'),
    assessment('document_signer_trust', 'unavailable'),
    assessment('data_group_hashes', 'unavailable'),
    assessment('mrz_data_group_consistency', 'unavailable'),
  ];
}

/**
 * Composes the first-party CMS, CSCA path/profile/CRL, LDS hash and DG1/MRZ
 * helpers. No default trust source or document OCR implementation is supplied:
 * both are mandatory, explicit dependencies. Evidence is decoded transiently
 * and owned byte buffers are cleared before returning.
 */
export function createFirstPartyPassportAuthenticityVerifier(
  options: FirstPartyPassportAuthenticityVerifierOptions,
): PassportAuthenticityVerifier {
  if (!options?.trustMaterialProvider ||
      typeof options.trustMaterialProvider.getValidatedTrustMaterial !== 'function' ||
      !options.independentMrzExtractor ||
      typeof options.independentMrzExtractor.extract !== 'function') {
    throw new TypeError('Validated CSCA trust material and independent document MRZ extraction are required.');
  }

  const now = options.now ?? (() => new Date());

  return {
    async verify(request, signal): Promise<readonly PassportAuthenticityAssessment[]> {
      if (signal?.aborted) throw new Error('Passport verification aborted.');
      const bundle = request?.passportChip;
      if (!bundle || !Array.isArray(bundle.dataGroups) ||
          bundle.dataGroups.length < 1 || bundle.dataGroups.length > MAX_DATA_GROUPS) {
        return unavailableAssessments();
      }

      const rawSod = decodeCanonicalBase64(bundle.sodBase64, MAX_SOD_BYTES);
      const seenGroups = new Set<number>();
      const groups: Array<{ number: number; data: Uint8Array | null }> = [];
      let totalChipBytes = rawSod?.byteLength ?? 0;
      for (const group of bundle.dataGroups) {
        if (!group || !Number.isInteger(group.number) || group.number < 1 || group.number > 16 ||
            seenGroups.has(group.number)) {
          rawSod?.fill(0);
          for (const item of groups) item.data?.fill(0);
          return unavailableAssessments();
        }
        seenGroups.add(group.number);
        const data = decodeCanonicalBase64(group.dataBase64, MAX_DATA_GROUP_BYTES);
        totalChipBytes += data?.byteLength ?? MAX_DATA_GROUP_BYTES + 1;
        groups.push({ number: group.number, data });
      }
      if (!rawSod || !seenGroups.has(1) || totalChipBytes > MAX_TOTAL_CHIP_BYTES ||
          groups.some(group => !group.data)) {
        rawSod?.fill(0);
        for (const group of groups) group.data?.fill(0);
        return unavailableAssessments();
      }

      let authenticatedLdsSecurityObject: Uint8Array | undefined;
      let signerTrustStatus: PassportAuthenticityAssessment['status'] = 'unavailable';
      let dataGroupHashStatus: PassportAuthenticityAssessment['status'] = 'unavailable';
      let documentMrzStatus: PassportAuthenticityAssessment['status'] = 'unavailable';
      try {
        const sod = await verifyPassportSodSignature(rawSod);
        if (sod.status !== 'passed') {
          return [
            assessment('sod_signature', sod.status),
            assessment('document_signer_trust', 'unavailable'),
            assessment('data_group_hashes', 'unavailable'),
            assessment('mrz_data_group_consistency', 'unavailable'),
          ];
        }
        authenticatedLdsSecurityObject = sod.authenticatedLdsSecurityObject;
        if (signal?.aborted) throw new Error('Passport verification aborted.');

        const validationTime = now();
        if (!(validationTime instanceof Date) || !Number.isFinite(validationTime.getTime())) {
          return unavailableAssessments();
        }

        try {
          const trustMaterial = await options.trustMaterialProvider.getValidatedTrustMaterial({
            countryCode: request.countryCode,
            signerCertificate: sod.signerCertificate,
            validationTime,
            ...(signal ? { signal } : {}),
          });
          if (signal?.aborted) throw new Error('Passport verification aborted.');
          if (trustMaterial &&
              Array.isArray(trustMaterial.trustedCscaCertificates) &&
              Array.isArray(trustMaterial.crls)) {
            const chain = await assessPassportSignerCertificationPath({
              signerCertificate: sod.signerCertificate,
              embeddedCertificates: sod.embeddedCertificates,
              trustedCscaCertificates: trustMaterial.trustedCscaCertificates,
              crls: trustMaterial.crls,
              validationTime,
            });
            signerTrustStatus = chain.status === 'passed' ? 'passed'
              : chain.status === 'failed' ? 'failed' : 'unavailable';
          }
        } catch (error) {
          if (signal?.aborted) throw error;
          signerTrustStatus = 'unavailable';
        }

        const hashAssessment = verifyLdsSecurityObjectDataGroupHashes(
          authenticatedLdsSecurityObject,
          groups.map(group => ({ number: group.number, data: group.data! })),
        );
        dataGroupHashStatus = hashAssessment.status;

        const dg1 = groups.find(group => group.number === 1)?.data;
        if (dg1) {
          try {
            const independentMrz = await options.independentMrzExtractor.extract({
              request,
              ...(signal ? { signal } : {}),
            });
            if (signal?.aborted) throw new Error('Passport verification aborted.');
            const consistency = assessPassportDg1MrzConsistency(dg1, independentMrz, validationTime);
            documentMrzStatus = consistency.status;
          } catch (error) {
            if (signal?.aborted) throw error;
            documentMrzStatus = 'unavailable';
          }
        }

        return [
          assessment('sod_signature', 'passed'),
          assessment('document_signer_trust', signerTrustStatus),
          assessment('data_group_hashes', dataGroupHashStatus),
          assessment('mrz_data_group_consistency', documentMrzStatus),
        ];
      } catch {
        return [
          assessment('sod_signature', 'unavailable'),
          assessment('document_signer_trust', 'unavailable'),
          assessment('data_group_hashes', 'unavailable'),
          assessment('mrz_data_group_consistency', 'unavailable'),
        ];
      } finally {
        rawSod.fill(0);
        for (const group of groups) group.data?.fill(0);
        authenticatedLdsSecurityObject?.fill(0);
      }
    },
  };
}
