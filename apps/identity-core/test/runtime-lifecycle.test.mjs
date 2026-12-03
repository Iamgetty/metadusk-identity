import test from 'node:test';
import assert from 'node:assert/strict';
import { createGracefulShutdown } from '../src/runtime-lifecycle.mjs';

test('graceful shutdown closes HTTP listener before the database pool', async () => {
  const calls = [];
  const server = { listening: true, close(callback) { calls.push('server'); this.listening = false; callback(); } };
  const pool = { async end() { calls.push('pool'); } };
  await createGracefulShutdown({ server, pool })();
  assert.deepEqual(calls, ['server', 'pool']);
});

test('repeated shutdown requests share one operation', async () => {
  let closeCount = 0, poolEndCount = 0;
  const server = { listening: true, close(callback) { closeCount += 1; this.listening = false; callback(); } };
  const pool = { async end() { poolEndCount += 1; } };
  const shutdown = createGracefulShutdown({ server, pool });
  await Promise.all([shutdown(), shutdown(), shutdown()]);
  assert.equal(closeCount, 1);
  assert.equal(poolEndCount, 1);
});

test('shutdown still releases the pool if HTTP close reports an error', async () => {
  let poolEnded = false;
  const server = { listening: true, close(callback) { callback(new Error('close failed')); } };
  const pool = { async end() { poolEnded = true; } };
  await assert.rejects(createGracefulShutdown({ server, pool })(), /close failed/);
  assert.equal(poolEnded, true);
});

test('graceful shutdown closes customer-owned adapter pools after the HTTP listener', async () => {
  const calls = [];
  const server = { listening: true, close(callback) { calls.push('server'); this.listening = false; callback(); } };
  const customerAdapter = async () => { calls.push('customer-adapter'); };
  await createGracefulShutdown({ server, closeDependencies: [customerAdapter] })();
  assert.deepEqual(calls, ['server', 'customer-adapter']);
});

test('shutdown accepts a runtime without a database pool', async () => {
  const server = { listening: false, close() { throw new Error('must not close an inactive listener'); } };
  await createGracefulShutdown({ server })();
});

test('shutdown rejects invalid runtime dependencies', () => {
  assert.throws(() => createGracefulShutdown({ server: {} }), /HTTP server/);
  assert.throws(() => createGracefulShutdown({ server: { close() {} }, pool: {} }), /pool/);
  assert.throws(() => createGracefulShutdown({ server: { close() {} }, closeDependencies: [true] }), /close functions/);
});


test('startup error classification never returns provider messages or unsafe codes', async () => {
  const { safeStartupErrorCode } = await import('../src/runtime-lifecycle.mjs');
  assert.equal(safeStartupErrorCode(new Error('database password=secret')), 'STARTUP_FAILED');
  assert.equal(safeStartupErrorCode(Object.assign(new Error('hidden details'), { code: 'ERR_MODULE_NOT_FOUND' })), 'ERR_MODULE_NOT_FOUND');
  assert.equal(safeStartupErrorCode({ code: 'password=secret' }), 'STARTUP_FAILED');
});


test('shutdown forces remaining HTTP connections closed after the bounded drain', async () => {
  let forced = 0;
  let poolEnded = false;
  const server = {
    listening: true,
    close(callback) { this.callback = callback; this.listening = false; },
    closeIdleConnections() { this.idleClosed = true; },
    closeAllConnections() { forced++; this.callback(); },
  };
  const pool = { async end() { poolEnded = true; } };
  await createGracefulShutdown({ server, pool, drainTimeoutMs: 100 })();
  assert.equal(server.idleClosed, true);
  assert.equal(forced, 1);
  assert.equal(poolEnded, true);
});

test('shutdown validates its bounded drain timeout', () => {
  const server = { listening: false, close() {} };
  assert.throws(() => createGracefulShutdown({ server, drainTimeoutMs: 99 }), /between 100 and 30000/);
  assert.throws(() => createGracefulShutdown({ server, drainTimeoutMs: 30_001 }), /between 100 and 30000/);
});


test('shutdown attempts every adapter cleanup and releases the pool when one adapter close fails', async () => {
  const calls = [];
  const server = { listening: false, close() {} };
  const pool = { async end() { calls.push('pool'); } };
  const closeDependencies = [
    async () => { calls.push('metadata'); throw new Error('metadata close failed'); },
    async () => { calls.push('rate-limiter'); },
  ];
  await assert.rejects(createGracefulShutdown({ server, pool, closeDependencies })(), /metadata close failed/);
  assert.deepEqual(calls, ['pool', 'metadata', 'rate-limiter']);
});
