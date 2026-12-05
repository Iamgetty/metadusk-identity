import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateNativeOutcome, executeNativeVerificationPipeline, NativePipelineConfigurationError, NativeStageExecutionError } from '../dist/native-verification-pipeline.js';

const stageKeys = ['document_detection', 'document_authenticity', 'face_match', 'liveness'];
function makeRequest() {
  return {
    kind: 'face_match', countryCode: 'NG',
    subject: { reference: 'synthetic-subject', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-11-29T00:00:00.000Z', noticeVersion: 'test-v1' },
    evidence: [
      { type: 'government_id_front', mediaType: 'image/jpeg', data: 'synthetic-id-data' },
      { type: 'selfie', mediaType: 'image/jpeg', data: 'synthetic-selfie-data' },
    ],
  };
}
const positiveSignals = {
  document_detection: 'DOCUMENT_VALID',
  document_authenticity: 'DOCUMENT_AUTHENTICITY_CONFIRMED',
  face_match: 'FACE_MATCH',
  liveness: 'LIVENESS_CONFIRMED',
};
function makeStages(outcomes = {}) {
  return stageKeys.map(key => ({
    key,
    run: async () => ({ outcome: outcomes[key] ?? 'verified', reasonCodes: [positiveSignals[key]] }),
  }));
}

test('requires all four native stages and returns normalized independent check results', async () => {
  const request = makeRequest();
  const results = await executeNativeVerificationPipeline(request, makeStages(), () => new Date('2026-11-29T12:00:00.000Z'));
  assert.deepEqual(results.map(r => r.check), ['government_id', 'individual_identity', 'face_match', 'liveness']);
  assert.ok(results.every(r => r.outcome === 'verified' && r.source.provider === 'metadusk-identity'));
  assert.equal(request.subject.reference, '');
  assert.equal(request.subject.type, '');
  assert.equal(request.kind, '');
  assert.equal(request.countryCode, '');
  assert.equal(request.consent.capturedAt, '');
  assert.equal(request.consent.noticeVersion, '');
  assert.ok(request.evidence.every(e => e.type === '' && e.mediaType === '' && e.data === ''));
});

test('aggregates conservatively: negative and review/inconclusive outcomes cannot become a pass', () => {
  assert.equal(aggregateNativeOutcome(['verified', 'verified', 'verified', 'verified']), 'verified');
  assert.equal(aggregateNativeOutcome(['verified', 'not_verified', 'manual_review']), 'not_verified');
  assert.equal(aggregateNativeOutcome(['verified', 'manual_review']), 'manual_review');
  assert.equal(aggregateNativeOutcome(['verified', 'not_supported']), 'not_supported');
  assert.equal(aggregateNativeOutcome(['verified', 'inconclusive']), 'inconclusive');
  assert.equal(aggregateNativeOutcome([]), 'inconclusive');
});

test('fails closed for missing/duplicate stages and clears request evidence', async () => {
  const request = makeRequest();
  await assert.rejects(() => executeNativeVerificationPipeline(request, makeStages().slice(0, 3)), NativePipelineConfigurationError);
  assert.equal(request.subject.reference, '');
  assert.ok(request.evidence.every(e => e.data === ''));
});

test('does not expose engine exceptions and clears evidence after stage failure', async () => {
  const request = makeRequest();
  const stages = makeStages();
  stages[2] = { key: 'face_match', run: async () => { throw new Error('sensitive engine detail'); } };
  await assert.rejects(() => executeNativeVerificationPipeline(request, stages), NativeStageExecutionError);
  assert.equal(request.subject.reference, '');
  assert.ok(request.evidence.every(e => e.data === ''));
});

test('rejects unrecognized provider reason codes', async () => {
  const stages = makeStages();
  stages[0] = { key: 'document_detection', run: async () => ({ outcome: 'verified', reasonCodes: ['raw-name-123'] }) };
  await assert.rejects(() => executeNativeVerificationPipeline(makeRequest(), stages), NativeStageExecutionError);
});


test('rejects verified stage results that include contradictory failure reason codes', async () => {
  const request = makeRequest();
  const stages = makeStages();
  stages[2] = { key: 'face_match', run: async () => ({ outcome: 'verified', reasonCodes: ['FACE_MATCH', 'FACE_MISMATCH'] }) };
  await assert.rejects(() => executeNativeVerificationPipeline(request, stages), NativeStageExecutionError);
  assert.equal(request.subject.reference, '');
  assert.ok(request.evidence.every(e => e.data === ''));
});

test('rejects verified results containing document, liveness, or identity negative signals', async () => {
  for (const failureCode of ['DOCUMENT_EXPIRED', 'DOCUMENT_INVALID', 'DOCUMENT_AUTHENTICITY_FAILED', 'LIVENESS_FAILED', 'IDENTITY_MISMATCH', 'DATA_MISMATCH']) {
    const stages = makeStages();
    stages[0] = { key: 'document_detection', run: async () => ({ outcome: 'verified', reasonCodes: [failureCode] }) };
    await assert.rejects(() => executeNativeVerificationPipeline(makeRequest(), stages), NativeStageExecutionError, failureCode);
  }
});


test('requires a stage-specific positive signal before accepting verified', async () => {
  for (const key of stageKeys) {
    const stages = makeStages();
    stages[stageKeys.indexOf(key)] = {
      key,
      run: async () => ({ outcome: 'verified', reasonCodes: [] }),
    };
    await assert.rejects(
      () => executeNativeVerificationPipeline(makeRequest(), stages),
      NativeStageExecutionError,
      key,
    );
  }
});

test('does not accept a positive signal belonging to a different stage', async () => {
  const stages = makeStages();
  stages[1] = {
    key: 'document_authenticity',
    run: async () => ({ outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'] }),
  };
  await assert.rejects(
    () => executeNativeVerificationPipeline(makeRequest(), stages),
    NativeStageExecutionError,
  );
});

test('requires a stage-specific negative signal before accepting not_verified', async () => {
  const negatives = {
    document_detection: 'DOCUMENT_INVALID',
    document_authenticity: 'DOCUMENT_AUTHENTICITY_FAILED',
    face_match: 'FACE_MISMATCH',
    liveness: 'LIVENESS_FAILED',
  };
  for (const key of stageKeys) {
    const stages = makeStages();
    stages[stageKeys.indexOf(key)] = {
      key,
      run: async () => ({ outcome: 'not_verified', reasonCodes: ['SOURCE_UNAVAILABLE'] }),
    };
    await assert.rejects(() => executeNativeVerificationPipeline(makeRequest(), stages), NativeStageExecutionError);
    const valid = makeStages();
    valid[stageKeys.indexOf(key)] = {
      key,
      run: async () => ({ outcome: 'not_verified', reasonCodes: [negatives[key]] }),
    };
    const results = await executeNativeVerificationPipeline(makeRequest(), valid);
    assert.equal(results[stageKeys.indexOf(key)].outcome, 'not_verified');
  }
});


test('aborts a native stage that exceeds its bounded execution deadline', async () => {
  const request = makeRequest();
  let signal;
  const stages = makeStages();
  stages[0] = {
    key: 'document_detection',
    async run(_request, abortSignal) {
      signal = abortSignal;
      return new Promise(() => {});
    },
  };
  await assert.rejects(
    executeNativeVerificationPipeline(request, stages, () => new Date(), 5),
    NativeStageExecutionError,
  );
  assert.equal(signal.aborted, true);
  assert.equal(request.subject.reference, '');
  assert.ok(request.evidence.every(item => item.data === ''));
});


test('cancels native stages when the caller disconnects', async () => {
  const request = makeRequest();
  const controller = new AbortController();
  let stageSignal;
  const stages = makeStages();
  stages[0] = {
    key: 'document_detection',
    async run(_request, signal) {
      stageSignal = signal;
      return new Promise(() => {});
    },
  };
  const pending = executeNativeVerificationPipeline(request, stages, () => new Date(), 10_000, controller.signal);
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, error => error.name === 'OperationAbortedError');
  assert.equal(stageSignal.aborted, true);
  assert.equal(request.subject.reference, '');
  assert.ok(request.evidence.every(item => item.data === ''));
});

test('scrubs late native stage output after a timeout', async () => {
  const request = makeRequest();
  let resolveStage;
  const mixedArrayWrites = [];
  const mixedMetadata = new Proxy(
    ['late-array-secret', { nested: 'late-nested-array-secret' }, 'late-array-secret-two'],
    { set(target, property, value, receiver) {
      if (/^\d+$/.test(String(property))) mixedArrayWrites.push([String(property), value]);
      return Reflect.set(target, property, value, receiver);
    } },
  );
  const lateResult = {
    outcome: 'verified',
    reasonCodes: ['DOCUMENT_VALID'],
    rawPayload: {
      sensitiveValue: 'late-native-sensitive-output',
      mixedMetadata,
    },
  };
  lateResult.rawPayload.self = lateResult.rawPayload;
  const stages = makeStages();
  stages[0] = {
    key: 'document_detection',
    run() { return new Promise(resolve => { resolveStage = resolve; }); },
  };
  await assert.rejects(
    executeNativeVerificationPipeline(request, stages, () => new Date(), 5),
    NativeStageExecutionError,
  );
  resolveStage(lateResult);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(lateResult.rawPayload.sensitiveValue, '');
  assert.deepEqual(mixedArrayWrites, [['0', ''], ['2', '']]);
  assert.deepEqual(lateResult.rawPayload.mixedMetadata, []);
  assert.deepEqual(lateResult.reasonCodes, []);
});


test('scrubs Map and Set values from native-stage output graphs', async () => {
  const nested = { privateStageValue: 'native-map-sensitive-value' };
  const bytes = new Uint8Array([7, 6, 5]);
  const map = new Map([['sensitive-key', nested], ['binary', bytes]]);
  const set = new Set(['sensitive-set-value', nested]);
  const stages = makeStages();
  stages[0] = {
    key: 'document_detection',
    run: async () => ({
      outcome: 'verified',
      reasonCodes: ['DOCUMENT_VALID'],
      rawPayload: { map, set },
    }),
  };
  const result = await executeNativeVerificationPipeline(makeRequest(), stages);
  assert.equal(result[0].outcome, 'verified');
  assert.equal(map.size, 0);
  assert.equal(set.size, 0);
  assert.equal(nested.privateStageValue, '');
  assert.deepEqual([...bytes], [0, 0, 0]);
});

test('bounds native-stage Map and Set cleanup when entries are primitive values', async () => {
  class CountingMap extends Map {
    iterated = 0;
    *[Symbol.iterator]() {
      for (const entry of super[Symbol.iterator]()) {
        this.iterated += 1;
        yield entry;
      }
    }
  }
  class CountingSet extends Set {
    iterated = 0;
    *[Symbol.iterator]() {
      for (const entry of super[Symbol.iterator]()) {
        this.iterated += 1;
        yield entry;
      }
    }
  }
  const map = new CountingMap(Array.from({ length: 12_000 }, (_, index) => [index, index]));
  const set = new CountingSet(Array.from({ length: 12_000 }, (_, index) => index));
  for (const container of [map, set]) {
    const stages = makeStages();
    stages[0] = {
      key: 'document_detection',
      run: async () => ({ outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'], rawPayload: { container } }),
    };
    await executeNativeVerificationPipeline(makeRequest(), stages);
  }
  assert.ok(map.iterated <= 9_996);
  assert.ok(set.iterated <= 9_996);
  assert.equal(map.size, 0);
  assert.equal(set.size, 0);
});
