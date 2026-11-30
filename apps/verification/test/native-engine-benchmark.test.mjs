import test from 'node:test';
import assert from 'node:assert/strict';
import { runSyntheticStageBenchmark } from '../dist/native-engine-benchmark.js';

const stages = {
  document_detection: ['DOCUMENT_VALID', 'DOCUMENT_INVALID'],
  document_authenticity: ['DOCUMENT_AUTHENTICITY_CONFIRMED', 'DOCUMENT_AUTHENTICITY_FAILED'],
  face_match: ['FACE_MATCH', 'FACE_MISMATCH'],
  liveness: ['LIVENESS_CONFIRMED', 'LIVENESS_FAILED'],
};
const fixture = (label, byte) => ({ synthetic: true, label, bytes: new Uint8Array([byte, byte + 1]) });

for (const [stage, [positiveCode, negativeCode]] of Object.entries(stages)) {
  test(`benchmarks positive and negative ${stage} fixtures using stage-specific signals`, async () => {
    const fixtures = [fixture('positive', 10), fixture('negative', 20)];
    const metrics = await runSyntheticStageBenchmark({
      key: stage,
      runSyntheticFixture: async bytes => bytes[0] === 10
        ? { outcome: 'verified', reasonCodes: [positiveCode] }
        : { outcome: 'not_verified', reasonCodes: [negativeCode] },
    }, fixtures);
    assert.equal(metrics.stage, stage);
    assert.equal(metrics.fixtureCount, 2);
    assert.equal(metrics.trueAccepts, 1);
    assert.equal(metrics.trueRejects, 1);
    assert.equal(metrics.falseAcceptRate, 0);
    assert.equal(metrics.falseRejectRate, 0);
    assert.equal(metrics.inconclusiveRate, 0);
    assert.ok(fixtures.every(item => item.bytes.every(byte => byte === 0)));
  });
}

test('rejects a verified decision without the exact positive signal for its stage', async () => {
  for (const [stage, [, negativeCode]] of Object.entries(stages)) {
    const item = fixture('positive', 31);
    await assert.rejects(() => runSyntheticStageBenchmark({
      key: stage,
      runSyntheticFixture: async () => ({ outcome: 'verified', reasonCodes: [negativeCode] }),
    }, [item]));
    assert.ok(item.bytes.every(byte => byte === 0));
  }
});

test('rejects a negative decision without a stage-specific negative signal', async () => {
  for (const [stage, [positiveCode]] of Object.entries(stages)) {
    const item = fixture('negative', 41);
    await assert.rejects(() => runSyntheticStageBenchmark({
      key: stage,
      runSyntheticFixture: async () => ({ outcome: 'not_verified', reasonCodes: [positiveCode] }),
    }, [item]));
    assert.ok(item.bytes.every(byte => byte === 0));
  }
});

test('rejects arbitrary reason codes and contradictory success/failure signals', async () => {
  const arbitrary = fixture('positive', 51);
  await assert.rejects(() => runSyntheticStageBenchmark({
    key: 'face_match',
    runSyntheticFixture: async () => ({ outcome: 'verified', reasonCodes: ['CUSTOM-IDENTIFIER-123'] }),
  }, [arbitrary]));
  assert.ok(arbitrary.bytes.every(byte => byte === 0));

  const contradictory = fixture('positive', 61);
  await assert.rejects(() => runSyntheticStageBenchmark({
    key: 'liveness',
    runSyntheticFixture: async () => ({ outcome: 'verified', reasonCodes: ['LIVENESS_CONFIRMED', 'LIVENESS_FAILED'] }),
  }, [contradictory]));
  assert.ok(contradictory.bytes.every(byte => byte === 0));
});

test('rejects non-synthetic, empty and oversized fixture sets and clears accepted buffers', async () => {
  const adapter = { key: 'liveness', runSyntheticFixture: async () => ({ outcome: 'inconclusive', reasonCodes: [] }) };
  const first = fixture('positive', 71);
  await assert.rejects(() => runSyntheticStageBenchmark(adapter, [
    first, { synthetic: false, label: 'negative', bytes: new Uint8Array([72]) },
  ]));
  assert.ok(first.bytes.every(byte => byte === 0));
  await assert.rejects(() => runSyntheticStageBenchmark(adapter, [fixture('positive', 1).bytes.length
    ? { synthetic: true, label: 'positive', bytes: new Uint8Array() } : null]));
  await assert.rejects(() => runSyntheticStageBenchmark(adapter, []));
  await assert.rejects(() => runSyntheticStageBenchmark(adapter, Array.from({ length: 10_001 }, () => fixture('positive', 1))));
});

test('returns aggregate-only rates and null for missing class denominators', async () => {
  const metrics = await runSyntheticStageBenchmark({
    key: 'document_detection',
    runSyntheticFixture: async () => ({ outcome: 'not_verified', reasonCodes: ['DOCUMENT_INVALID'] }),
  }, [fixture('negative', 81)]);
  assert.equal(metrics.falseAcceptRate, 0);
  assert.equal(metrics.falseRejectRate, null);
  assert.equal('fixtureResults' in metrics, false);
});

test('converts engine failures to a generic error and clears all fixture buffers', async () => {
  const fixtures = [fixture('positive', 91), fixture('negative', 101)];
  await assert.rejects(() => runSyntheticStageBenchmark({
    key: 'document_authenticity',
    runSyntheticFixture: async () => { throw new Error('sensitive document payload'); },
  }, fixtures), error => error.message === 'Synthetic benchmark stage execution failed.');
  assert.ok(fixtures.every(item => item.bytes.every(byte => byte === 0)));
});
