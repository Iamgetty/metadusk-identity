import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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

test('account recovery rate limiter rejects before invoking the customer provider', async (t) => {
  let serviceCalls = 0;
  const base = await withServer(t, {
    accountSecurityService: { async requestPasswordReset() { serviceCalls++; return { accepted: true }; } },
    async accountSecurityRateLimiter({ action, subject, requestContext }) {
      assert.equal(action, 'password_reset_request');
      assert.equal(subject, 'email:' + createHash('sha256').update('person@example.com').digest('hex'));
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


test('unauthenticated login is rate-limited before password verification', async (t) => {
  let loginCalls = 0;
  let observed;
  const base = await withServer(t, {
    authenticationService: {
      async authenticate() { return null; },
      async login() { loginCalls++; throw new Error('password verification must not run'); },
      async logout() { return true; },
    },
    async accountSecurityRateLimiter(input) {
      observed = input;
      return false;
    },
  });
  const response = await fetch(`${base}/v1/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.com', password: 'not-used-password' }),
  });
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.code, 'rate_limited');
  assert.equal(observed.action, 'authentication_login');
  assert.equal(observed.subject, 'email:' + createHash('sha256').update('person@example.com').digest('hex'));
  assert.equal(observed.requestContext.ipAddress, '127.0.0.1');
  assert.equal(loginCalls, 0);
});

test('identity registration is rate-limited before password hashing', async (t) => {
  let registrationCalls = 0;
  let observed;
  const base = await withServer(t, {
    identityService: {
      async register() { registrationCalls++; throw new Error('password hashing must not run'); },
    },
    async accountSecurityRateLimiter(input) {
      observed = input;
      return false;
    },
  });
  const response = await fetch(`${base}/v1/identities`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.com', displayName: 'Person', password: 'not-used-password' }),
  });
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.code, 'rate_limited');
  assert.equal(observed.action, 'identity_registration');
  assert.equal(observed.subject, 'email:' + createHash('sha256').update('person@example.com').digest('hex'));
  assert.equal(observed.requestContext.ipAddress, '127.0.0.1');
  assert.equal(registrationCalls, 0);
});

test('password-reset request rate limiting receives only a one-way email subject key', async (t) => {
  let observed;
  let providerCalls = 0;
  const base = await withServer(t, {
    accountSecurityService: {
      async requestPasswordReset() { providerCalls++; return { accepted: true }; },
    },
    async accountSecurityRateLimiter(input) { observed = input; return false; },
  });
  const response = await fetch(base + '/v1/account-recovery/requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'Person@Example.com' }),
  });
  assert.equal(response.status, 429);
  assert.equal(observed.action, 'password_reset_request');
  assert.equal(observed.subject, 'email:' + createHash('sha256').update('person@example.com').digest('hex'));
  assert.equal(observed.subject.includes('Person@Example.com'), false);
  assert.equal(providerCalls, 0);
});

test('password-reset completion rate limiting receives a hash, never the reset token', async (t) => {
  let observed;
  let providerCalls = 0;
  const resetToken = 'synthetic-reset-token-value-1234567890';
  const base = await withServer(t, {
    accountSecurityService: {
      async completePasswordReset() { providerCalls++; return { completed: true }; },
    },
    async accountSecurityRateLimiter(input) { observed = input; return false; },
  });
  const response = await fetch(base + '/v1/account-recovery/complete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: resetToken, newPassword: 'a sufficiently long new password' }),
  });
  assert.equal(response.status, 429);
  assert.equal(observed.action, 'password_reset_complete');
  assert.equal(observed.subject, 'password-reset-token:' + createHash('sha256').update(resetToken).digest('hex'));
  assert.equal(observed.subject.includes(resetToken), false);
  assert.equal(providerCalls, 0);
});

test('email-verification completion rate limiting receives a hash, never the verification token', async (t) => {
  let observed;
  let providerCalls = 0;
  const verificationToken = 'synthetic-email-verification-token-123456';
  const base = await withServer(t, {
    accountSecurityService: {
      async completeEmailVerification() { providerCalls++; return { verified: true }; },
    },
    async accountSecurityRateLimiter(input) { observed = input; return false; },
  });
  const response = await fetch(base + '/v1/email-verification/complete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: verificationToken }),
  });
  assert.equal(response.status, 429);
  assert.equal(observed.action, 'email_verification_complete');
  assert.equal(observed.subject, 'email-verification-token:' + createHash('sha256').update(verificationToken).digest('hex'));
  assert.equal(observed.subject.includes(verificationToken), false);
  assert.equal(providerCalls, 0);
});

test('successful first-party registration automatically requests email verification', async (t) => {
  let verificationRequests = 0;
  const base = await withServer(t, {
    identityService: {
      async register(input) {
        assert.equal(input.email, 'person@example.com');
        return { id: 'mdi_registered_identity', email: input.email, emailVerified: false };
      },
    },
    accountSecurityService: {
      async requestEmailVerification(identityId) {
        assert.equal(identityId, 'mdi_registered_identity');
        verificationRequests += 1;
        return { accepted: true };
      },
    },
  });
  const response = await fetch(base + '/v1/identities', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.com', displayName: 'Person', password: 'a sufficiently long password' }),
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).identity.emailVerified, false);
  assert.equal(verificationRequests, 1);
});


test('registration remains successful when verification delivery is temporarily unavailable', async (t) => {
  const base = await withServer(t, {
    identityService: {
      async register(input) {
        return { id: 'mdi_delivery_retry_identity', email: input.email, emailVerified: false };
      },
    },
    accountSecurityService: {
      async requestEmailVerification() {
        throw Object.assign(new Error('private SMTP credentials must not be exposed'), {
          code: 'ACCOUNT_SECURITY_UNAVAILABLE',
        });
      },
    },
  });
  const response = await fetch(base + '/v1/identities', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'delivery-retry@example.com',
      displayName: 'Delivery Retry',
      password: 'a sufficiently long password',
    }),
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.identity.id, 'mdi_delivery_retry_identity');
  assert.deepEqual(body.emailVerification, { status: 'temporarily_unavailable', retryable: true });
  assert.equal(JSON.stringify(body).includes('private SMTP'), false);
});


test('authenticated password changes are rate-limited and delegated to the account-security provider',async t=>{
 let observed,change;
 const base=await withServer(t,{accountSecurityService:{async changePassword(identityId,currentPassword,newPassword){change={identityId,currentPassword,newPassword};return{changed:true}}},async accountSecurityRateLimiter(input){observed=input;return true}});
 const response=await fetch(base+'/v1/account/password',{method:'POST',headers:{authorization:'Bearer '+ 's'.repeat(40),'content-type':'application/json'},body:JSON.stringify({currentPassword:'Current password 2026!',newPassword:'New password value 2026!'})});
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{changed:true});
 assert.equal(observed.action,'password_change');assert.equal(observed.subject,'mdi_ext_dGVuYW50LWE.Y3VzdG9tZXItMQ');
 assert.deepEqual(change,{identityId:'mdi_ext_dGVuYW50LWE.Y3VzdG9tZXItMQ',currentPassword:'Current password 2026!',newPassword:'New password value 2026!'});
});


test('password change fails closed when a customer identity provider has not implemented the capability',async t=>{
 const base=await withServer(t,{accountSecurityService:{async requestPasswordReset(){return{accepted:true}}}});
 const response=await fetch(base+'/v1/account/password',{method:'POST',headers:{authorization:'Bearer '+ 's'.repeat(40),'content-type':'application/json'},body:JSON.stringify({currentPassword:'Current password 2026!',newPassword:'New password value 2026!'})});
 assert.equal(response.status,501);
 assert.equal((await response.json()).error.code,'capability_not_configured');
});


test('all-session revocation is rate-limited and delegated to the configured identity provider',async t=>{
 let observed,subject;
 const base=await withServer(t,{accountSecurityService:{async revokeAllSessions(id){subject=id;return{revoked:3}}},async accountSecurityRateLimiter(input){observed=input;return true}});
 const response=await fetch(base+'/v1/sessions/revoke-all',{method:'POST',headers:{authorization:'Bearer '+ 's'.repeat(40)}});
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{revoked:3});
 assert.equal(observed.action,'session_revoke_all');assert.equal(subject,'mdi_ext_dGVuYW50LWE.Y3VzdG9tZXItMQ');
});
