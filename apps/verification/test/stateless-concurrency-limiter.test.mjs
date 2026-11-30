import test from 'node:test';
import assert from 'node:assert/strict';
import { StatelessTenantConcurrencyLimiter } from '../dist/stateless-concurrency-limiter.js';

test('enforces per-tenant and process-wide concurrency ceilings', () => {
  const limiter = new StatelessTenantConcurrencyLimiter({ maxConcurrent: 3, maxConcurrentPerTenant: 2 });
  const a1 = limiter.acquire('tenant-a');
  const a2 = limiter.acquire('tenant-a');
  assert.equal(typeof a1, 'function');
  assert.equal(typeof a2, 'function');
  assert.equal(limiter.acquire('tenant-a'), undefined);
  const b1 = limiter.acquire('tenant-b');
  assert.equal(typeof b1, 'function');
  assert.equal(limiter.acquire('tenant-c'), undefined);
});

test('releases capacity and makes release callbacks idempotent', () => {
  const limiter = new StatelessTenantConcurrencyLimiter({ maxConcurrent: 1, maxConcurrentPerTenant: 1 });
  const release = limiter.acquire('tenant-a');
  assert.equal(typeof release, 'function');
  assert.equal(limiter.acquire('tenant-b'), undefined);
  release();
  release();
  const releaseB = limiter.acquire('tenant-b');
  assert.equal(typeof releaseB, 'function');
  releaseB();
  assert.equal(typeof limiter.acquire('tenant-a'), 'function');
});

test('isolates tenant ceilings and validates tenant identifiers and configuration', () => {
  const limiter = new StatelessTenantConcurrencyLimiter({ maxConcurrent: 2, maxConcurrentPerTenant: 1 });
  const releaseA = limiter.acquire('tenant-a');
  const releaseB = limiter.acquire('tenant-b');
  assert.equal(typeof releaseA, 'function');
  assert.equal(typeof releaseB, 'function');
  assert.throws(() => limiter.acquire('tenant\nsecret'), TypeError);
  assert.throws(() => new StatelessTenantConcurrencyLimiter({ maxConcurrent: 0 }), /configuration is invalid/);
  assert.equal(typeof new StatelessTenantConcurrencyLimiter({ maxConcurrent: 1 }).acquire('tenant-a'), 'function');
  assert.throws(() => new StatelessTenantConcurrencyLimiter({ maxConcurrent: 2, maxConcurrentPerTenant: 3 }), /configuration is invalid/);
});
