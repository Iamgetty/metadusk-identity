import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntimeReadinessCheck } from '../src/runtime-readiness.mjs';

test('readiness requires every configured dependency to return exactly true', async () => {
  const calls = [];
  const check = createRuntimeReadinessCheck({
    checks: [
      async () => { calls.push('identity'); return true; },
      async () => { calls.push('metadata'); return true; },
      async () => { calls.push('signing'); return true; },
    ],
  });
  assert.equal(await check(), true);
  assert.deepEqual(calls, ['identity', 'metadata', 'signing']);
});

test('readiness fails closed on false, non-boolean, and thrown dependency checks', async () => {
  for (const dependency of [async () => false, async () => 1, async () => { throw new Error('secret provider details'); }]) {
    const check = createRuntimeReadinessCheck({ checks: [async () => true, dependency, async () => true] });
    assert.equal(await check(), false);
  }
});

test('readiness verifies optional PostgreSQL connectivity', async () => {
  const calls = [];
  const pool = { async query(sql) { calls.push(sql); return { rows: [{ '?column?': 1 }] }; } };
  const check = createRuntimeReadinessCheck({ databasePool: pool });
  assert.equal(await check(), true);
  assert.deepEqual(calls, ['SELECT 1']);
  const unavailable = createRuntimeReadinessCheck({ databasePool: { async query() { throw new Error('db unavailable'); } } });
  assert.equal(await unavailable(), false);
});

test('readiness configuration rejects malformed dependencies', () => {
  assert.throws(() => createRuntimeReadinessCheck({ checks: [true] }), /array of functions/);
  assert.throws(() => createRuntimeReadinessCheck({ databasePool: {} }), /query/);
});
