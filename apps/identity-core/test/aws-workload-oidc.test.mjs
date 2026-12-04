import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAwsWorkloadOidc } from '../src/aws-workload-oidc.mjs';

test('AWS workload OIDC publishes ES384 JWKS and issues narrowly scoped short-lived tokens', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-aws-oidc-'));
  chmodSync(directory, 0o700);
  const keyPath = join(directory, 'signing-key.pem');
  const secretPath = join(directory, 'client-secret');
  const secret = 'A'.repeat(64);
  try {
    const pair = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
    writeFileSync(keyPath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o400 });
    writeFileSync(secretPath, secret, { mode: 0o400 });
    const issuer = 'https://dii-aws-oidc.staging.trademate.cfd/aws-email-oidc';
    const service = createAwsWorkloadOidc({
      env: {
        IDENTITY_AWS_WORKLOAD_ISSUER: issuer,
        IDENTITY_AWS_WORKLOAD_SIGNING_PRIVATE_KEY_FILE: keyPath,
        IDENTITY_AWS_WORKLOAD_CLIENT_SECRET_FILE: secretPath,
      },
      clock: () => 1796400000,
    });
    const metadata = service.metadata();
    assert.equal(metadata.issuer, issuer);
    assert.equal(metadata.jwks_uri, issuer + '/jwks');
    assert.deepEqual(metadata.id_token_signing_alg_values_supported, ['ES384']);
    const jwk = service.jwks().keys[0];
    assert.equal(jwk.alg, 'ES384');
    assert.equal(jwk.crv, 'P-384');

    const token = service.issueToken('Bearer ' + secret).access_token;
    const [header, payload, signature] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url').toString('utf8')), {
      alg: 'ES384', typ: 'JWT', kid: jwk.kid,
    });
    assert.equal(claims.iss, issuer);
    assert.equal(claims.sub, 'metadusk-dii-email-relay');
    assert.equal(claims.aud, 'sts.amazonaws.com');
    assert.equal(claims.exp - claims.iat, 120);
    assert.equal(verify('sha384', Buffer.from(header + '.' + payload), {
      key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363',
    }, Buffer.from(signature, 'base64url')), true);
    assert.throws(() => service.issueToken('Bearer ' + 'B'.repeat(64)), /authentication failed/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('AWS workload OIDC refuses non-HTTPS issuers and unsafe key files', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-aws-oidc-'));
  chmodSync(directory, 0o700);
  try {
    const pair = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
    const keyPath = join(directory, 'signing-key.pem');
    const secretPath = join(directory, 'client-secret');
    writeFileSync(keyPath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o400 });
    writeFileSync(secretPath, 'A'.repeat(64), { mode: 0o400 });
    assert.throws(() => createAwsWorkloadOidc({
      env: {
        IDENTITY_AWS_WORKLOAD_ISSUER: 'http://issuer.example/aws-email-oidc',
        IDENTITY_AWS_WORKLOAD_SIGNING_PRIVATE_KEY_FILE: keyPath,
        IDENTITY_AWS_WORKLOAD_CLIENT_SECRET_FILE: secretPath,
      },
    }), /HTTPS/);
    chmodSync(keyPath, 0o644);
    assert.throws(() => createAwsWorkloadOidc({
      env: {
        IDENTITY_AWS_WORKLOAD_ISSUER: 'https://issuer.example/aws-email-oidc',
        IDENTITY_AWS_WORKLOAD_SIGNING_PRIVATE_KEY_FILE: keyPath,
        IDENTITY_AWS_WORKLOAD_CLIENT_SECRET_FILE: secretPath,
      },
    }), /owner-only/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
