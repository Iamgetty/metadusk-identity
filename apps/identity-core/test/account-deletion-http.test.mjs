import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentityHttpServer } from '../src/http-server.mjs';

const sessionToken = 's'.repeat(40);
const identity = { id: 'mdi_first_party_test', email: 'owner@example.test' };
const recentAuthTime = () => new Date().toISOString();

async function withServer(t, overrides = {}) {
  const calls = { deletionRequests: 0, cancellations: 0, mfaChecks: 0, limiter: [] };
  const server = createIdentityHttpServer({
    identityService: { async register() { throw new Error('not used'); } },
    authenticationService: {
      async authenticate(token) {
        return token === sessionToken
          ? { identity, authTime: recentAuthTime() }
          : null;
      },
      async cancelPendingDeletion(input) {
        calls.cancellations++;
        calls.cancelInput = input;
        return {
          identity,
          token: 'n'.repeat(40),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        };
      },
      async login() { throw new Error('not used'); },
      async logout() { return true; },
    },
    accountSecurityService: {
      async verifyCurrentMfa(subject, code) {
        calls.mfaChecks++;
        calls.mfaInput = { subject, code };
        return { required: true, verified: code === '123456' };
      },
    },
    accountDeletionService: {
      async request(subject, options) {
        calls.deletionRequests++;
        calls.requestInput = { subject, options };
        return { status: 'pending_deletion', gracePeriodDays: 30, scheduledFor: '2027-01-02T00:00:00.000Z' };
      },
    },
    async accountSecurityRateLimiter(input) {
      calls.limiter.push(input);
      return true;
    },
    logger: () => {},
    ...overrides,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { base: `http://127.0.0.1:${server.address().port}`, calls };
}

const requestDeletion = (base, body, token = sessionToken) => fetch(base + '/v1/account-deletion/requests', {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

test('account deletion requires a recent authenticated session before reading confirmation', async (t) => {
  const { base, calls } = await withServer(t, {
    authenticationService: {
      async authenticate() { return { identity, authTime: new Date(Date.now() - 11 * 60 * 1000).toISOString() }; },
    },
  });
  const response = await requestDeletion(base, {});
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'recent_authentication_required');
  assert.equal(calls.deletionRequests, 0);
  assert.equal(calls.mfaChecks, 0);
});

test('account deletion requires the exact confirmation phrase and rejects unknown fields', async (t) => {
  const { base, calls } = await withServer(t);
  const wrong = await requestDeletion(base, { confirmation: 'delete my account', mfaCode: '123456' });
  assert.equal(wrong.status, 400);
  assert.equal((await wrong.json()).error.code, 'explicit_confirmation_required');
  const extra = await requestDeletion(base, { confirmation: 'DELETE MY ACCOUNT', unexpected: true });
  assert.equal(extra.status, 400);
  assert.equal(calls.deletionRequests, 0);
  assert.equal(calls.mfaChecks, 0);
});

test('account deletion requires a valid current MFA proof when MFA is enabled', async (t) => {
  const { base, calls } = await withServer(t);
  const response = await requestDeletion(base, { confirmation: 'DELETE MY ACCOUNT', mfaCode: '000000' });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'mfa_confirmation_required');
  assert.equal(calls.mfaChecks, 1);
  assert.equal(calls.deletionRequests, 0);
});

test('successful account deletion schedules the grace period and clears the active session cookie', async (t) => {
  const { base, calls } = await withServer(t);
  const response = await requestDeletion(base, { confirmation: 'DELETE MY ACCOUNT', mfaCode: '123456' });
  assert.equal(response.status, 202);
  assert.equal((await response.json()).deletion.gracePeriodDays, 30);
  assert.equal(calls.deletionRequests, 1);
  assert.equal(calls.requestInput.subject, identity.id);
  assert.ok(calls.requestInput.options.requestId);
  assert.match(response.headers.get('set-cookie') ?? '', /__Host-mdi_session=;/);
  assert.match(response.headers.get('set-cookie') ?? '', /Max-Age=0/);
  assert.equal(calls.limiter[0].action, 'account_deletion_request');
  assert.equal(calls.limiter[0].subject, identity.id);
});

test('account deletion fails closed when its rate limiter rejects the request', async (t) => {
  const { base, calls } = await withServer(t, {
    async accountSecurityRateLimiter(input) { calls.limiter.push(input); return false; },
  });
  const response = await requestDeletion(base, { confirmation: 'DELETE MY ACCOUNT', mfaCode: '123456' });
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.code, 'rate_limited');
  assert.equal(calls.deletionRequests, 0);
  assert.equal(calls.mfaChecks, 0);
});

test('account deletion maps ownership blockers to a conflict without scheduling deletion', async (t) => {
  const { base, calls } = await withServer(t, {
    accountDeletionService: {
      async request() {
        calls.deletionRequests++;
        throw Object.assign(new Error('Transfer owned resources before deletion.'), {
          code: 'ACCOUNT_DELETION_OWNERSHIP_BLOCKED',
        });
      },
    },
  });
  const response = await requestDeletion(base, { confirmation: 'DELETE MY ACCOUNT', mfaCode: '123456' });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'account_deletion_ownership_blocked');
  assert.equal(calls.deletionRequests, 1);
});

test('pending-deletion cancellation validates credentials and returns a fresh session cookie', async (t) => {
  const { base, calls } = await withServer(t);
  const response = await fetch(base + '/v1/account-deletion/cancel', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'owner@example.test', password: 'a sufficiently long password', mfaCode: '123456' }),
  });
  assert.equal(response.status, 200);
  assert.equal(calls.cancellations, 1);
  assert.equal(calls.cancelInput.email, 'owner@example.test');
  assert.match(response.headers.get('set-cookie') ?? '', /__Host-mdi_session=n{40}/);
  assert.match(response.headers.get('set-cookie') ?? '', /HttpOnly/);
  assert.match(response.headers.get('set-cookie') ?? '', /Secure/);
  assert.equal(calls.limiter[0].action, 'account_deletion_cancel');
});

test('customer-installed mode keeps account deletion unavailable without a first-party persistence service', async (t) => {
  const { base, calls } = await withServer(t, { accountDeletionService: undefined });
  const response = await requestDeletion(base, { confirmation: 'DELETE MY ACCOUNT', mfaCode: '123456' });
  assert.equal(response.status, 501);
  assert.equal((await response.json()).error.code, 'capability_not_configured');
  assert.equal(calls.deletionRequests, 0);
});
