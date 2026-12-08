import test from 'node:test';
import assert from 'node:assert/strict';
import { EphemeralAccountSecurityStore } from '../src/ephemeral-account-security-store.mjs';

test('ephemeral security store accepts only hashed opaque keys and clones values', () => {
  const store = new EphemeralAccountSecurityStore();
  const key = EphemeralAccountSecurityStore.digest('synthetic-challenge-token');
  const value = { attempts: 0, metadata: { method: 'totp' } };
  store.put(key, value, 60_000);
  value.metadata.method = 'changed';
  const read = store.get(key);
  assert.equal(read.metadata.method, 'totp');
  read.attempts = 99;
  assert.equal(store.get(key).attempts, 0);
  assert.throws(() => store.put('raw-token', {}, 1000), /SHA-256 digests/);
});

test('ephemeral security store expires records and consumes them exactly once', () => {
  let now = 10_000;
  const store = new EphemeralAccountSecurityStore({ now: () => now });
  const key = EphemeralAccountSecurityStore.digest('single-use-reset-token');
  store.put(key, { identityId: 'synthetic-identity' }, 1000);
  assert.deepEqual(store.consume(key), { identityId: 'synthetic-identity' });
  assert.equal(store.consume(key), null);
  store.put(key, { identityId: 'synthetic-identity' }, 1000);
  now += 1000;
  assert.equal(store.get(key), null);
  assert.equal(store.size, 0);
});

test('ephemeral security store enforces bounded capacity and bounded TTL', () => {
  const store = new EphemeralAccountSecurityStore({ maxEntries: 1 });
  const first = EphemeralAccountSecurityStore.digest('first');
  const second = EphemeralAccountSecurityStore.digest('second');
  store.put(first, { value: 1 }, 1000);
  assert.throws(() => store.put(second, { value: 2 }, 1000), error => error.code === 'EPHEMERAL_SECURITY_CAPACITY');
  assert.throws(() => store.put(second, {}, 8 * 24 * 60 * 60 * 1000), /TTL/);
});
