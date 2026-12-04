import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { createSigningKeyProvider } from '../deploy/staging/signing-key-provider.mjs';

test('staging signing provider signs with a protected Ed25519 key and publishes only public metadata', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-staging-key-'));
  const path = join(directory, 'key.pem');
  try {
    const { privateKey } = generateKeyPairSync('ed25519');
    writeFileSync(path, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    chmodSync(path, 0o600);
    const provider = createSigningKeyProvider({ env: { IDENTITY_STAGING_SIGNING_PRIVATE_KEY_FILE: path } });
    const active = provider.getActiveKey();
    assert.equal(provider.contractVersion, '1.0.0');
    assert.match(active.kid, /^stg-[a-f0-9]{24}$/);
    assert.equal('d' in active.publicJwk, false);
    assert.deepEqual(provider.getPublicKeys(), [active]);
    const signature = await provider.sign({ kid: active.kid, signingInput: 'header.payload' });
    assert.match(signature, /^[A-Za-z0-9_-]{86}$/);
    assert.equal(await provider.healthCheck(), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('staging signing provider rejects group/world-readable key files', () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-staging-key-'));
  const path = join(directory, 'key.pem');
  try {
    const { privateKey } = generateKeyPairSync('ed25519');
    writeFileSync(path, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o644 });
    chmodSync(path, 0o644);
    assert.throws(() => createSigningKeyProvider({
      env: { IDENTITY_STAGING_SIGNING_PRIVATE_KEY_FILE: path },
    }), /owner-only permissions/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
