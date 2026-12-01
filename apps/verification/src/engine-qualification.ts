import type { NativeVerificationStage, NativeVerificationStageKey } from './native-verification-pipeline.js';

export interface EngineQualificationRecord {
  stage: NativeVerificationStageKey;
  engineId: string;
  engineVersion: string;
  artifactSha256: string;
  decision: 'qualified';
  corpusClass: 'lawful_representative_independent';
  commercialUseApproved: true;
  licenseEvidenceRef: string;
  independentEvaluationRef: string;
  legalPrivacyApprovalRef: string;
  approvedOperatingPointRef: string;
  corpusProvenanceRef: string;
  countryCodes: readonly string[];
  evidenceTypes: readonly string[];
  productIds: readonly string[];
  evaluatedAt: string;
  expiresAt: string;
  sampleCounts: { positive: number; negative: number };
  metrics: Record<string, number>;
  /** Independently approved threshold per metric; higher is better for OCR accuracy, lower for error rates. */
  approvedMetricThresholds: Record<string, number>;
}

const REQUIRED_METRICS: Readonly<Record<NativeVerificationStageKey, readonly string[]>> = {
  document_detection: ['characterAccuracy', 'exactLineAccuracy', 'mrzChecksumSuccessRate'],
  document_authenticity: ['falseAcceptRate', 'falseAcceptUpper95', 'falseRejectRate', 'falseRejectUpper95'],
  face_match: ['falseMatchRate', 'falseMatchUpper95', 'falseNonMatchRate', 'falseNonMatchUpper95'],
  liveness: ['apcer', 'apcerUpper95', 'bpcer', 'bpcerUpper95'],
};
const ACCURACY_METRICS = new Set(['characterAccuracy', 'exactLineAccuracy', 'mrzChecksumSuccessRate']);
const REQUIRED_STAGES: readonly NativeVerificationStageKey[] = [
  'document_detection', 'document_authenticity', 'face_match', 'liveness',
];

function nonEmptyReference(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 512;
}
function validDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
function validScope(values: unknown, pattern: RegExp): values is readonly string[] {
  return Array.isArray(values) && values.length > 0 && values.length <= 256 &&
    values.every(value => typeof value === 'string' && pattern.test(value)) &&
    new Set(values).size === values.length;
}

/**
 * Production gate for real engine integrations. It validates provenance and
 * independent qualification evidence metadata; it does not independently verify
 * the referenced reports or decide acceptable biometric thresholds.
 */
export function assertProductionEngineQualifications(
  stages: readonly NativeVerificationStage[],
  records: readonly EngineQualificationRecord[],
  now: Date = new Date(),
): void {
  if (!Array.isArray(stages) || stages.length !== REQUIRED_STAGES.length ||
      new Set(stages.map(stage => stage.key)).size !== REQUIRED_STAGES.length ||
      REQUIRED_STAGES.some(key => !stages.some(stage => stage.key === key)) ||
      !Array.isArray(records) || records.length !== REQUIRED_STAGES.length ||
      new Set(records.map(record => record?.stage)).size !== REQUIRED_STAGES.length) {
    throw new Error('Production native engines require four distinct independently qualified stages.');
  }
  for (const key of REQUIRED_STAGES) {
    const stage = stages.find(item => item.key === key)!;
    const record = records.find(item => item?.stage === key);
    if (!record || record.decision !== 'qualified' || record.corpusClass !== 'lawful_representative_independent' ||
        record.commercialUseApproved !== true || !nonEmptyReference(record.engineId) ||
        !nonEmptyReference(record.engineVersion) || stage.engineId !== record.engineId ||
        stage.engineVersion !== record.engineVersion || stage.artifactSha256?.toLowerCase() !== record.artifactSha256?.toLowerCase() ||
        !/^[a-f0-9]{64}$/i.test(record.artifactSha256) ||
        !nonEmptyReference(record.licenseEvidenceRef) || !nonEmptyReference(record.independentEvaluationRef) ||
        !nonEmptyReference(record.legalPrivacyApprovalRef) || !nonEmptyReference(record.approvedOperatingPointRef) ||
        !nonEmptyReference(record.corpusProvenanceRef) ||
        !validScope(record.countryCodes, /^[A-Z]{2}$/) ||
        !validScope(record.evidenceTypes, /^[a-z][a-z0-9_-]{1,63}$/) ||
        !validScope(record.productIds, /^[a-z][a-z0-9-]{1,63}$/) ||
        !validDate(record.evaluatedAt) || !validDate(record.expiresAt) ||
        Date.parse(record.evaluatedAt) > now.getTime() || Date.parse(record.expiresAt) <= now.getTime() ||
        !record.sampleCounts || !Number.isSafeInteger(record.sampleCounts.positive) || record.sampleCounts.positive < 1 ||
        !Number.isSafeInteger(record.sampleCounts.negative) || record.sampleCounts.negative < 1 ||
        !record.metrics || typeof record.metrics !== 'object' ||
        !record.approvedMetricThresholds || typeof record.approvedMetricThresholds !== 'object' ||
        REQUIRED_METRICS[key].some(metric => {
          const observed = record.metrics[metric];
          const threshold = record.approvedMetricThresholds[metric];
          return !Number.isFinite(observed) || observed! < 0 || observed! > 1 ||
            !Number.isFinite(threshold) || threshold! < 0 || threshold! > 1 ||
            (ACCURACY_METRICS.has(metric) ? observed! < threshold! : observed! > threshold!);
        })) {
      throw new Error('A production native engine is missing current license, independent evaluation, scope or metric evidence.');
    }
  }
}

/** Enforce the qualified engine's declared jurisdiction, product and evidence scope per request. */
export function assertEngineQualificationScope(
  records: readonly EngineQualificationRecord[],
  countryCode: string,
  productId: string,
  evidenceTypes: readonly string[],
  now: Date = new Date(),
): void {
  if (!Array.isArray(records) || records.length !== REQUIRED_STAGES.length ||
      new Set(records.map(record => record?.stage)).size !== REQUIRED_STAGES.length ||
      REQUIRED_STAGES.some(key => !records.some(record => record?.stage === key)) ||
      !/^[A-Z]{2}$/.test(countryCode) || !/^[a-z][a-z0-9-]{1,63}$/.test(productId) ||
      !Array.isArray(evidenceTypes) || evidenceTypes.length === 0 ||
      evidenceTypes.some(type => typeof type !== 'string' || !/^[a-z][a-z0-9_-]{1,63}$/.test(type)) ||
      !Number.isFinite(now.getTime())) {
    throw new Error('Production engine qualification scope is unavailable.');
  }
  for (const key of REQUIRED_STAGES) {
    const record = records.find(item => item?.stage === key);
    if (!record || !validScope(record.countryCodes, /^[A-Z]{2}$/) ||
        !validScope(record.productIds, /^[a-z][a-z0-9-]{1,63}$/) ||
        !validScope(record.evidenceTypes, /^[a-z][a-z0-9_-]{1,63}$/) ||
        !validDate(record.evaluatedAt) || Date.parse(record.evaluatedAt) > now.getTime() ||
        !validDate(record.expiresAt) || Date.parse(record.expiresAt) <= now.getTime() ||
        !record.countryCodes.includes(countryCode) ||
        !record.productIds.includes(productId) ||
        evidenceTypes.some(type => !record.evidenceTypes.includes(type))) {
      throw new Error('The qualified engine is not approved for this country, product or evidence scope.');
    }
  }
}
