import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTd3PassportMrz } from '../dist/mrz-td3.js';
import { assessPassportDg1MrzConsistency } from '../dist/passport-dg1-consistency.js';

const mrz = 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<' +
  'L898902C36UTO7408122F1204159ZE184226B<<<<<10';

function encodeLength(length) {
  if (length < 0x80) return [length];
  if (length <= 0xff) return [0x81, length];
  return [0x82, length >> 8, length & 0xff];
}

function makeDg1(value = mrz) {
  const bytes = [...Buffer.from(value, 'ascii')];
  const inner = [0x5f, 0x1f, ...encodeLength(bytes.length), ...bytes];
  return new Uint8Array([0x61, ...encodeLength(inner.length), ...inner]);
}

const referenceDate = new Date('2026-12-01T00:00:00.000Z');
const mrzLines = mrz.slice(0, 44) + '\n' + mrz.slice(44);

test('matches chip DG1 to independently extracted MRZ without returning identity fields', () => {
  const documentMrz = parseTd3PassportMrz(mrzLines, referenceDate);
  assert.ok(documentMrz);
  const result = assessPassportDg1MrzConsistency(makeDg1(), documentMrz, referenceDate);
  assert.deepEqual(result, {
    status: 'passed',
    reasonCode: 'DG1_MRZ_MATCHES_DOCUMENT_MRZ',
  });
});

test('rejects a valid but different document MRZ', () => {
  const otherLine1 = mrz.slice(0, 5) + 'SMITH<<<' + mrz.slice(13, 44);
  const otherMrz = parseTd3PassportMrz(otherLine1 + '\n' + mrz.slice(44), referenceDate);
  assert.ok(otherMrz);
  assert.deepEqual(
    assessPassportDg1MrzConsistency(makeDg1(), otherMrz, referenceDate),
    { status: 'failed', reasonCode: 'DG1_MRZ_MISMATCH' },
  );
});

test('does not treat expiry alone as an MRZ authenticity mismatch', () => {
  const expiredReference = new Date('2026-12-01T00:00:00.000Z');
  const documentMrz = parseTd3PassportMrz(mrzLines, expiredReference);
  assert.ok(documentMrz);
  assert.equal(documentMrz.expired, true);
  assert.deepEqual(
    assessPassportDg1MrzConsistency(makeDg1(), documentMrz, expiredReference),
    { status: 'passed', reasonCode: 'DG1_MRZ_MATCHES_DOCUMENT_MRZ' },
  );
});

test('fails on invalid chip MRZ check digits and is unavailable without independent MRZ evidence', () => {
  const documentMrz = parseTd3PassportMrz(mrzLines, referenceDate);
  assert.ok(documentMrz);
  const badCheckDigit = mrz.slice(0, 63) + '3' + mrz.slice(64);
  assert.deepEqual(
    assessPassportDg1MrzConsistency(makeDg1(badCheckDigit), documentMrz, referenceDate),
    { status: 'failed', reasonCode: 'DG1_MRZ_INVALID' },
  );
  assert.deepEqual(
    assessPassportDg1MrzConsistency(makeDg1(), null, referenceDate),
    { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' },
  );
});
