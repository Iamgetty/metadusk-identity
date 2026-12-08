import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { runCloudflareRemoteSigningQualification } from '../scripts/run-cloudflare-remote-signing-qualification.mjs';

function fixture({ wrongPublishedKey = false } = {}) {
  const pair = generateKeyPairSync('ed25519');
  const publishedPair = wrongPublishedKey ? generateKeyPairSync('ed25519') : pair;
  const kid = 'mdi-staging-signing-test';
  const issuer = 'https://identity.example.test';
  const publicJwk = { ...publishedPair.publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'EdDSA' };
  const env = {
    NODE_ENV: 'staging',
    IDENTITY_REMOTE_SIGNING_QUALIFICATION: 'true',
    IDENTITY_ALLOW_CONFORMANCE_SIGNING: 'true',
    IDENTITY_CONFORMANCE_TENANT_ID: 'mdi-conformance-remote',
    IDENTITY_CONFORMANCE_SIGNING_KEY_NAMESPACE: 'mdi-conformance-remote',
    IDENTITY_ISSUER: issuer,
    IDENTITY_SIGNER_URL: 'https://signer.example.test',
    IDENTITY_SIGNER_SHARED_SECRET: 'synthetic-only-shared-secret-with-entropy-123456',
    IDENTITY_SIGNING_PUBLIC_KEYS_JSON: JSON.stringify({
      activeKid: kid,
      keys: [{ kid, publicJwk: { ...pair.publicKey.export({ format: 'jwk' }), kid } }],
    }),
  };
  const fetchImpl = async (input, options = {}) => {
    const url = new URL(input);
    if (url.pathname === '/internal/signing/v1/health') {
      return Response.json({ status: 'ready', activeKid: kid, keyIds: [kid] });
    }
    if (url.pathname === '/internal/signing/v1/sign') {
      const body = JSON.parse(options.body);
      return Response.json({ kid, signature: sign(null, Buffer.from(body.signingInput), pair.privateKey).toString('base64url') });
    }
    if (url.pathname === '/.well-known/openid-configuration') {
      return Response.json({ issuer, jwks_uri: issuer + '/oauth2/jwks' });
    }
    if (url.pathname === '/oauth2/jwks') return Response.json({ keys: [publicJwk] });
    return new Response(null, { status: 404 });
  };
  return { env, fetchImpl };
}

test('remote signing qualification verifies Worker signatures using live DII JWKS metadata', async () => {
  const { env, fetchImpl } = fixture();
  const report = await runCloudflareRemoteSigningQualification({ env, fetchImpl });
  assert.equal(report.passed, true);
  assert.deepEqual(report.checks.map(check => check.id), [
    'staging-only', 'synthetic-namespace', 'https-issuer', 'remote-signer-health',
    'configured-jwks-public-only', 'remote-sign-round-trip', 'discovery-jwks-uri',
    'published-jwks-public-only', 'published-jwks-key-set',
    'published-jwks-signature-verification', 'tampered-signature-rejected',
  ]);
  assert.equal(report.activeKid, 'mdi-staging-signing-test');
});

test('remote signing qualification fails when live JWKS does not match the configured signer key', async () => {
  const { env, fetchImpl } = fixture({ wrongPublishedKey: true });
  const report = await runCloudflareRemoteSigningQualification({ env, fetchImpl });
  assert.equal(report.passed, false);
  assert.equal(report.checks.at(-1).id, 'published-jwks-key-set');
});

test('remote signing qualification refuses non-staging execution and mismatched tenant namespace', async () => {
  const { env, fetchImpl } = fixture();
  const production = await runCloudflareRemoteSigningQualification({ env: { ...env, NODE_ENV: 'production' }, fetchImpl });
  assert.equal(production.passed, false);
  assert.equal(production.checks[0].passed, false);
  const mismatch = await runCloudflareRemoteSigningQualification({
    env: { ...env, IDENTITY_CONFORMANCE_SIGNING_KEY_NAMESPACE: 'mdi-conformance-other' }, fetchImpl,
  });
  assert.equal(mismatch.passed, false);
  assert.equal(mismatch.checks[1].passed, false);
});

test('remote signing qualification suppresses provider errors and never includes token or secret material', async () => {
  const { env } = fixture();
  const report = await runCloudflareRemoteSigningQualification({
    env,
    fetchImpl: async () => { throw new Error('private signer secret and token detail'); },
  });
  const serialized = JSON.stringify(report);
  assert.equal(report.passed, false);
  assert.equal(serialized.includes(env.IDENTITY_SIGNER_SHARED_SECRET), false);
  assert.equal(serialized.includes('private signer secret'), false);
});
