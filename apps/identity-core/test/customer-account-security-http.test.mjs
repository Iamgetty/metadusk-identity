import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentityHttpServer } from '../src/http-server.mjs';

async function withServer(t, options) {
  const server = createIdentityHttpServer({
    identityService: { async register() { throw new Error('not used'); } },
    authenticationService: {
      async authenticate(token) {
        return token === 's'.repeat(40) ? { identity: { id: 'mdi_ext_dGVuYW50LWE.Y3VzdG9tZXItMQ' } } : null;
      },
      async login() { throw new Error('not used'); },
      async logout() { return true; },
    },
    accountSecurityService: {
      async requestPasswordReset() { return { accepted: true }; },
      async beginMfaEnrollment(subject, method) { return { subject, method }; },
    },
    ...options,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('account recovery rate limiter rejects before processing the request body', async (t) => {
  let serviceCalls = 0;
  const base = await withServer(t, {
    accountSecurityService: { async requestPasswordReset() { serviceCalls++; return { accepted: true }; } },
    async accountSecurityRateLimiter({ action, subject, requestContext }) {
      assert.equal(action, 'password_reset_request');
      assert.equal(subject, null);
      assert.equal(requestContext.ipAddress, '127.0.0.1');
      return false;
    },
  });
  const response = await fetch(`${base}/v1/account-recovery/requests`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.com' }),
  });
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.code, 'rate_limited');
  assert.equal(serviceCalls, 0);
});

test('authenticated MFA operations rate-limit against the authenticated tenant identity', async (t) => {
  let observed;
  const base = await withServer(t, {
    async accountSecurityRateLimiter(input) { observed = input; return true; },
  });
  const response = await fetch(`${base}/v1/mfa/enrollments`, {
    method: 'POST',
    headers: { authorization: `Bearer ${'s'.repeat(40)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'totp' }),
  });
  assert.equal(response.status, 201);
  assert.equal(observed.action, 'mfa_enrollment_begin');
  assert.equal(observed.subject, 'mdi_ext_dGVuYW50LWE.Y3VzdG9tZXItMQ');
  assert.equal(observed.requestContext.ipAddress, '127.0.0.1');
});

test('account-security limiter failures fail closed and do not disclose provider errors', async (t) => {
  const base = await withServer(t, {
    async accountSecurityRateLimiter() { throw new Error('private limiter backend details'); },
  });
  const response = await fetch(`${base}/v1/account-recovery/requests`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.com' }),
  });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error.code, 'security_control_unavailable');
  assert.equal(JSON.stringify(body).includes('private limiter backend'), false);
});

test('authenticated account-security routes still require a valid bearer session', async (t) => {
  let limiterCalls = 0;
  const base = await withServer(t, {
    async accountSecurityRateLimiter() { limiterCalls++; return true; },
  });
  const response = await fetch(`${base}/v1/mfa/enrollments`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'totp' }),
  });
  assert.equal(response.status, 401);
  assert.equal(limiterCalls, 0);
});
