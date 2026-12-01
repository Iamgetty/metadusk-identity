import test from 'node:test';
import assert from 'node:assert/strict';
import { createPassportAuthenticityStage } from '../dist/passport-authenticity-stage.js';

const checks = [
  'sod_signature',
  'document_signer_trust',
  'data_group_hashes',
  'mrz_data_group_consistency',
];

const passed = () => checks.map(check => ({ check, status: 'passed' }));
const request = {
  kind: 'face_match',
  countryCode: 'NG',
  evidence: [],
  passportChip: {
    standard: 'icao9303',
    readAt: '2026-12-01T11:59:00.000Z',
    sodBase64: Buffer.from('synthetic-sod').toString('base64'),
    dataGroups: [{ number: 1, dataBase64: Buffer.from('synthetic-dg1').toString('base64') }],
  },
};

test('requires every passive-authentication check before reporting a verified passport', async () => {
  const stage = createPassportAuthenticityStage({ verify: async () => passed() });
  assert.deepEqual(await stage.run(request), {
    outcome: 'verified',
    reasonCodes: ['DOCUMENT_AUTHENTICITY_CONFIRMED'],
  });
});

test('a failed signature, trust-chain, data-group hash or MRZ consistency check fails closed', async () => {
  for (const failedCheck of checks) {
    const stage = createPassportAuthenticityStage({
      verify: async () => passed().map(item =>
        item.check === failedCheck ? { ...item, status: 'failed' } : item),
    });
    assert.deepEqual(await stage.run(request), {
      outcome: 'not_verified',
      reasonCodes: ['DOCUMENT_AUTHENTICITY_FAILED'],
    }, failedCheck);
  }
});

test('missing, unavailable, duplicate and unknown checks never produce a pass', async () => {
  const cases = [
    passed().slice(0, 3),
    passed().map(item => item.check === 'data_group_hashes' ? { ...item, status: 'unavailable' } : item),
    [...passed(), passed()[0]],
    [...passed().slice(0, 3), { check: 'visual_similarity', status: 'passed' }],
  ];
  for (const assessment of cases) {
    const stage = createPassportAuthenticityStage({ verify: async () => assessment });
    const result = await stage.run(request);
    assert.notEqual(result.outcome, 'verified');
    assert.ok(['inconclusive', 'not_verified'].includes(result.outcome));
  }
});

test('verifier exceptions are normalized and do not expose internal details', async () => {
  const stage = createPassportAuthenticityStage({
    verify: async () => { throw new Error('private certificate and document data'); },
  });
  const result = await stage.run(request);
  assert.deepEqual(result, { outcome: 'inconclusive', reasonCodes: ['SOURCE_UNAVAILABLE'] });
  assert.equal(JSON.stringify(result).includes('private certificate'), false);
});

test('propagates caller cancellation and rejects a late verifier result', async () => {
  const controller = new AbortController();
  let verifierSignal;
  const stage = createPassportAuthenticityStage({
    verify: async (_request, signal) => {
      verifierSignal = signal;
      return new Promise(() => {});
    },
  });
  const pending = stage.run(request, controller.signal);
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, error => error.name === 'OperationAbortedError');
  assert.equal(verifierSignal, controller.signal);
});

test('requires an injected verifier and never creates an implicit permissive implementation', () => {
  assert.throws(() => createPassportAuthenticityStage(null), /verifier is required/);
});

test('does not invoke the cryptographic verifier when no NFC chip bundle is present', async () => {
  let invoked = false;
  const stage = createPassportAuthenticityStage({
    verify: async () => { invoked = true; return passed(); },
  });
  const result = await stage.run({ ...request, passportChip: undefined });
  assert.equal(invoked, false);
  assert.deepEqual(result, { outcome: 'inconclusive', reasonCodes: ['INSUFFICIENT_EVIDENCE'] });
});
