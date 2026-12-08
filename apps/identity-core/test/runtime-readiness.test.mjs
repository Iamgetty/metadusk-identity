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
  const pool = { async query(sql) { calls.push(sql); return { rows: [{ readiness_probe: 1 }] }; } };
  const check = createRuntimeReadinessCheck({ databasePool: pool });
  assert.equal(await check(), true);
  assert.deepEqual(calls, ['SELECT 1 AS readiness_probe']);
  const unavailable = createRuntimeReadinessCheck({ databasePool: { async query() { throw new Error('db unavailable'); } } });
  assert.equal(await unavailable(), false);
});

test('readiness configuration rejects malformed dependencies', () => {
  assert.throws(() => createRuntimeReadinessCheck({ checks: [true] }), /array of functions/);
  assert.throws(() => createRuntimeReadinessCheck({ databasePool: {} }), /query/);
});


test('readiness bounds hung provider and database health checks', async () => {
  const providerCheck = createRuntimeReadinessCheck({
    timeoutMs: 100,
    checks: [() => new Promise(() => {})],
  });
  assert.equal(await providerCheck(), false);

  const databaseCheck = createRuntimeReadinessCheck({
    timeoutMs: 100,
    databasePool: { query: () => new Promise(() => {}) },
  });
  assert.equal(await databaseCheck(), false);
});

test('timed-out readiness dependencies do not accumulate concurrent probes', async () => {
  let calls = 0;
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const check = createRuntimeReadinessCheck({
    timeoutMs: 100,
    checks: [async () => {
      calls++;
      await blocked;
      return true;
    }],
  });

  assert.equal(await check(), false);
  assert.equal(await check(), false);
  assert.equal(calls, 1, 'a still-running timed-out dependency must not be invoked again');

  release(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await check(), true);
  assert.equal(calls, 2, 'the dependency can be checked again after the prior call settles');
});

test('readiness rejects invalid timeout configuration', () => {
  assert.throws(() => createRuntimeReadinessCheck({ timeoutMs: 99 }), /between 100 and 30000/);
  assert.throws(() => createRuntimeReadinessCheck({ timeoutMs: 30_001 }), /between 100 and 30000/);
});

test('readiness rejects malformed or unexpected PostgreSQL probe results', async () => {
  for (const result of [
    null,
    {},
    { rows: [] },
    { rows: [{ readiness_probe: 0 }] },
    { rows: [{ readiness_probe: '1' }] },
    { rows: [{ readiness_probe: 1 }, { readiness_probe: 1 }] },
  ]) {
    const check = createRuntimeReadinessCheck({
      databasePool: { async query() { return result; } },
    });
    assert.equal(await check(), false);
  }
});
