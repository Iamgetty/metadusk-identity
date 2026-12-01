import test from 'node:test';
import assert from 'node:assert/strict';
import { Ed25519SigningKeyStore } from '../src/oauth-signing-keys.mjs';

test('in-memory Ed25519 store signs and verifies claims while publishing public keys only', () => {
  const store = new Ed25519SigningKeyStore();
  const token = store.signClaims({ sub: 'synthetic-subject', aud: 'synthetic-api', exp: 1_900_000_000 });
  assert.deepEqual(store.verifyToken(token), {
    sub: 'synthetic-subject',
    aud: 'synthetic-api',
    exp: 1_900_000_000,
  });
  const jwks = store.jwks();
  assert.equal(jwks.keys.length, 1);
  assert.equal(jwks.keys[0].alg, 'EdDSA');
  assert.equal(jwks.keys[0].d, undefined);
});

test('rotation retains previous public keys so already-issued tokens remain verifiable', () => {
  const store = new Ed25519SigningKeyStore({ retainPrevious: 1 });
  const before = store.signClaims({ sub: 'before-rotation' });
  store.rotate();
  const after = store.signClaims({ sub: 'after-rotation' });
  assert.equal(store.verifyToken(before)?.sub, 'before-rotation');
  assert.equal(store.verifyToken(after)?.sub, 'after-rotation');
  assert.equal(store.jwks().keys.length, 2);
});

test('rejects malformed, non-canonical, oversized and unsupported JOSE tokens', () => {
  const store = new Ed25519SigningKeyStore();
  const token = store.signClaims({ sub: 'synthetic-subject' });
  const parts = token.split('.');
  assert.equal(store.verifyToken('not.a.jwt'), null);
  assert.equal(store.verifyToken(parts[0] + '.' + parts[1] + '=' + '.' + parts[2]), null);
  assert.equal(store.verifyToken(parts[0] + '.' + parts[1] + '.' + 'A'.repeat(85)), null);
  assert.equal(store.verifyToken('A'.repeat(16_385)), null);

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  for (const unsupported of [
    { ...header, alg: 'none' },
    { ...header, crit: ['b64'] },
    { ...header, jku: 'https://attacker.example.test/jwks' },
    { ...header, kid: 'unknown-key' },
  ]) {
    const encoded = Buffer.from(JSON.stringify(unsupported)).toString('base64url');
    assert.equal(store.verifyToken(encoded + '.' + parts[1] + '.' + parts[2]), null);
  }

  const invalidSignature = parts[0] + '.' + parts[1] + '.' + (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
  assert.equal(store.verifyToken(invalidSignature), null);
});
