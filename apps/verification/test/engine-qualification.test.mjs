import test from 'node:test';
import assert from 'node:assert/strict';
import { assertEngineQualificationScope, assertProductionEngineQualifications } from '../dist/engine-qualification.js';

const keys = ['document_detection', 'document_authenticity', 'face_match', 'liveness'];
const metricSets = {
  document_detection: { characterAccuracy: 0.99, exactLineAccuracy: 0.98, mrzChecksumSuccessRate: 0.99 },
  document_authenticity: { falseAcceptRate: 0.001, falseAcceptUpper95: 0.002, falseRejectRate: 0.02, falseRejectUpper95: 0.03 },
  face_match: { falseMatchRate: 0.001, falseMatchUpper95: 0.002, falseNonMatchRate: 0.02, falseNonMatchUpper95: 0.03 },
  liveness: { apcer: 0.01, apcerUpper95: 0.02, bpcer: 0.02, bpcerUpper95: 0.03 },
};
const makeStages = () => keys.map(key => ({ key, engineId: key + '-engine', engineVersion: '1.2.3', artifactSha256: 'a'.repeat(64), run: async () => ({ outcome: 'inconclusive', reasonCodes: ['SOURCE_UNAVAILABLE'] }) }));
const makeRecords = () => keys.map(stage => ({
  stage, engineId: stage + '-engine', engineVersion: '1.2.3', artifactSha256: 'a'.repeat(64),
  decision: 'qualified', corpusClass: 'lawful_representative_independent', commercialUseApproved: true,
  licenseEvidenceRef: 'license-review-1', independentEvaluationRef: 'independent-report-1',
  legalPrivacyApprovalRef: 'privacy-approval-1', approvedOperatingPointRef: 'threshold-approval-1',
  corpusProvenanceRef: 'corpus-provenance-1', countryCodes: ['NG'], evidenceTypes: ['government_id_front', 'selfie'],
  productIds: ['kyc'], evaluatedAt: '2026-01-01T00:00:00.000Z', expiresAt: '2027-01-01T00:00:00.000Z',
  sampleCounts: { positive: 1000, negative: 1000 }, metrics: { ...metricSets[stage] },
  approvedMetricThresholds: stage === 'document_detection'
    ? { characterAccuracy: 0.95, exactLineAccuracy: 0.95, mrzChecksumSuccessRate: 0.95 }
    : Object.fromEntries(Object.keys(metricSets[stage]).map(key => [key, 0.1])),
}));

test('production qualification gate accepts only four matching, current, evidence-backed stage records', () => {
  assert.doesNotThrow(() => assertProductionEngineQualifications(makeStages(), makeRecords(), new Date('2026-11-30T00:00:00.000Z')));
});

test('rejects missing stage, license, independent report, legal approval, scope, expired record and artifact mismatch', () => {
  const cases = [
    records => records.pop(),
    records => { records[0].licenseEvidenceRef = ''; },
    records => { records[1].independentEvaluationRef = ''; },
    records => { records[2].legalPrivacyApprovalRef = ''; },
    records => { records[3].countryCodes = []; },
    records => { records[0].expiresAt = '2026-01-01T00:00:00.000Z'; },
    records => { records[1].metrics.falseAcceptUpper95 = 2; },
  ];
  for (const mutate of cases) {
    const records = makeRecords();
    mutate(records);
    assert.throws(() => assertProductionEngineQualifications(makeStages(), records, new Date('2026-11-30T00:00:00.000Z')));
  }
  const stages = makeStages();
  stages[0].engineVersion = 'unreviewed';
  assert.throws(() => assertProductionEngineQualifications(stages, makeRecords(), new Date('2026-11-30T00:00:00.000Z')));
});

test('does not treat synthetic-only corpus evidence as production qualification', () => {
  const records = makeRecords();
  records[2].corpusClass = 'synthetic_only';
  assert.throws(() => assertProductionEngineQualifications(makeStages(), records, new Date('2026-11-30T00:00:00.000Z')));
});

test('production scope gate rejects country, product and evidence outside the independently qualified scope', () => {
  const records = makeRecords();
  assert.doesNotThrow(() => assertEngineQualificationScope(records, 'NG', 'kyc', ['government_id_front', 'selfie']));
  assert.throws(() => assertEngineQualificationScope(records, 'GH', 'kyc', ['government_id_front', 'selfie']));
  assert.throws(() => assertEngineQualificationScope(records, 'NG', 'kyb', ['government_id_front', 'selfie']));
  assert.throws(() => assertEngineQualificationScope(records, 'NG', 'kyc', ['government_id_front', 'passport_pdf']));
});

test('binds qualification to the exact artifact digest and owner-approved metric thresholds', () => {
  const stages = makeStages();
  const records = makeRecords();
  assert.doesNotThrow(() => assertProductionEngineQualifications(stages, records, new Date('2026-11-30T00:00:00.000Z')));
  records[1].approvedMetricThresholds.falseAcceptUpper95 = 0.001;
  assert.throws(() => assertProductionEngineQualifications(stages, records, new Date('2026-11-30T00:00:00.000Z')));
  const wrongArtifact = makeStages();
  wrongArtifact[0].artifactSha256 = 'b'.repeat(64);
  assert.throws(() => assertProductionEngineQualifications(wrongArtifact, makeRecords(), new Date('2026-11-30T00:00:00.000Z')));
});


test('request-time scope gate rejects malformed, future-dated and incomplete qualification records', () => {
  const cases = [
    records => { records[0].evaluatedAt = '2027-01-01T00:00:00.000Z'; },
    records => { records[1].evidenceTypes = []; },
    records => { records[2].productIds = ['']; },
    records => { records[3].countryCodes = ['NGA']; },
    records => { records[0].stage = 'face_match'; },
  ];
  for (const mutate of cases) {
    const records = makeRecords();
    mutate(records);
    assert.throws(() => assertEngineQualificationScope(records, 'NG', 'kyc', ['selfie'], new Date('2026-11-30T00:00:00.000Z')));
  }
  assert.throws(() => assertEngineQualificationScope(makeRecords(), 'NG', 'kyc', [''], new Date('2026-11-30T00:00:00.000Z')));
});
