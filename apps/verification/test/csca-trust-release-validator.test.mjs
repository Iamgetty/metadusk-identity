import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { validateCscaTrustRelease, validateAndAdvanceCscaTrustRelease } from '../dist/csca-trust-release-validator.js';

const now = new Date('2026-12-01T12:00:00.000Z');
const { publicKey, privateKey } = generateKeyPairSync('ed25519');

async function makeCertificate(isCa = true, extensionOptions = {}, subjectCountry = 'NG') {
  const keys = await import('node:crypto').then(({ webcrypto }) => webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256' },
    true, ['sign','verify']));
  const cert = new pkijs.Certificate();
  cert.version = 2;
  cert.serialNumber = new asn1js.Integer({ value: 10 });
  cert.subject.typesAndValues.push(new pkijs.AttributeTypeAndValue({ type:'2.5.4.3', value:new asn1js.Utf8String({value:'Test CSCA'}) }));
  cert.subject.typesAndValues.push(new pkijs.AttributeTypeAndValue({ type:'2.5.4.6', value:new asn1js.PrintableString({value:subjectCountry}) }));
  cert.issuer = cert.subject;
  cert.notBefore.value = new Date('2026-01-01T00:00:00Z');
  cert.notAfter.value = new Date('2030-01-01T00:00:00Z');
  await cert.subjectPublicKeyInfo.importKey(keys.publicKey);
  if (isCa) {
    const bc = new pkijs.BasicConstraints({ cA:true });
    const kuBytes = extensionOptions.keyUsageBytes ?? [0x04];
    const ku = new asn1js.BitString({ valueHex:Uint8Array.from(kuBytes).buffer, unusedBits:5 });
    cert.extensions = [
      ...(extensionOptions.includeBasicConstraints === false ? [] : [
        new pkijs.Extension({extnID:'2.5.29.19',critical:extensionOptions.basicConstraintsCritical !== false,extnValue:bc.toSchema().toBER(false),parsedValue:bc}),
        ...(extensionOptions.duplicateBasicConstraints ? [new pkijs.Extension({extnID:'2.5.29.19',critical:true,extnValue:bc.toSchema().toBER(false),parsedValue:bc})] : []),
      ]),
      ...(extensionOptions.includeKeyUsage === false ? [] : [
        new pkijs.Extension({extnID:'2.5.29.15',critical:extensionOptions.keyUsageCritical !== false,extnValue:ku.toBER(false),parsedValue:ku}),
        ...(extensionOptions.duplicateKeyUsage ? [new pkijs.Extension({extnID:'2.5.29.15',critical:true,extnValue:ku.toBER(false),parsedValue:ku})] : []),
      ]),
    ];
  }
  await cert.sign(keys.privateKey,'SHA-256');
  return new Uint8Array(cert.toSchema().toBER(false));
}

function makeEnvelope(anchors, patch = {}) {
  const payload = {
    format:'metadusk-csca-trust-release-v1',
    releaseId:'release-001',
    sequence:3,
    createdAt:'2026-12-01T11:00:00Z',
    effectiveFrom:'2026-12-01T11:30:00Z',
    expiresAt:'2027-12-01T00:00:00Z',
    issuer:'test-maintainer',
    anchors,
    ...patch,
  };
  const payloadBytes = Buffer.from(JSON.stringify(payload));
  return { payload, envelope:{payloadBase64:payloadBytes.toString('base64'),signatureBase64:sign(null,payloadBytes,privateKey).toString('base64')} };
}

async function anchor(country='NG', isCa=true, extensionOptions={}) {
  const der = await makeCertificate(isCa, extensionOptions, extensionOptions.subjectCountry ?? country);
  return {
    countryCode:country,
    certificateBase64:Buffer.from(der).toString('base64'),
    sha256Fingerprint:createHash('sha256').update(der).digest('hex'),
    sourceReference:'source:test-bundle',
    acquiredAt:'2026-11-30T00:00:00Z',
    effectiveFrom:'2026-12-01T00:00:00Z',
    expiresAt:'2027-12-01T00:00:00Z',
  };
}

function validate(envelope, overrides={}) {
  return validateCscaTrustRelease({envelope,releaseSigningPublicKey:publicKey,highestAcceptedSequence:2,countryCode:'NG',validationTime:now,...overrides});
}

