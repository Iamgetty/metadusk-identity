import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, sign } from 'node:crypto';
import { runSigningKeyProviderConformance } from '../src/signing-key-provider-conformance.mjs';
import { ManagedEd25519SigningKeyStore, SIGNING_KEY_PROVIDER_CONTRACT_VERSION } from '../src/managed-signing-key-store.mjs';

function providerFixture({ healthCheck = true, rotate = true } = {}) {
  const makeKey = kid => {
    const pair = generateKeyPairSync('ed25519');
    return {
      kid,
      publicJwk: { ...pair.publicKey.export({ format: 'jwk' }), use: 'sig', alg: 'EdDSA' },
      privateKey: pair.privateKey,
    };
  };
  let active = makeKey('test-key-1');
  const previous = [];
  const provider = {
    contractVersion: SIGNING_KEY_PROVIDER_CONTRACT_VERSION,
    getActiveKey() { return { kid: active.kid, publicJwk: active.publicJwk }; },
    getPublicKeys() { return [active, ...previous].map(({ kid, publicJwk }) => ({ kid, publicJwk })); },
    async sign({ kid, signingInput }) {
      const key = [active, ...previous].find(item => item.kid === kid);
      if (!key) throw new Error('unknown test key');
      return sign(null, Buffer.from(signingInput), key.privateKey).toString('base64url');
    },
    ...(healthCheck ? { async healthCheck() { return true; } } : {}),
    ...(rotate ? { async rotate() {
      previous.unshift(active);
      active = makeKey('test-key-' + (previous.length + 1));
      return { kid: active.kid, publicJwk: active.publicJwk };
    } } : {}),
  };
  return { provider, makeKey };
}

test('signing provider conformance verifies public keys, signatures, tamper rejection and rotation overlap', async () => {
  const { provider } = providerFixture();
  const report = await runSigningKeyProviderConformance({
    provider, allowTestSigning: true, allowTestRotation: true, requireHealthCheck: true, requireRotation: true,
  });
  assert.equal(report.passed, true, JSON.stringify(report.checks.filter(check => !check.passed)));
  assert.equal(report.contractVersion, '1.0.0');
  for (const id of ['public-key-set', 'provider-health', 'sign-and-verify', 'signature-tamper-rejection', 'unknown-key-rejection', 'wrong-algorithm-rejection', 'signing-provider-outage-fails-closed', 'malformed-signature-rejected', 'key-rotation-overlap']) {
    assert.equal(report.checks.find(check => check.id === id)?.passed, true, id);
  }
  assert.equal(JSON.stringify(report).includes('test-key-1'), false);
  assert.equal(JSON.stringify(report).includes('privateKey'), false);
});

test('managed signing-key store closes its underlying provider', async () => {
  const { provider } = providerFixture();
  let closed = 0;
  provider.close = async () => { closed += 1; };
  const store = new ManagedEd25519SigningKeyStore(provider);
  await store.close();
  assert.equal(closed, 1);
});

test('signing provider conformance refuses writes without explicit signing authorization', async () => {
  const { provider } = providerFixture();
  const report = await runSigningKeyProviderConformance({ provider });
  assert.equal(report.passed, false);
  assert.equal(report.checks[0].id, 'test-signing-authorization');
});

test('signing provider conformance requires health and rotation qualification by default', async () => {
  const { provider } = providerFixture({ healthCheck: false, rotate: false });
  const report = await runSigningKeyProviderConformance({
    provider, allowTestSigning: true, allowTestRotation: true,
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find(check => check.id === 'provider-health')?.passed, false);
  assert.equal(report.checks.find(check => check.id === 'key-rotation-overlap')?.passed, false);
});

test('signing provider conformance rejects malformed or private key metadata', async () => {
  const { provider } = providerFixture();
  const active = provider.getActiveKey();
  provider.getActiveKey = () => ({ ...active, publicJwk: { ...active.publicJwk, d: 'private-material' } });
  const report = await runSigningKeyProviderConformance({ provider, allowTestSigning: true });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find(check => check.id === 'provider-contract')?.passed, false);
  assert.equal(JSON.stringify(report).includes('private-material'), false);
});


test('signing conformance CLI is staging-only and requires explicit key-write authorization', () => {
  const scriptPath = fileURLToPath(new URL('../scripts/run-signing-key-conformance.mjs', import.meta.url));
  const deniedProduction = spawnSync(process.execPath, [scriptPath], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      IDENTITY_ALLOW_CONFORMANCE_SIGNING: 'true',
      IDENTITY_ALLOW_CONFORMANCE_ROTATION: 'true',
    },
    encoding: 'utf8',
  });
  assert.equal(deniedProduction.status, 1);
  assert.equal(deniedProduction.stderr.includes('Signing-key provider conformance failed.'), true);
  const deniedNoModule = spawnSync(process.execPath, [scriptPath], {
    env: {
      ...process.env,
      NODE_ENV: 'staging',
      IDENTITY_ALLOW_CONFORMANCE_SIGNING: 'true',
      IDENTITY_ALLOW_CONFORMANCE_ROTATION: 'false',
    },
    encoding: 'utf8',
  });
  assert.equal(deniedNoModule.status, 1);
  assert.equal(deniedNoModule.stderr.includes('Signing-key provider conformance failed.'), true);
});
