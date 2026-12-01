import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { assessPassportSignerCertificationPath } from '../dist/passport-signer-chain.js';

async function makeCertificate({ subject, issuer, subjectPublicKey, signingKey, serial, isCa = false }) {
  const certificate = new pkijs.Certificate();
  certificate.version = 2;
  certificate.serialNumber = new asn1js.Integer({ value: serial });
  certificate.subject.typesAndValues.push(new pkijs.AttributeTypeAndValue({
    type: '2.5.4.3',
    value: new asn1js.Utf8String({ value: subject }),
  }));
  certificate.issuer = issuer ? issuer.subject : certificate.subject;
  certificate.subject.typesAndValues.push(new pkijs.AttributeTypeAndValue({
    type: '2.5.4.6',
    value: new asn1js.PrintableString({ value: 'NG' }),
  }));
  if (!isCa) {
    const keyUsage = new asn1js.BitString({ valueHex: Uint8Array.from([0x80]).buffer });
    certificate.extensions = [new pkijs.Extension({
      extnID: '2.5.29.15',
      critical: true,
      extnValue: keyUsage.toBER(false),
      parsedValue: keyUsage,
    })];
  }
  certificate.notBefore.value = new Date('2026-01-01T00:00:00.000Z');
  certificate.notAfter.value = new Date('2031-01-01T00:00:00.000Z');
  await certificate.subjectPublicKeyInfo.importKey(subjectPublicKey);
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

async function makeChain() {
  const caKeys = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const ca = await makeCertificate({
    subject: 'Synthetic CSCA',
    subjectPublicKey: caKeys.publicKey,
    signingKey: caKeys.privateKey,
    serial: 1,
    isCa: true,
  });
  const signerKeys = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const signer = await makeCertificate({
    subject: 'Synthetic Document Signer',
    issuer: ca,
    subjectPublicKey: signerKeys.publicKey,
    signingKey: caKeys.privateKey,
    serial: 2,
  });
  const caDer = new Uint8Array(ca.toSchema().toBER(false));
  return { ca, caDer, caKeys, signer };
}

async function makeCrl(ca, caKeys, revokedSerials = []) {
  const crl = new pkijs.CertificateRevocationList();
  crl.version = 1;
  crl.issuer = ca.subject;
  crl.thisUpdate = new pkijs.Time({ type: 0, value: new Date('2026-11-01T00:00:00.000Z') });
  crl.nextUpdate = new pkijs.Time({ type: 0, value: new Date('2027-01-01T00:00:00.000Z') });
  crl.revokedCertificates = revokedSerials.map(serial => new pkijs.RevokedCertificate({
    userCertificate: serial,
    revocationDate: new pkijs.Time({ type: 0, value: new Date('2026-11-15T00:00:00.000Z') }),
  }));
  await crl.sign(caKeys.privateKey, 'SHA-256');
  return new Uint8Array(crl.toSchema().toBER(false));
}

test('validates a signer path only to an explicitly supplied CA anchor and keeps revocation inconclusive', async () => {
  const { caDer, signer } = await makeChain();
  assert.ok(pkijs.checkCA(new pkijs.Certificate({ schema: asn1js.fromBER(caDer).result })));
  assert.deepEqual(
    await assessPassportSignerCertificationPath({
      signerCertificate: signer,
      trustedCscaCertificates: [caDer],
      validationTime: new Date('2026-12-01T00:00:00.000Z'),
    }),
    {
      status: 'inconclusive',
      reasonCode: 'REVOCATION_NOT_ASSESSED',
      pathStatus: 'passed',
      profileStatus: 'passed',
      revocationStatus: 'unavailable',
    },
  );
});

test('reports revocation passed only when the supplied issuer CRL validates the path', async () => {
  const { ca, caDer, caKeys, signer } = await makeChain();
  const crl = await makeCrl(ca, caKeys);
  assert.deepEqual(
    await assessPassportSignerCertificationPath({
      signerCertificate: signer,
      trustedCscaCertificates: [caDer],
      crls: [crl],
      validationTime: new Date('2026-12-01T00:00:00.000Z'),
    }),
    {
      status: 'passed',
      reasonCode: 'SIGNER_PATH_PROFILE_AND_CRL_VALID',
      pathStatus: 'passed',
      profileStatus: 'passed',
      revocationStatus: 'passed',
    },
  );
});

test('never reports good revocation when the CRL marks the signer revoked', async () => {
  const { ca, caDer, caKeys, signer } = await makeChain();
  const crl = await makeCrl(ca, caKeys, [signer.serialNumber]);
  assert.deepEqual(
    await assessPassportSignerCertificationPath({
      signerCertificate: signer,
      trustedCscaCertificates: [caDer],
      crls: [crl],
      validationTime: new Date('2026-12-01T00:00:00.000Z'),
    }),
    {
      status: 'failed',
      reasonCode: 'DOCUMENT_SIGNER_REVOKED',
      pathStatus: 'passed',
      profileStatus: 'passed',
      revocationStatus: 'failed',
    },
  );
});

test('does not trust an unrelated CA anchor', async () => {
  const { signer } = await makeChain();
  const unrelated = await makeChain();
  assert.deepEqual(
    await assessPassportSignerCertificationPath({
      signerCertificate: signer,
      trustedCscaCertificates: [unrelated.caDer],
      validationTime: new Date('2026-12-01T00:00:00.000Z'),
    }),
    {
      status: 'failed',
      reasonCode: 'DOCUMENT_SIGNER_UNTRUSTED',
      pathStatus: 'failed',
      profileStatus: 'unavailable',
      revocationStatus: 'unavailable',
    },
  );
});

test('rejects indefinite-length BER trust-anchor certificates', async () => {
  const { caDer, signer } = await makeChain();
  const count = caDer[1]! & 0x7f;
  const headerLength = (caDer[1]! & 0x80) === 0 ? 2 : 2 + count;
  const ber = Buffer.concat([Buffer.from(caDer.subarray(0, 1)), Buffer.from([0x80]), Buffer.from(caDer.subarray(headerLength)), Buffer.from([0, 0])]);
  const result = await assessPassportSignerCertificationPath({
    signerCertificate: signer,
    trustedCscaCertificates: [new Uint8Array(ber)],
    validationTime: new Date('2026-12-01T00:00:00.000Z'),
  });
  assert.equal(result.status, 'unavailable');
});

test('fails closed when the explicit trust-anchor set is absent or malformed', async () => {
  const { signer } = await makeChain();
  assert.deepEqual(
    await assessPassportSignerCertificationPath({
      signerCertificate: signer,
      trustedCscaCertificates: [],
      validationTime: new Date('2026-12-01T00:00:00.000Z'),
    }),
    {
      status: 'unavailable',
      reasonCode: 'INSUFFICIENT_EVIDENCE',
      pathStatus: 'unavailable',
      profileStatus: 'unavailable',
      revocationStatus: 'unavailable',
    },
  );
  assert.deepEqual(
    await assessPassportSignerCertificationPath({
      signerCertificate: signer,
      trustedCscaCertificates: [new Uint8Array([0x30, 0x01, 0x00])],
      validationTime: new Date('2026-12-01T00:00:00.000Z'),
    }),
    {
      status: 'unavailable',
      reasonCode: 'INSUFFICIENT_EVIDENCE',
      pathStatus: 'unavailable',
      profileStatus: 'unavailable',
      revocationStatus: 'unavailable',
    },
  );
});
