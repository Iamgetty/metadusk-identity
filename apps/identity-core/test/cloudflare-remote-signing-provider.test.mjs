import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createCloudflareRemoteSigningKeyProvider } from '../src/cloudflare-remote-signing-provider.mjs';
import { ManagedEd25519SigningKeyStore } from '../src/managed-signing-key-store.mjs';

function fixture() {
  const pair = generateKeyPairSync('ed25519');
  const publicJwk = pair.publicKey.export({ format: 'jwk' });
  const kid = 'mdi-cloudflare-signer-test';
  const env = {
    IDENTITY_SIGNER_URL: 'https://metadusk-identity.example.workers.dev',
    IDENTITY_SIGNER_SHARED_SECRET: 'synthetic-only-shared-secret-with-entropy-123456',
    IDENTITY_SIGNING_PUBLIC_KEYS_JSON: JSON.stringify({
      activeKid: kid,
      keys: [{ kid, publicJwk: { ...publicJwk, kid } }],
    }),
  };
  const fetchImpl = async (url, options) => {
    const path = new URL(url).pathname;
    assert.equal(options.headers['x-mdi-signer-authorization'], env.IDENTITY_SIGNER_SHARED_SECRET);
    if (path === '/internal/signing/v1/health') {
      return new Response(JSON.stringify({ status: 'ready', activeKid: kid, keyIds: [kid] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const body = JSON.parse(options.body);
    return new Response(JSON.stringify({
      kid,
      signature: sign(null, Buffer.from(body.signingInput), pair.privateKey).toString('base64url'),
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { env, kid, pair, fetchImpl };
}

test('remote signer exposes only configured public keys and signs claims through Worker', async () => {
  const { env, kid, fetchImpl } = fixture();
  const provider = createCloudflareRemoteSigningKeyProvider({ env, fetchImpl });
  const store = new ManagedEd25519SigningKeyStore(provider);
  assert.equal(provider.getActiveKey().kid, kid);
  assert.equal(provider.getPublicKeys().length, 1);
  assert.equal(await provider.healthCheck(), true);
  const token = await store.signClaims({ sub: 'synthetic-identity', aud: 'synthetic-api' });
  assert.equal(store.verifyToken(token).sub, 'synthetic-identity');
  assert.equal(store.jwks().keys[0].kid, kid);
});

test('remote signer rejects mismatched active key, incomplete public set and unsafe URL', () => {
  const { env } = fixture();
  assert.throws(() => createCloudflareRemoteSigningKeyProvider({
    env: { ...env, IDENTITY_SIGNER_URL: 'http://metadusk-identity.example.workers.dev' },
  }), /HTTPS URL/);
  const config = JSON.parse(env.IDENTITY_SIGNING_PUBLIC_KEYS_JSON);
  config.activeKid = 'missing-key';
  assert.throws(() => createCloudflareRemoteSigningKeyProvider({
    env: { ...env, IDENTITY_SIGNING_PUBLIC_KEYS_JSON: JSON.stringify(config) },
  }), /active signing key/i);
  assert.throws(() => createCloudflareRemoteSigningKeyProvider({
    env: { ...env, IDENTITY_SIGNER_SHARED_SECRET: 'short' },
  }), /32-character minimum/);
});

test('remote signer health check fails closed on key-set mismatch or network failure', async () => {
  const { env, fetchImpl } = fixture();
  const mismatch = createCloudflareRemoteSigningKeyProvider({
    env,
    fetchImpl: async () => new Response(JSON.stringify({ status: 'ready', activeKid: 'other', keyIds: ['other'] }), { status: 200, headers: { 'content-type': 'application/json' } }),
  });
  assert.equal(await mismatch.healthCheck(), false);
  const unavailable = createCloudflareRemoteSigningKeyProvider({
    env,
    fetchImpl: async () => { throw new Error('private network detail'); },
  });
  assert.equal(await unavailable.healthCheck(), false);
});

test('remote signer does not send private key material to Identity or leak signer errors', async () => {
  const { env } = fixture();
  const provider = createCloudflareRemoteSigningKeyProvider({
    env,
    fetchImpl: async (_url, options) => {
      assert.equal(options.body.includes('"d"'), false);
      assert.equal(options.body.includes('private'), false);
      throw new Error('secret endpoint and credential detail');
    },
  });
  await assert.rejects(provider.sign({ kid: 'mdi-cloudflare-signer-test', signingInput: 'a'.repeat(30) + '.' + 'b'.repeat(30) }), /unavailable/);
});


test('remote signer rejects a well-formed Ed25519 signature from the wrong private key', async () => {
  const { env, kid } = fixture();
  const attacker = generateKeyPairSync('ed25519');
  const provider = createCloudflareRemoteSigningKeyProvider({
    env,
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      const signature = sign(null, Buffer.from(body.signingInput), attacker.privateKey).toString('base64url');
      return new Response(JSON.stringify({ kid, signature }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  await assert.rejects(
    provider.sign({ kid, signingInput: 'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzeW50aGV0aWMifQ' }),
    /cryptographically invalid signature/,
  );
});

test('remote signer bounds and validates untrusted Worker response bodies', async () => {
  const { env, kid } = fixture();
  const oversized = createCloudflareRemoteSigningKeyProvider({
    env,
    fetchImpl: async () => new Response(' '.repeat(5000), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
  });
  await assert.rejects(
    oversized.sign({ kid, signingInput: 'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzeW50aGV0aWMifQ' }),
    /invalid response/,
  );
  assert.equal(await oversized.healthCheck(), false);

  const wrongContentType = createCloudflareRemoteSigningKeyProvider({
    env,
    fetchImpl: async () => new Response(JSON.stringify({ status: 'ready', activeKid: kid, keyIds: [kid] }), {
      status: 200, headers: { 'content-type': 'text/plain' },
    }),
  });
  assert.equal(await wrongContentType.healthCheck(), false);

  let rejectedBodyCancelled = false;
  const rejectedContentType = createCloudflareRemoteSigningKeyProvider({
    env,
    fetchImpl: async () => new Response(new ReadableStream({
      cancel() { rejectedBodyCancelled = true; },
    }), { status: 200, headers: { 'content-type': 'text/plain' } }),
  });
  assert.equal(await rejectedContentType.healthCheck(), false);
  assert.equal(rejectedBodyCancelled, true);

  for (const invalidLength of ['unknown', '-1', '4097']) {
    const invalidLengthProvider = createCloudflareRemoteSigningKeyProvider({
      env,
      fetchImpl: async () => new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json', 'content-length': invalidLength },
      }),
    });
    assert.equal(await invalidLengthProvider.healthCheck(), false);
  }

  let streamCancelled = false;
  const interruptedStream = createCloudflareRemoteSigningKeyProvider({
    env,
    fetchImpl: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{'));
        controller.error(new Error('private stream detail'));
      },
      cancel() { streamCancelled = true; },
    }), { status: 200, headers: { 'content-type': 'application/json' } }),
  });
  assert.equal(await interruptedStream.healthCheck(), false);
  assert.equal(streamCancelled, false);
});
