import test from 'node:test';
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import worker from '../cloudflare/metadusk-dii-email-relay.mjs';

const issuer = 'https://dii-aws-oidc.trademate.cfd/aws-email-oidc';
const jwksUrl = issuer + '/jwks';
const tokenUrl = 'https://dii-aws-oidc-token.trademate.cfd/aws-email-oidc/token';
const pair = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
const publicJwk = { ...pair.publicKey.export({ format: 'jwk' }), use: 'sig', alg: 'ES384', kid: 'test-dii-key' };
function relayAssertion(purpose, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'ES384', typ: 'JWT', kid: publicJwk.kid })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: issuer, sub: 'metadusk-dii-identity', aud: 'metadusk-dii-email-relay',
    purpose, iat: now, exp: now + 60, jti: 'test-jti-01234567890123456789', ...overrides,
  })).toString('base64url');
  const input = header + '.' + payload;
  const signer = createSign('SHA384');
  signer.update(input);
  signer.end();
  const signature = signer.sign({ key: pair.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return 'Bearer ' + input + '.' + signature;
}
const env = {
  CF_ACCESS_CLIENT_ID: 'synthetic-access-client-id',
  CF_ACCESS_CLIENT_SECRET: 'synthetic-access-client-secret',
};

test('relay rejects unauthenticated and malformed requests before contacting AWS', async () => {
  const denied = await worker.fetch(new Request('https://relay.example/send', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ to: 'user@example.test', subject: 'Verify', text: 'Test', purpose: 'email_verification' }),
  }), env);
  assert.equal(denied.status, 401);
  const malformed = await worker.fetch(new Request('https://relay.example/send', {
    method: 'POST', headers: { authorization: relayAssertion('email_verification'), 'content-type': 'application/json' },
    body: JSON.stringify({ to: 'not-an-email', subject: 'test', text: 'test', purpose: 'email_verification' }),
  }), env);
  assert.equal(malformed.status, 400);
});

test('relay verifies DII ES384 assertions, exchanges them for temporary AWS credentials and sends SES mail', async t => {
  const calls = [];
  const expiration = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    calls.push({ url: target, options });
    if (target === jwksUrl) return Response.json({ keys: [publicJwk] });
    if (target === tokenUrl) {
      assert.equal(options.headers['CF-Access-Client-Id'], env.CF_ACCESS_CLIENT_ID);
      assert.equal(options.headers['CF-Access-Client-Secret'], env.CF_ACCESS_CLIENT_SECRET);
      return Response.json({ id_token: 'synthetic-web-identity-token', expires_in: 120 });
    }
    if (target.startsWith('https://sts.eu-north-1.amazonaws.com/')) {
      return new Response('<AssumeRoleWithWebIdentityResponse><AssumeRoleWithWebIdentityResult><Credentials>' +
        '<AccessKeyId>ASIA1234567890123456</AccessKeyId><SecretAccessKey>' + 'S'.repeat(40) +
        '</SecretAccessKey><SessionToken>' + 'T'.repeat(160) + '</SessionToken><Expiration>' + expiration +
        '</Expiration></Credentials></AssumeRoleWithWebIdentityResult></AssumeRoleWithWebIdentityResponse>', { status: 200 });
    }
    if (target === 'https://email.eu-north-1.amazonaws.com/v2/email/outbound-emails') {
      assert.match(options.headers.authorization, /Credential=ASIA1234567890123456\//);
      assert.equal(options.headers['x-amz-security-token'], 'T'.repeat(160));
      return Response.json({ MessageId: 'synthetic-ses-message' });
    }
    throw new Error('Unexpected outbound request');
  });
  const response = await worker.fetch(new Request('https://relay.example/send', {
    method: 'POST',
    headers: { authorization: relayAssertion('email_verification'), 'content-type': 'application/json' },
    body: JSON.stringify({ to: 'user@example.test', subject: 'Verify', text: 'Test message', purpose: 'email_verification' }),
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { accepted: true, messageId: 'synthetic-ses-message' });
  assert.equal(calls.filter(call => call.url === jwksUrl).length, 1);
  assert.equal(calls.filter(call => call.url === tokenUrl).length, 1);
  assert.equal(calls.filter(call => call.url.startsWith('https://sts.')).length, 1);
  assert.equal(calls.filter(call => call.url.includes('outbound-emails')).length, 1);
});

test('relay rejects a signed assertion with the wrong purpose or audience', async () => {
  const wrongPurpose = await worker.fetch(new Request('https://relay.example/send', {
    method: 'POST',
    headers: { authorization: relayAssertion('password_reset'), 'content-type': 'application/json' },
    body: JSON.stringify({ to: 'user@example.test', subject: 'Verify', text: 'Test', purpose: 'email_verification' }),
  }), env);
  assert.equal(wrongPurpose.status, 401);
  const wrongAudience = await worker.fetch(new Request('https://relay.example/send', {
    method: 'POST',
    headers: { authorization: relayAssertion('email_verification', { aud: 'another-service' }), 'content-type': 'application/json' },
    body: JSON.stringify({ to: 'user@example.test', subject: 'Verify', text: 'Test', purpose: 'email_verification' }),
  }), env);
  assert.equal(wrongAudience.status, 401);
});

test('relay STS health validates a DII assertion and obtains temporary AWS credentials without sending email', async t => {
  const calls = [];
  const expiration = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    calls.push(target);
    if (target === jwksUrl) return Response.json({ keys: [publicJwk] });
    if (target === tokenUrl) return Response.json({ id_token: 'synthetic-web-identity-token', expires_in: 120 });
    if (target.startsWith('https://sts.eu-north-1.amazonaws.com/')) {
      return new Response('<AssumeRoleWithWebIdentityResponse><AssumeRoleWithWebIdentityResult><Credentials>' +
        '<AccessKeyId>ASIA1234567890123456</AccessKeyId><SecretAccessKey>' + 'S'.repeat(40) +
        '</SecretAccessKey><SessionToken>' + 'T'.repeat(160) + '</SessionToken><Expiration>' + expiration +
        '</Expiration></Credentials></AssumeRoleWithWebIdentityResult></AssumeRoleWithWebIdentityResponse>', { status: 200 });
    }
    throw new Error('Unexpected outbound request');
  });
  const response = await worker.fetch(new Request('https://relay.example/health/sts', {
    headers: { authorization: relayAssertion('aws_sts_check') },
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: true, awsStsAssumeRole: true });
  assert.equal(calls.filter(url => url === tokenUrl).length, 1);
  assert.equal(calls.filter(url => url.startsWith('https://sts.')).length, 1);
});

test('relay health confirms public DII signing keys and Access credentials without exposing them', async t => {
  const response = await worker.fetch(new Request('https://relay.example/health'), env);
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.configured, true);
  assert.equal(health.jwksAvailable, true);
  assert.equal(health.accessConfigured, true);
  assert.equal(health.keyCount, 1);
  assert.equal(health.jwksUrl, jwksUrl);
});
