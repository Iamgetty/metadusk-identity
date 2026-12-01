import test from 'node:test';
import assert from 'node:assert/strict';
import { configureHttpServerPolicy } from '../src/http-runtime-policy.mjs';

function fakeServer() { return { listen() {} }; }

test('HTTP runtime policy applies bounded timeout and request limits', () => {
  const server = configureHttpServerPolicy(fakeServer());
  assert.equal(server.headersTimeout, 10_000);
  assert.equal(server.requestTimeout, 30_000);
  assert.equal(server.keepAliveTimeout, 5_000);
  assert.equal(server.maxRequestsPerSocket, 1_000);
  assert.equal(server.maxHeadersCount, 64);
});

test('HTTP runtime policy supports explicit bounded overrides', () => {
  const server = configureHttpServerPolicy(fakeServer(), {
    headersTimeout: 5_000, requestTimeout: 15_000, keepAliveTimeout: 2_000,
    maxRequestsPerSocket: 100, maxHeadersCount: 32,
  });
  assert.equal(server.requestTimeout, 15_000);
  assert.equal(server.maxHeadersCount, 32);
});

test('HTTP runtime policy rejects invalid server and unsafe timeout/limit values', () => {
  assert.throws(() => configureHttpServerPolicy({}), /Node HTTP server/);
  for (const overrides of [
    { headersTimeout: 30_000, requestTimeout: 10_000 },
    { headersTimeout: 100, requestTimeout: 100 },
    { keepAliveTimeout: 60_000 },
    { maxRequestsPerSocket: 0 },
    { maxHeadersCount: 512 },
  ]) assert.throws(() => configureHttpServerPolicy(fakeServer(), overrides));
});
