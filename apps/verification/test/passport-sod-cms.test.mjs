import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import {
  ICAO_LDS_SECURITY_OBJECT_OID,
  verifyPassportSodSignature,
} from '../dist/passport-sod-cms.js';

const SHA256_OID = '2.16.840.1.101.3.4.2.1';

async function createSignedSod({
  contentType = ICAO_LDS_SECURITY_OBJECT_OID,
  content = Buffer.from('synthetic authenticated LDS object'),
  signerCount = 1,
  digestOid = SHA256_OID,
} = {}) {
  const keys = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const certificate = new pkijs.Certificate();
  certificate.version = 2;
  certificate.serialNumber = new asn1js.Integer({ value: 7 });
  certificate.subject.typesAndValues.push(new pkijs.AttributeTypeAndValue({
    type: '2.5.4.3',
    value: new asn1js.Utf8String({ value: 'Synthetic Passport Signer' }),
  }));
  certificate.issuer = certificate.subject;
  certificate.notBefore.value = new Date('2026-01-01T00:00:00.000Z');
  certificate.notAfter.value = new Date('2030-01-01T00:00:00.000Z');
  await certificate.subjectPublicKeyInfo.importKey(keys.publicKey);
  await certificate.sign(keys.privateKey, 'SHA-256');

  const signerInfo = new pkijs.SignerInfo({
    sid: new pkijs.IssuerAndSerialNumber({
      issuer: certificate.issuer,
      serialNumber: certificate.serialNumber,
    }),
  });
  const contentBytes = Uint8Array.from(content);
  const signedData = new pkijs.SignedData({
    encapContentInfo: new pkijs.EncapsulatedContentInfo({
      eContentType: contentType,
      eContent: new asn1js.OctetString({
        valueHex: contentBytes.buffer.slice(contentBytes.byteOffset, contentBytes.byteOffset + contentBytes.byteLength),
      }),
    }),
    signerInfos: [signerInfo],
    certificates: [certificate],
  });
  await signedData.sign(keys.privateKey, 0, 'SHA-256');
  // RFC 3279 requires NULL parameters for sha256WithRSAEncryption.
  signedData.signerInfos[0].signatureAlgorithm.algorithmParams = new asn1js.Null();

  if (digestOid !== SHA256_OID) {
    signedData.signerInfos[0].digestAlgorithm.algorithmId = digestOid;
  }
  for (let index = 1; index < signerCount; index++) {
    signedData.signerInfos.push(new pkijs.SignerInfo({
      sid: new pkijs.IssuerAndSerialNumber({
        issuer: certificate.issuer,
        serialNumber: certificate.serialNumber,
      }),
    }));
  }

  const contentInfo = new pkijs.ContentInfo({
    contentType: pkijs.ContentInfo.SIGNED_DATA,
    content: signedData.toSchema(true),
  });
  const bytes = new Uint8Array(contentInfo.toSchema().toBER(false));
  return { bytes, contentBytes };
}

test('verifies a synthetic EF.SOD signature and returns only authenticated LDS bytes plus signer certificate', async () => {
  const { bytes, contentBytes } = await createSignedSod();
  const decoded = asn1js.fromBER(bytes);
  const contentInfo = new pkijs.ContentInfo({ schema: decoded.result });
  const signedData = new pkijs.SignedData({ schema: contentInfo.content });
  const direct = await signedData.verify({ signer: 0, checkChain: false, extendedMode: true });
  console.log('SOD_DIRECT_VERIFY', JSON.stringify({
    resultType: typeof direct,
    resultKeys: typeof direct === 'object' && direct ? Object.keys(direct) : [],
    signatureVerified: typeof direct === 'object' && direct ? direct.signatureVerified : null,
    signerCertificateType: typeof direct === 'object' && direct ? direct.signerCertificate?.constructor?.name ?? null : null,
    signerCertificateIsInstance: typeof direct === 'object' && direct ? direct.signerCertificate instanceof pkijs.Certificate : false,
    embeddedCertificateCount: signedData.certificates?.length ?? 0,
    embeddedCertificateTypes: signedData.certificates?.map(item => item.constructor.name) ?? [],
    eContentType: signedData.encapContentInfo.eContent?.constructor?.name ?? null,
    eContentValueBlockKeys: signedData.encapContentInfo.eContent ? Object.keys(signedData.encapContentInfo.eContent.valueBlock) : [],
    eContentHexViewType: typeof signedData.encapContentInfo.eContent?.valueBlock?.valueHexView,
    eContentHexViewLength: signedData.encapContentInfo.eContent?.valueBlock?.valueHexView?.byteLength ?? null,
    eContentHexLength: signedData.encapContentInfo.eContent?.valueBlock?.valueHex?.byteLength ?? null,
  }));
  const result = await verifyPassportSodSignature(bytes);
  console.log('SOD_VERIFY_RESULT', JSON.stringify(result));
  assert.equal(result.status, 'passed');
  if (result.status !== 'passed') return;
  assert.equal(result.reasonCode, 'SOD_SIGNATURE_VALID');
  assert.deepEqual(result.authenticatedLdsSecurityObject, contentBytes);
  assert.ok(result.signerCertificate instanceof pkijs.Certificate);
});

test('rejects altered EF.SOD signed content', async () => {
  const { bytes, contentBytes } = await createSignedSod();
  const altered = Uint8Array.from(bytes);
  const offset = Buffer.from(altered).indexOf(Buffer.from(contentBytes));
  assert.notEqual(offset, -1);
  altered[offset] ^= 0x01;
  const result = await verifyPassportSodSignature(altered);
  assert.deepEqual(result, { status: 'failed', reasonCode: 'SOD_SIGNATURE_INVALID' });
});

test('requires ICAO LDS Security Object eContent type', async () => {
  const { bytes } = await createSignedSod({ contentType: pkijs.ContentInfo.DATA });
  assert.deepEqual(
    await verifyPassportSodSignature(bytes),
    { status: 'unavailable', reasonCode: 'UNSUPPORTED_SOD_CONTENT' },
  );
});

test('rejects multiple CMS signers and unsupported digest algorithms', async () => {
  const multiple = await createSignedSod({ signerCount: 2 });
  assert.deepEqual(
    await verifyPassportSodSignature(multiple.bytes),
    { status: 'unavailable', reasonCode: 'INSUFFICIENT_EVIDENCE' },
  );

  const sha1 = await createSignedSod({ digestOid: '1.3.14.3.2.26' });
  assert.deepEqual(
    await verifyPassportSodSignature(sha1.bytes),
    { status: 'unavailable', reasonCode: 'UNSUPPORTED_SOD_ALGORITHM' },
  );
});

test('rejects oversized, indefinite-length, truncated and trailing-byte SOD input', async () => {
  const { bytes } = await createSignedSod();
  const cases = [
    new Uint8Array([0x30, 0x80, 0x00, 0x00]),
    bytes.subarray(0, bytes.length - 1),
    new Uint8Array([...bytes, 0x00]),
    new Uint8Array(2 * 1024 * 1024 + 1),
  ];
  for (const candidate of cases) {
    const result = await verifyPassportSodSignature(candidate);
    assert.notEqual(result.status, 'passed');
  }
});
