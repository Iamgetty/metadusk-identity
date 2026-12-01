import test from 'node:test';
import assert from 'node:assert/strict';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { assessPassportDocumentSignerProfile } from '../dist/passport-document-signer-profile.js';

function addCountry(name, country) {
  name.typesAndValues.push(new pkijs.AttributeTypeAndValue({
    type: '2.5.4.6',
    value: new asn1js.PrintableString({ value: country }),
  }));
}

function makeDsc({ issuerCountry = 'NG', subjectCountry = 'NG', keyUsage = [0x80], critical = true, basicConstraints = false, extendedKeyUsage = false } = {}) {
  const certificate = new pkijs.Certificate();
  addCountry(certificate.issuer, issuerCountry);
  addCountry(certificate.subject, subjectCountry);
  certificate.extensions = [];
  if (keyUsage !== null) {
    const bits = new asn1js.BitString({ valueHex: Uint8Array.from(keyUsage).buffer });
    certificate.extensions.push(new pkijs.Extension({
      extnID: '2.5.29.15',
      critical,
      extnValue: bits.toBER(false),
      parsedValue: bits,
    }));
  }
  if (basicConstraints) {
    const constraints = new pkijs.BasicConstraints({ cA: false });
    certificate.extensions.push(new pkijs.Extension({
      extnID: '2.5.29.19',
      critical: true,
      extnValue: constraints.toSchema().toBER(false),
      parsedValue: constraints,
    }));
  }
  if (extendedKeyUsage) {
    const usage = new pkijs.ExtKeyUsage({ keyPurposes: ['1.3.6.1.5.5.7.3.1'] });
    certificate.extensions.push(new pkijs.Extension({
      extnID: '2.5.29.37',
      critical: false,
      extnValue: usage.toSchema().toBER(false),
      parsedValue: usage,
    }));
  }
  return certificate;
}

test('accepts the supported core profile: critical digitalSignature-only usage and matching country names', () => {
  assert.deepEqual(assessPassportDocumentSignerProfile(makeDsc()), {
    status: 'passed',
    reasonCode: 'DOCUMENT_SIGNER_PROFILE_CORE_VALID',
  });
});

test('rejects missing/non-critical key usage and CA signing permissions', () => {
  for (const certificate of [
    makeDsc({ keyUsage: null }),
    makeDsc({ critical: false }),
    makeDsc({ keyUsage: [0x84] }), // digitalSignature + keyCertSign
    makeDsc({ keyUsage: [0x82] }), // digitalSignature + cRLSign
    makeDsc({ basicConstraints: true }),
    makeDsc({ extendedKeyUsage: true }),
  ]) {
    assert.deepEqual(assessPassportDocumentSignerProfile(certificate), {
      status: 'failed',
      reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID',
    });
  }
});

test('rejects issuer and subject country mismatch', () => {
  assert.deepEqual(
    assessPassportDocumentSignerProfile(makeDsc({ issuerCountry: 'NG', subjectCountry: 'GH' })),
    { status: 'failed', reasonCode: 'DOCUMENT_SIGNER_PROFILE_INVALID' },
  );
});

test('returns unavailable when country identity cannot be established', () => {
  const certificate = makeDsc();
  certificate.subject.typesAndValues = [];
  assert.deepEqual(assessPassportDocumentSignerProfile(certificate), {
    status: 'unavailable',
    reasonCode: 'DOCUMENT_SIGNER_PROFILE_UNAVAILABLE',
  });
});
