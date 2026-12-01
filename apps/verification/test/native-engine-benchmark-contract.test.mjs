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
  test(`benchmarks both decision classes for ${stage}`, async () => {
    const fixtures = [fixture('positive', 10), fixture('negative', 20)];
    const metrics = await runSyntheticStageBenchmark({
      key: stage,
      runSyntheticFixture: async bytes => bytes[0] === 10
        ? { outcome: 'verified', reasonCodes: [positiveCode] }
        : { outcome: 'not_verified', reasonCodes: [negativeCode] },
    }, fixtures);
    assert.equal(metrics.stage, stage);
    assert.equal(metrics.trueAccepts, 1);
    assert.equal(metrics.trueRejects, 1);
    assert.equal(metrics.falseAcceptRate, 0);
    assert.equal(metrics.falseRejectRate, 0);
    assert.equal(metrics.inconclusiveRate, 0);
    assert.ok(fixtures.every(item => item.bytes.every(byte => byte === 0)));
  });
}

test('fails closed on missing, cross-stage, contradictory and unknown decision signals', async () => {
  for (const [stage, [positiveCode, negativeCode]] of Object.entries(stages)) {
    for (const reasonCodes of [[], [negativeCode], ['SOURCE_UNAVAILABLE']]) {
      const item = fixture('positive', 31);
      await assert.rejects(() => runSyntheticStageBenchmark({
        key: stage,
        runSyntheticFixture: async () => ({ outcome: 'verified', reasonCodes }),
      }, [item]));
      assert.ok(item.bytes.every(byte => byte === 0));
    }
    const negative = fixture('negative', 41);
    await assert.rejects(() => runSyntheticStageBenchmark({
      key: stage,
      runSyntheticFixture: async () => ({ outcome: 'not_verified', reasonCodes: [positiveCode] }),
    }, [negative]));
    assert.ok(negative.bytes.every(byte => byte === 0));
  }
});

test('rejects invalid fixtures, scrubs buffers on every exit and returns aggregate metrics only', async () => {
  const adapter = { key: 'document_detection', runSyntheticFixture: async () => ({ outcome: 'not_verified', reasonCodes: ['DOCUMENT_INVALID'] }) };
  const first = fixture('positive', 51);
  await assert.rejects(() => runSyntheticStageBenchmark(adapter, [
    first, { synthetic: false, label: 'negative', bytes: new Uint8Array([52]) },
  ]));
  assert.ok(first.bytes.every(byte => byte === 0));
  await assert.rejects(() => runSyntheticStageBenchmark(adapter, [{ synthetic: true, label: 'positive', bytes: new Uint8Array() }]));
  await assert.rejects(() => runSyntheticStageBenchmark(adapter, []));
  await assert.rejects(() => runSyntheticStageBenchmark(adapter, Array.from({ length: 10_001 }, () => fixture('positive', 1))));
  const metrics = await runSyntheticStageBenchmark(adapter, [fixture('negative', 61)]);
  assert.equal(metrics.falseAcceptRate, 0);
  assert.equal(metrics.falseRejectRate, null);
  assert.equal('fixtureResults' in metrics, false);
});
