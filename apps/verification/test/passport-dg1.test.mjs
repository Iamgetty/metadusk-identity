import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePassportDg1 } from '../dist/passport-dg1.js';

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

test('parses and validates a TD3 MRZ from the ICAO DG1 BER-TLV structure', () => {
  const result = parsePassportDg1(makeDg1(), new Date('2012-01-01T00:00:00Z'));
  assert.ok(result);
  assert.equal(result.documentNumber, 'L898902C3');
  assert.equal(result.surname, 'ERIKSSON');
  assert.equal(result.valid, true);
});

test('rejects wrong tags, truncated and trailing BER-TLV data', () => {
  const valid = makeDg1();
  const wrongTag = valid.slice();
  wrongTag[0] = 0x62;
  assert.equal(parsePassportDg1(wrongTag), null);
  assert.equal(parsePassportDg1(valid.slice(0, -1)), null);
  assert.equal(parsePassportDg1(new Uint8Array([...valid, 0])), null);
});

test('rejects non-canonical lengths and non-TD3 MRZ sizes', () => {
  const valid = makeDg1();
  const nonCanonical = new Uint8Array([0x61, 0x81, valid[1], ...valid.slice(2)]);
  assert.equal(parsePassportDg1(nonCanonical), null);
  assert.equal(parsePassportDg1(makeDg1(mrz.slice(0, 87))), null);
});

test('rejects invalid MRZ characters and invalid MRZ check digits', () => {
  assert.equal(parsePassportDg1(makeDg1(mrz.slice(0, 20) + '!' + mrz.slice(21))), null);
  const badCheck = mrz.slice(0, 63) + '3' + mrz.slice(64);
  const parsed = parsePassportDg1(makeDg1(badCheck), new Date('2012-01-01T00:00:00Z'));
  assert.ok(parsed);
  assert.equal(parsed.valid, false);
});

test('rejects oversized and non-byte inputs', () => {
  assert.equal(parsePassportDg1('not bytes'), null);
  assert.equal(parsePassportDg1(new Uint8Array(4097)), null);
});