test('accepts valid signed release and yields scoped decoded CA anchor', async()=>{
  const a=await anchor(); const {envelope}=makeEnvelope([a]);
  const result=validate(envelope);
  assert.equal(result.status,'passed'); if(result.status==='passed') assert.equal(result.release.anchors.length,1);
});
test('rejects signature altered after signing', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a]); envelope.signatureBase64=Buffer.alloc(64,1).toString('base64'); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects tampered signed payload', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a]); const p=Buffer.from(envelope.payloadBase64,'base64'); p[p.length-1]^=1; envelope.payloadBase64=p.toString('base64'); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects sequence rollback', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a],{sequence:2}); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects expired release', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a],{expiresAt:'2026-11-30T00:00:00Z'}); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects release not yet effective', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a],{effectiveFrom:'2026-12-02T00:00:00Z'}); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects anchor for wrong country scope', async()=>{ const a=await anchor('US'); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects a CSCA certificate whose subject country conflicts with the signed release scope', async()=>{ const a=await anchor('NG',true,{subjectCountry:'US'}); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects fingerprint mismatch', async()=>{ const a=await anchor(); a.sha256Fingerprint='0'.repeat(64); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects duplicate anchor fingerprints', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a,{...a}]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects non-CA certificate anchor', async()=>{ const a=await anchor('NG',false); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });

test('rejects envelope with unexpected keys', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a]); envelope.extra='x'; assert.equal(validate(envelope).status,'unavailable'); });
test('rejects non-canonical base64 payload and signature encodings', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a]); envelope.payloadBase64 += '='; assert.equal(validate(envelope).status,'unavailable'); const second=makeEnvelope([a]).envelope; second.signatureBase64 += '='; assert.equal(validate(second).status,'unavailable'); });
test('rejects release acquired in future relative to release creation', async()=>{ const a=await anchor(); a.acquiredAt='2026-12-01T11:30:00Z'; const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects CA certificate with BasicConstraints but no KeyUsage', async()=>{ const a=await anchor('NG',true,{includeKeyUsage:false}); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects CA certificate with non-critical KeyUsage', async()=>{ const a=await anchor('NG',true,{keyUsageCritical:false}); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects CA certificate with non-critical BasicConstraints', async()=>{ const a=await anchor('NG',true,{basicConstraintsCritical:false}); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects duplicate JSON keys while all other release fields are valid', async()=>{ const a=await anchor(); const {payload}=makeEnvelope([a]); const serialized=JSON.stringify(payload).replace('"format":"metadusk-csca-trust-release-v1","releaseId"','"format":"metadusk-csca-trust-release-v1","format":"metadusk-csca-trust-release-v1","releaseId"'); const bytes=Buffer.from(serialized); const envelope={payloadBase64:bytes.toString('base64'),signatureBase64:sign(null,bytes,privateKey).toString('base64')}; assert.equal(validate(envelope).status,'unavailable'); });

test('rejects whitespace-altered signed JSON serialization', async()=>{ const a=await anchor(); const {payload}=makeEnvelope([a]); const bytes=Buffer.from(' '+JSON.stringify(payload)); const envelope={payloadBase64:bytes.toString('base64'),signatureBase64:sign(null,bytes,privateKey).toString('base64')}; assert.equal(validate(envelope).status,'unavailable'); });
test('rejects DER certificate bytes with trailing data even when fingerprint matches', async()=>{ const a=await anchor(); const der=Buffer.concat([Buffer.from(a.certificateBase64,'base64'),Buffer.from([0])]); a.certificateBase64=der.toString('base64'); a.sha256Fingerprint=createHash('sha256').update(der).digest('hex'); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects indefinite-length BER certificate framing even when fingerprint matches', async()=>{ const a=await anchor(); const der=Buffer.from(a.certificateBase64,'base64'); const count=der[1]&0x7f; const headerLength=(der[1]&0x80)===0?2:2+count; const ber=Buffer.concat([der.subarray(0,1),Buffer.from([0x80]),der.subarray(headerLength),Buffer.from([0,0])]); a.certificateBase64=ber.toString('base64'); a.sha256Fingerprint=createHash('sha256').update(ber).digest('hex'); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects non-minimal long-form certificate lengths even when fingerprint matches', async()=>{ const a=await anchor(); const der=Buffer.from(a.certificateBase64,'base64'); const count=der[1]&0x7f; assert.ok((der[1]&0x80)!==0&&count<4); const headerLength=2+count; const ber=Buffer.concat([der.subarray(0,1),Buffer.from([0x80|(count+1),0]),der.subarray(2,headerLength),der.subarray(headerLength)]); a.certificateBase64=ber.toString('base64'); a.sha256Fingerprint=createHash('sha256').update(ber).digest('hex'); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });

test('rejects expired anchor independently of release expiry', async()=>{ const a=await anchor(); a.expiresAt='2026-12-01T11:59:59Z'; const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects anchor effective date later than validation time', async()=>{ const a=await anchor(); a.effectiveFrom='2026-12-02T00:00:00Z'; const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects impossible calendar timestamps', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a],{createdAt:'2026-02-30T11:00:00Z'}); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects unsafe sequence values', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a],{sequence:Number.MAX_SAFE_INTEGER+1}); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects negative anti-rollback high-water mark', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope,{highestAcceptedSequence:-1}).status,'unavailable'); });
test('rejects invalid requested country code', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope,{countryCode:'nga'}).status,'unavailable'); });
test('rejects empty issuer identifier', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a],{issuer:''}); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects malformed DER anchor', async()=>{ const a=await anchor(); a.certificateBase64=Buffer.from([0x30,0x01,0x00]).toString('base64'); a.sha256Fingerprint=createHash('sha256').update(Buffer.from(a.certificateBase64,'base64')).digest('hex'); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });


