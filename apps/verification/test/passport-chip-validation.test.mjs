import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePassportChipBundle } from '../dist/passport-chip-validation.js';

const now = new Date('2026-12-01T12:00:00.000Z');
const b64 = (value) => Buffer.from(value).toString('base64');
const valid = {
  standard: 'icao9303',
  readAt: '2026-12-01T11:59:00.000Z',
  sodBase64: b64('synthetic-sod-envelope'),
  dataGroups: [{ number: 1, dataBase64: b64('synthetic-dg1') }],
};

test('accepts a recent bounded chip bundle with DG1', () => {
  const result = validatePassportChipBundle(valid, now);
  assert.equal(result?.standard, 'icao9303');
  assert.equal(result?.dataGroups[0]?.number, 1);
});

test('rejects a chip bundle without DG1', () => {
  assert.equal(validatePassportChipBundle({
    ...valid, dataGroups: [{ number: 2, dataBase64: b64('dg2') }],
  }, now), null);
});

test('rejects duplicate, out-of-range and malformed data groups', () => {
  assert.equal(validatePassportChipBundle({
    ...valid, dataGroups: [
      { number: 1, dataBase64: b64('dg1') },
      { number: 1, dataBase64: b64('duplicate') },
    ],
  }, now), null);
  assert.equal(validatePassportChipBundle({
    ...valid, dataGroups: [{ number: 17, dataBase64: b64('dg17') }],
  }, now), null);
  assert.equal(validatePassportChipBundle({
    ...valid, dataGroups: [{ number: 1, dataBase64: 'not-base64!' }],
  }, now), null);
});

test('rejects stale and future chip reads', () => {
  assert.equal(validatePassportChipBundle({
    ...valid, readAt: '2026-12-01T11:00:00.000Z',
  }, now), null);
  assert.equal(validatePassportChipBundle({
    ...valid, readAt: '2026-12-01T12:10:00.000Z',
  }, now), null);
});

test('rejects unknown fields and oversized SOD payloads', () => {
  assert.equal(validatePassportChipBundle({ ...valid, rawMrz: 'must-not-be-sent' }, now), null);
  assert.equal(validatePassportChipBundle({
    ...valid, sodBase64: Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64'),
  }, now), null);
});

test('rejects impossible calendar dates rather than accepting Date.parse normalization', () => {
  assert.equal(validatePassportChipBundle({
    ...valid, readAt: '2026-02-31T11:59:00.000Z',
  }, now), null);
  assert.equal(validatePassportChipBundle({
    ...valid, readAt: '2026-13-01T11:59:00.000Z',
  }, now), null);
});
