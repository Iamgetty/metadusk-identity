import test from 'node:test';
import assert from 'node:assert/strict';
import { createEphemeralAccountSecurityRateLimiter } from '../src/ephemeral-account-security-rate-limiter.mjs';

test('ephemeral throttling applies per-action limits and resets after the window', async () => {
  let now = 1_800_000_000_000;
  const limiter = createEphemeralAccountSecurityRateLimiter({ now: () => now });
  const context = { ipAddress: '10.0.0.8' };
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal(await limiter({ action: 'authentication_login', subject: 'email:digest', requestContext: context }), true);
  }
  assert.equal(await limiter({ action: 'authentication_login', subject: 'email:digest', requestContext: context }), false);
  assert.equal(await limiter({ action: 'identity_registration', subject: 'email:digest', requestContext: context }), true);
  now += 15 * 60_000 + 1;
  assert.equal(await limiter({ action: 'authentication_login', subject: 'email:digest', requestContext: context }), true);
  await limiter.close();
});

test('ephemeral throttling fails closed without a peer address and at capacity', async () => {
  const limiter = createEphemeralAccountSecurityRateLimiter({ maxEntries: 100 });
  assert.equal(await limiter({ action: 'authentication_login', subject: 'email:digest' }), false);
  for (let index = 0; index < 100; index += 1) {
    assert.equal(await limiter({
      action: 'identity_registration',
      subject: 'subject-' + index,
      requestContext: { ipAddress: '10.0.0.1' },
    }), true);
  }
  assert.equal(await limiter({
    action: 'identity_registration',
    subject: 'one-more',
    requestContext: { ipAddress: '10.0.0.1' },
  }), false);
  await limiter.close();
});