test('rejects CA certificate without BasicConstraints', async()=>{ const a=await anchor('NG',true,{includeBasicConstraints:false}); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects CA certificate with duplicate BasicConstraints extensions', async()=>{ const a=await anchor('NG',true,{duplicateBasicConstraints:true}); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects CA certificate with duplicate KeyUsage extensions', async()=>{ const a=await anchor('NG',true,{duplicateKeyUsage:true}); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects CA certificate whose KeyUsage omits keyCertSign', async()=>{ const a=await anchor('NG',true,{keyUsageBytes:[0x80]}); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects anchor acquired after release creation', async()=>{ const a=await anchor(); a.acquiredAt='2026-12-01T11:00:01Z'; const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects anchor expiry not later than its effective date', async()=>{ const a=await anchor(); a.effectiveFrom='2026-12-01T00:00:00Z'; a.expiresAt='2026-12-01T00:00:00Z'; const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects release created in the future', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a],{createdAt:'2026-12-01T12:00:01Z'}); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects release signed by an unconfigured public key', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a]); const other=generateKeyPairSync('ed25519'); assert.equal(validate(envelope,{releaseSigningPublicKey:other.publicKey}).status,'unavailable'); });
test('rejects malformed signature length', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a]); envelope.signatureBase64=Buffer.alloc(63,1).toString('base64'); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects anchor record with malformed timestamp precision', async()=>{ const a=await anchor(); a.acquiredAt='2026-11-30T00:00:00.1234Z'; const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });


test('rejects oversized certificate Base64 before DER parsing', async()=>{ const a=await anchor(); const oversized=Buffer.alloc(1024*1024+1,0x41); a.certificateBase64=oversized.toString('base64'); a.sha256Fingerprint=createHash('sha256').update(oversized).digest('hex'); const {envelope}=makeEnvelope([a]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects a release mixing country scopes', async()=>{ const a=await anchor('NG'); const b=await anchor('US'); const {envelope}=makeEnvelope([a,b]); assert.equal(validate(envelope).status,'unavailable'); });
test('rejects release sequence zero at initial high-water mark zero', async()=>{ const a=await anchor(); const {envelope}=makeEnvelope([a],{sequence:0}); assert.equal(validate(envelope,{highestAcceptedSequence:0}).status,'unavailable'); });

test('rejects signed payload containing invalid UTF-8', async()=>{ const bytes=Buffer.from([0xff,0xfe,0x7b,0x7d]); const envelope={payloadBase64:bytes.toString('base64'),signatureBase64:sign(null,bytes,privateKey).toString('base64')}; assert.equal(validate(envelope).status,'unavailable'); });

test('durable trust sequence advances atomically and rejects replay', async () => {
  const a = await anchor();
  const { envelope } = makeEnvelope([a]);
  let highest = 2;
  const sequenceStore = {
    async getHighestAcceptedSequence(countryCode) {
      assert.equal(countryCode, 'NG');
      return highest;
    },
    async compareAndSetHighestAcceptedSequence(countryCode, expected, next) {
      assert.equal(countryCode, 'NG');
      if (highest !== expected) return false;
      highest = next;
      return true;
    },
  };
  const accepted = await validateAndAdvanceCscaTrustRelease({
    envelope, releaseSigningPublicKey: publicKey, countryCode: 'NG',
    validationTime: now, sequenceStore,
  });
  assert.equal(accepted.status, 'passed');
  assert.equal(highest, 3);
  const replay = await validateAndAdvanceCscaTrustRelease({
    envelope, releaseSigningPublicKey: publicKey, countryCode: 'NG',
    validationTime: now, sequenceStore,
  });
  assert.equal(replay.status, 'unavailable');
  assert.equal(highest, 3);
});

test('trust release is not accepted when durable anti-rollback compare-and-set loses a race', async () => {
  const a = await anchor();
  const { envelope } = makeEnvelope([a]);
  const sequenceStore = {
    async getHighestAcceptedSequence() { return 2; },
    async compareAndSetHighestAcceptedSequence() { return false; },
  };
  const result = await validateAndAdvanceCscaTrustRelease({
    envelope, releaseSigningPublicKey: publicKey, countryCode: 'NG',
    validationTime: now, sequenceStore,
  });
  assert.equal(result.status, 'unavailable');
});
