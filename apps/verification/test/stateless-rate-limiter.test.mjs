import test from 'node:test';
import assert from 'node:assert/strict';
import { StatelessTenantRateLimiter } from '../dist/stateless-rate-limiter.js';

test('allows requests within a tenant window and rejects requests beyond the limit', () => {
  let now = 10_000;
  const limiter = new StatelessTenantRateLimiter({ limit: 2, windowMs: 5_000, now: () => now });
  assert.deepEqual(limiter.consume('tenant-a'), { allowed: true, retryAfterSeconds: 0 });
  assert.deepEqual(limiter.consume('tenant-a'), { allowed: true, retryAfterSeconds: 0 });
  assert.deepEqual(limiter.consume('tenant-a'), { allowed: false, retryAfterSeconds: 5 });
  now += 1_001;
  assert.deepEqual(limiter.consume('tenant-a'), { allowed: false, retryAfterSeconds: 4 });
  now += 3_999;
  assert.deepEqual(limiter.consume('tenant-a'), { allowed: true, retryAfterSeconds: 0 });
});

test('keeps tenant windows isolated', () => {
  const limiter = new StatelessTenantRateLimiter({ limit: 1, now: () => 10_000 });
  assert.equal(limiter.consume('tenant-a').allowed, true);
  assert.equal(limiter.consume('tenant-b').allowed, true);
  assert.equal(limiter.consume('tenant-a').allowed, false);
});

test('bounds memory by rejecting new tenants at capacity and reclaims expired entries', () => {
  let now = 10_000;
  const limiter = new StatelessTenantRateLimiter({ limit: 10, windowMs: 2_000, maxTenants: 2, now: () => now });
  assert.equal(limiter.consume('tenant-a').allowed, true);
  assert.equal(limiter.consume('tenant-b').allowed, true);
  assert.equal(limiter.consume('tenant-c').allowed, false);
  now += 2_001;
  for (let index = 0; index < 256; index += 1) limiter.consume('tenant-a');
  assert.equal(limiter.consume('tenant-c').allowed, true);
});

test('rejects malformed tenant identifiers and unsafe configuration', () => {
  const limiter = new StatelessTenantRateLimiter();
  assert.throws(() => limiter.consume('tenant\nsecret'), TypeError);
  assert.throws(() => new StatelessTenantRateLimiter({ limit: 0 }), /configuration is invalid/);
  assert.throws(() => new StatelessTenantRateLimiter({ maxTenants: 0 }), /configuration is invalid/);
});

test('rejects an invalid clock result', () => {
  const limiter = new StatelessTenantRateLimiter({ now: () => Number.NaN });
  assert.throws(() => limiter.consume('tenant-a'), /clock is invalid/);
});
