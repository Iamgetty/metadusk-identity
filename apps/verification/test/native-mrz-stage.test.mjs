import test from 'node:test';
import assert from 'node:assert/strict';
import { createTd3MrzValidationStage } from '../dist/native-mrz-stage.js';

const validMrz = [
  'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
  'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
].join('\n');

test('MRZ stage returns normalized pass without leaking parsed identity fields', async () => {
  const stage = createTd3MrzValidationStage(async () => validMrz, () => new Date('2012-01-01T00:00:00Z'));
  const result = await stage.run({ evidence: [] });
  assert.deepEqual(result, { outcome: 'verified', reasonCodes: ['DOCUMENT_VALID'] });
  assert.equal(JSON.stringify(result).includes('ERIKSSON'), false);
  assert.equal(JSON.stringify(result).includes('L898902C3'), false);
});

test('MRZ stage safely reports unreadable OCR or malformed MRZ', async () => {
  const noText = createTd3MrzValidationStage(async () => null);
  const malformed = createTd3MrzValidationStage(async () => 'not an MRZ');
  const thrown = createTd3MrzValidationStage(async () => { throw new Error('OCR internal failure'); });
  assert.deepEqual(await noText.run({ evidence: [] }), { outcome: 'inconclusive', reasonCodes: ['DOCUMENT_UNREADABLE'] });
  assert.deepEqual(await malformed.run({ evidence: [] }), { outcome: 'inconclusive', reasonCodes: ['DOCUMENT_UNREADABLE'] });
  assert.deepEqual(await thrown.run({ evidence: [] }), { outcome: 'inconclusive', reasonCodes: ['DOCUMENT_UNREADABLE'] });
});

test('MRZ stage flags checksum failure as negative without returning sensitive fields', async () => {
  const invalid = validMrz.replace('7408122', '7408123');
  const stage = createTd3MrzValidationStage(async () => invalid, () => new Date('2012-01-01T00:00:00Z'));
  assert.deepEqual(await stage.run({ evidence: [] }), { outcome: 'not_verified', reasonCodes: ['DOCUMENT_INVALID'] });
});

test('MRZ stage marks a checksum-valid but expired document as not verified', async () => {
  const stage = createTd3MrzValidationStage(async () => validMrz, () => new Date('2026-11-29T00:00:00Z'));
  assert.deepEqual(await stage.run({ evidence: [] }), { outcome: 'not_verified', reasonCodes: ['DOCUMENT_EXPIRED'] });
});

test('propagates caller cancellation through the MRZ OCR extractor', async () => {
  const controller = new AbortController();
  let extractorSignal;
  const stage = createTd3MrzValidationStage(async (_request, signal) => {
    extractorSignal = signal;
    return new Promise(() => {});
  });
  const pending = stage.run({ evidence: [] }, controller.signal);
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, error => error.name === 'OperationAbortedError');
  assert.equal(extractorSignal, controller.signal);
});
