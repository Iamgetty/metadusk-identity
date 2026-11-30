import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTd3PassportMrz } from '../dist/mrz-td3.js';

const validSample = [
  'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
  'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
].join('\n');

test('parses known ICAO TD3 passport example and validates check digits', () => {
  const parsed = parseTd3PassportMrz(validSample, new Date('2012-01-01T00:00:00Z'));
  assert.ok(parsed);
  assert.equal(parsed.surname, 'ERIKSSON');
  assert.equal(parsed.givenNames, 'ANNA MARIA');
  assert.equal(parsed.documentNumber, 'L898902C3');
  assert.equal(parsed.nationality, 'UTO');
  assert.equal(parsed.birthDateYYMMDD, '740812');
  assert.equal(parsed.expiryDateYYMMDD, '120415');
  assert.ok(parsed.expiryDateCalendarValid);
  assert.equal(parsed.expired, false);
  assert.ok(parsed.valid);
  assert.ok(Object.values(parsed.checks).every(Boolean));
});

test('rejects oversized OCR text before parsing', () => {
  assert.equal(parseTd3PassportMrz('P'.repeat(257)), null);
});

test('rejects malformed line lengths, non-passport type, and invalid alphabet', () => {
  assert.equal(parseTd3PassportMrz('short\nline'), null);
  assert.equal(parseTd3PassportMrz(validSample.replace('P<UTO', 'I<UTO')), null);
  assert.equal(parseTd3PassportMrz(validSample.replace('ERIKSSON', 'ERIKSSON!')), null);
});

test('reports invalid checksum without falsely marking MRZ valid', () => {
  const bad = validSample.replace('7408122', '7408123');
  const parsed = parseTd3PassportMrz(bad);
  assert.ok(parsed);
  assert.equal(parsed.checks.birthDate, false);
  assert.equal(parsed.valid, false);
});

test('marks a checksum-valid passport expired using the supplied reference date', () => {
  const parsed = parseTd3PassportMrz(validSample, new Date('2026-11-29T00:00:00Z'));
  assert.ok(parsed);
  assert.ok(Object.values(parsed.checks).every(Boolean));
  assert.equal(parsed.expiryDateCalendarValid, true);
  assert.equal(parsed.expired, true);
  assert.equal(parsed.valid, false);
});

test('rejects implausibly distant future expiry centuries', () => {
  const lines = validSample.split('\n');
  const second = lines[1].split('');
  second.splice(21, 6, ...'991231');
  second[27] = mrzCheck(second.slice(21, 27).join(''));
  second[43] = mrzCheck(
    second.slice(0, 10).join('') + second.slice(13, 20).join('') + second.slice(21, 43).join(''),
  );
  const parsed = parseTd3PassportMrz(lines[0] + '\n' + second.join(''), new Date('2026-11-29T00:00:00Z'));
  assert.ok(parsed);
  assert.equal(parsed.expiryDateCalendarValid, false);
  assert.equal(parsed.valid, false);
});

test('rejects invalid calendar expiry dates', () => {
  const invalidCalendar = validSample.replace('120415', '321399');
  const parsed = parseTd3PassportMrz(invalidCalendar, new Date('2026-11-29T00:00:00Z'));
  assert.ok(parsed);
  assert.equal(parsed.expiryDateCalendarValid, false);
  assert.equal(parsed.valid, false);
});


function mrzCheck(value) {
  const weights = [7, 3, 1];
  const digit = char => char === '<' ? 0 : /[0-9]/.test(char) ? Number(char) : char.charCodeAt(0) - 55;
  return String([...value].reduce((sum, char, index) => sum + digit(char) * weights[index % 3], 0) % 10);
}

test('rejects a future birth date even with checksum-valid MRZ fields', () => {
  const lines = validSample.split('\n');
  const second = lines[1].split('');
  second.splice(13, 6, ...'261231');
  second[19] = mrzCheck(second.slice(13, 19).join(''));
  second[43] = mrzCheck(
    second.slice(0, 10).join('') + second.slice(13, 20).join('') + second.slice(21, 43).join(''),
  );
  const parsed = parseTd3PassportMrz(lines[0] + '\n' + second.join(''), new Date('2026-11-29T00:00:00Z'));
  assert.ok(parsed);
  assert.ok(Object.values(parsed.checks).every(Boolean));
  assert.equal(parsed.birthDateCalendarValid, false);
  assert.equal(parsed.valid, false);
});

test('rejects impossible birth calendar dates even when all MRZ checksums are valid', () => {
  const lines = validSample.split('\n');
  const second = lines[1].split('');
  second.splice(13, 6, ...'991332');
  second[19] = mrzCheck(second.slice(13, 19).join(''));
  second[43] = mrzCheck(
    second.slice(0, 10).join('') + second.slice(13, 20).join('') + second.slice(21, 43).join(''),
  );
  const parsed = parseTd3PassportMrz(lines[0] + '\n' + second.join(''), new Date('2026-11-29T00:00:00Z'));
  assert.ok(parsed);
  assert.ok(Object.values(parsed.checks).every(Boolean));
  assert.equal(parsed.birthDateCalendarValid, false);
  assert.equal(parsed.valid, false);
});


test('rejects a TD3 name field without the mandatory surname/given-name separator', () => {
  const malformed = validSample.replace('ERIKSSON<<ANNA', 'ERIKSSON<ANNA');
  assert.equal(malformed.length, validSample.length);
  assert.equal(parseTd3PassportMrz(malformed), null);
});

test('rejects document-number filler characters embedded within the value', () => {
  const lines = validSample.split('\\n');
  const second = lines[1].split('');
  second.splice(0, 9, ...'L89<902C3');
  second[9] = mrzCheck(second.slice(0, 9).join(''));
  second[43] = mrzCheck(
    second.slice(0, 10).join('') + second.slice(13, 20).join('') + second.slice(21, 43).join(''),
  );
  assert.equal(parseTd3PassportMrz(lines[0] + '\\n' + second.join('')), null);
});
