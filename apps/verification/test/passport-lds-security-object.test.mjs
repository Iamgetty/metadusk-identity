import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyLdsSecurityObjectDataGroupHashes } from '../dist/passport-lds-security-object.js';

function tlv(tag, content) {
  const length = content.length;
  let encodedLength;
  if (length < 0x80) {
    encodedLength = Buffer.from([length]);
  } else if (length <= 0xff) {
    encodedLength = Buffer.from([0x81, length]);
  } else if (length <= 0xffff) {
    encodedLength = Buffer.from([0x82, (length >>> 8) & 0xff, length & 0xff]);
  } else {
    throw new Error('test fixture exceeds supported DER length');
  }
  return Buffer.concat([Buffer.from([tag]), encodedLength, content]);
}

function integer(value) {
  return tlv(0x02, Buffer.from([value]));
}

function oidSha256() {
  return tlv(0x06, Buffer.from([0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01]));
}

function ldsObject(groups, { algorithm = oidSha256(), version = 0, extra = Buffer.alloc(0) } = {}) {
  const entries = groups.map(({ number, data }) => tlv(0x30, Buffer.concat([
    integer(number),
    tlv(0x04, createHash('sha256').update(data).digest()),
  ])));
  const body = Buffer.concat([
    integer(version),
    tlv(0x30, algorithm),
    tlv(0x30, Buffer.concat(entries)),
    extra,
  ]);
  return tlv(0x30, body);
}

test('matches every supplied raw data group to the authenticated LDS hash list', () => {
  const dg1 = Buffer.from('synthetic raw DG1');
  const dg2 = Buffer.from('synthetic raw DG2');
  const sodContent = ldsObject([{ number: 1, data: dg1 }, { number: 2, data: dg2 }]);
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(sodContent, [
      { number: 1, data: dg1 },
      { number: 2, data: dg2 },
    ]),
    { status: 'passed', reasonCode: 'DATA_GROUP_HASHES_MATCH' },
  );
});

test('rejects altered data-group bytes', () => {
  const dg1 = Buffer.from('synthetic raw DG1');
  const sodContent = ldsObject([{ number: 1, data: dg1 }]);
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(sodContent, [{ number: 1, data: Buffer.from('altered') }]),
    { status: 'failed', reasonCode: 'DATA_GROUP_HASH_MISMATCH' },
  );
});

test('verifies selected groups without requiring every group listed in the LDS object', () => {
  const dg1 = Buffer.from('DG1');
  const dg2 = Buffer.from('DG2');
  const dg3 = Buffer.from('DG3');
  const sodContent = ldsObject([
    { number: 1, data: dg1 },
    { number: 2, data: dg2 },
    { number: 3, data: dg3 },
  ]);
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(sodContent, [{ number: 1, data: dg1 }]),
    { status: 'passed', reasonCode: 'DATA_GROUP_HASHES_MATCH' },
  );
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(sodContent, [
      { number: 1, data: dg1 },
      { number: 2, data: dg2 },
    ]),
    { status: 'passed', reasonCode: 'DATA_GROUP_HASHES_MATCH' },
  );
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(sodContent, [
      { number: 1, data: dg1 },
      { number: 1, data: dg1 },
    ]),
    { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' },
  );
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(sodContent, [{ number: 4, data: Buffer.from('DG4') }]),
    { status: 'failed', reasonCode: 'DATA_GROUP_HASH_MISMATCH' },
  );
});

test('rejects malformed, truncated, non-canonical and trailing DER', () => {
  const dg1 = Buffer.from('DG1');
  const valid = ldsObject([{ number: 1, data: dg1 }]);
  for (const malformed of [
    valid.subarray(0, valid.length - 1),
    Buffer.concat([valid, Buffer.from([0])]),
    Buffer.from([0x30, 0x80, 0, 0]),
    Buffer.from([0x30, 0x81, 0x01, 0]),
    Buffer.from([0x30, 0x82, 0x00, 0x80]),
  ]) {
    assert.deepEqual(
      verifyLdsSecurityObjectDataGroupHashes(malformed, [{ number: 1, data: dg1 }]),
      { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' },
    );
  }
});

test('rejects duplicate DG entries and unsupported SHA-1 policy', () => {
  const dg1 = Buffer.from('DG1');
  const duplicate = ldsObject([{ number: 1, data: dg1 }, { number: 1, data: dg1 }]);
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(duplicate, [{ number: 1, data: dg1 }]),
    { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' },
  );
  const sha1Oid = tlv(0x06, Buffer.from([0x2b, 0x0e, 0x03, 0x02, 0x1a]));
  const sha1 = ldsObject([{ number: 1, data: dg1 }], { algorithm: sha1Oid });
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(sha1, [{ number: 1, data: dg1 }]),
    { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' },
  );
});

test('requires exact supported digest lengths and rejects out-of-range DG numbers', () => {
  const dg1 = Buffer.from('DG1');
  const malformedDigest = tlv(0x30, Buffer.concat([
    integer(0),
    tlv(0x30, oidSha256()),
    tlv(0x30, tlv(0x30, Buffer.concat([integer(1), tlv(0x04, Buffer.alloc(31))]))),
  ]));
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(malformedDigest, [{ number: 1, data: dg1 }]),
    { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' },
  );
  const invalidNumber = ldsObject([{ number: 17, data: dg1 }]);
  assert.deepEqual(
    verifyLdsSecurityObjectDataGroupHashes(invalidNumber, [{ number: 17, data: dg1 }]),
    { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' },
  );
});
