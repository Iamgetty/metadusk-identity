import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { assessPassportOcspResponse } from '../dist/passport-ocsp.js';

async function makeCertificate({ subject, issuer, publicKey, signingKey, serial, isCa = false }) {
  const certificate = new pkijs.Certificate();
  certificate.version = 2;
  certificate.serialNumber = new asn1js.Integer({ value: serial });
  certificate.subject.typesAndValues.push(new pkijs.AttributeTypeAndValue({
    type: '2.5.4.3',
    value: new asn1js.Utf8String({ value: subject }),
  }));
  certificate.issuer = issuer ? issuer.subject : certificate.subject;
  certificate.notBefore.value = new Date('2026-01-01T00:00:00.000Z');
  certificate.notAfter.value = new Date('2031-01-01T00:00:00.000Z');
  await certificate.subjectPublicKeyInfo.importKey(publicKey);
  if (isCa) {
    const constraints = new pkijs.BasicConstraints({ cA: true, pathLenConstraint: 0 });
    certificate.extensions = [new pkijs.Extension({
      extnID: '2.5.29.19',
      critical: true,
      extnValue: constraints.toSchema().toBER(false),
      parsedValue: constraints,
    })];
  }
  await certificate.sign(signingKey, 'SHA-256');
  return certificate;
}

async function makeFixture() {
  const caKeys = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const ca = await makeCertificate({
    subject: 'Synthetic OCSP Issuer',
    publicKey: caKeys.publicKey,
    signingKey: caKeys.privateKey,
    serial: 11,
    isCa: true,
  });
  const signerKeys = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const signer = await makeCertificate({
    subject: 'Synthetic OCSP Target',
    issuer: ca,
    publicKey: signerKeys.publicKey,
    signingKey: caKeys.privateKey,
    serial: 12,
  });
  return { ca, caKeys, signer };
}

async function makeOcspResponse({ ca, caKeys, signer, statusTag = 0, thisUpdate = new Date('2026-12-01T00:00:00.000Z'), nextUpdate = new Date('2026-12-02T00:00:00.000Z'), signingKey = caKeys.privateKey }) {
  const basic = new pkijs.BasicOCSPResponse();
  basic.tbsResponseData.responderID = ca.subject;
  basic.tbsResponseData.producedAt = new Date('2026-12-01T00:00:00.000Z');
  const certID = new pkijs.CertID();
  await certID.createForCertificate(signer, {
    hashAlgorithm: 'SHA-256',
    issuerCertificate: ca,
  });
  const single = new pkijs.SingleResponse({ certID });
  if (statusTag === 1) {
    single.certStatus = new asn1js.Constructed({
      idBlock: { tagClass: 3, tagNumber: 1 },
      value: [new asn1js.GeneralizedTime({ valueDate: new Date('2026-11-30T00:00:00.000Z') })],
    });
  } else {
    single.certStatus = new asn1js.Primitive({
      idBlock: { tagClass: 3, tagNumber: statusTag },
      lenBlockLength: 1,
    });
  }
  single.thisUpdate = thisUpdate;
  single.nextUpdate = nextUpdate;
  basic.tbsResponseData.responses.push(single);
  basic.certs = [ca];
  await basic.sign(signingKey, 'SHA-256');
  const basicRaw = basic.toSchema().toBER(false);
  const response = new pkijs.OCSPResponse({
    responseStatus: new asn1js.Enumerated({ value: 0 }),
    responseBytes: new pkijs.ResponseBytes({
      responseType: pkijs.id_PKIX_OCSP_Basic,
      response: new asn1js.OctetString({ valueHex: basicRaw }),
    }),
  });
  return new Uint8Array(response.toSchema().toBER(false));
}

const validationTime = new Date('2026-12-01T12:00:00.000Z');

test('accepts a fresh, issuer-authenticated OCSP good status for the exact certificate', async () => {
  const fixture = await makeFixture();
  const rawResponse = await makeOcspResponse(fixture);
  assert.deepEqual(await assessPassportOcspResponse({
    rawResponse,
    certificate: fixture.signer,
    issuerCertificate: fixture.ca,
    validationTime,
  }), { status: 'passed', reasonCode: 'OCSP_STATUS_GOOD' });
});

test('rejects indefinite-length BER OCSP responses', async () => {
  const fixture = await makeFixture();
  const rawResponse = await makeOcspResponse(fixture);
  const count = rawResponse[1] & 0x7f;
  const headerLength = (rawResponse[1] & 0x80) === 0 ? 2 : 2 + count;
  const ber = Buffer.concat([Buffer.from(rawResponse.subarray(0, 1)), Buffer.from([0x80]), Buffer.from(rawResponse.subarray(headerLength)), Buffer.from([0, 0])]);
  assert.deepEqual(await assessPassportOcspResponse({
    rawResponse: new Uint8Array(ber),
    certificate: fixture.signer,
    issuerCertificate: fixture.ca,
    validationTime,
  }), { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' });
});

test('fails when the authenticated OCSP response reports the certificate revoked', async () => {
  const fixture = await makeFixture();
  const rawResponse = await makeOcspResponse({ ...fixture, statusTag: 1 });
  assert.deepEqual(await assessPassportOcspResponse({
    rawResponse,
    certificate: fixture.signer,
    issuerCertificate: fixture.ca,
    validationTime,
  }), { status: 'failed', reasonCode: 'OCSP_CERTIFICATE_REVOKED' });
});

test('does not accept unknown, stale or wrong-certificate OCSP status', async () => {
  const fixture = await makeFixture();
  const unknown = await makeOcspResponse({ ...fixture, statusTag: 2 });
  assert.deepEqual(await assessPassportOcspResponse({
    rawResponse: unknown,
    certificate: fixture.signer,
    issuerCertificate: fixture.ca,
    validationTime,
  }), { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' });

  const stale = await makeOcspResponse({
    ...fixture,
    thisUpdate: new Date('2026-11-29T00:00:00.000Z'),
    nextUpdate: new Date('2026-11-30T00:00:00.000Z'),
  });
  assert.deepEqual(await assessPassportOcspResponse({
    rawResponse: stale,
    certificate: fixture.signer,
    issuerCertificate: fixture.ca,
    validationTime,
  }), { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' });

  const otherKeys = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const other = await makeCertificate({
    subject: 'Different target',
    issuer: fixture.ca,
    publicKey: otherKeys.publicKey,
    signingKey: fixture.caKeys.privateKey,
    serial: 13,
  });
  assert.deepEqual(await assessPassportOcspResponse({
    rawResponse: await makeOcspResponse(fixture),
    certificate: other,
    issuerCertificate: fixture.ca,
    validationTime,
  }), { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' });
});

test('fails closed on an OCSP response signed by an untrusted key', async () => {
  const fixture = await makeFixture();
  const attacker = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const rawResponse = await makeOcspResponse({ ...fixture, signingKey: attacker.privateKey });
  assert.deepEqual(await assessPassportOcspResponse({
    rawResponse,
    certificate: fixture.signer,
    issuerCertificate: fixture.ca,
    validationTime,
  }), { status: 'unavailable', reasonCode: 'OCSP_STATUS_UNAVAILABLE' });
});
