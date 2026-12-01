import test from 'node:test';
import assert from 'node:assert/strict';
import { verifySelfHostedHealth } from '../scripts/verify-self-hosted-health.mjs';

test('local health verifier checks liveness and readiness', async () => {
  const calls = [];
  const results = await verifySelfHostedHealth({
    origin: 'http://127.0.0.1:8788',
    fetchImpl: async url => {
      calls.push(new URL(url).pathname);
      const status = new URL(url).pathname === '/health/live' ? 'ok' : 'ready';
      return { ok: true, status: 200, async json() { return { status, service: 'metadusk-identity-core' }; } };
    },
  });
  assert.deepEqual(calls, ['/health/live', '/health/ready']);
  assert.deepEqual(results.map(result => result.healthy), [true, true]);
});

test('local health verifier rejects non-loopback or non-HTTP targets', async () => {
  await assert.rejects(verifySelfHostedHealth({ origin: 'https://identity.customer.example' }), /loopback/);
  await assert.rejects(verifySelfHostedHealth({ origin: 'http://192.0.2.10:8788' }), /loopback/);
});

test('local health verifier fails closed on unhealthy or malformed responses', async () => {
  await assert.rejects(verifySelfHostedHealth({
    fetchImpl: async () => ({ ok: false, status: 503, async json() { return { status: 'not_ready' }; } }),
  }), /verification failed/);
  await assert.rejects(verifySelfHostedHealth({
    fetchImpl: async () => ({ ok: true, status: 200, async json() { throw new Error('invalid json'); } }),
  }), /invalid response/);
});


test('local health verifier accepts bracketed IPv6 loopback origins', async () => {
  const paths = [];
  await verifySelfHostedHealth({
    origin: 'http://[::1]:8788',
    fetchImpl: async url => {
      paths.push(new URL(url).pathname);
      const status = paths.at(-1) === '/health/live' ? 'ok' : 'ready';
      return { ok: true, status: 200, async json() { return { status, service: 'metadusk-identity-core' }; } };
    },
  });
  assert.deepEqual(paths, ['/health/live', '/health/ready']);
});
