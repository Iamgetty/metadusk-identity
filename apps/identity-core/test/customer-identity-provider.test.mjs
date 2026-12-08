import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerIdentityServices, customerIdentityId, validateCustomerIdentityProvider, CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION } from '../src/customer-identity-provider.mjs';

function fixture() {
  const identities = new Map([['customer-user-1', {
    subject: 'customer-user-1', email: 'person@example.com', displayName: 'Customer User', status: 'active',
  }]]);
  const sessions = new Map();
  const calls = [];
  const provider = {
    contractVersion: CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION,
    async authenticate(credentials, context) {
      calls.push(['authenticate', context.tenantId]);
      assert.equal(credentials.password, 'customer-owned-password');
      const sessionToken = 'customer-session-token-'.padEnd(48, 'x');
      const authTime = new Date().toISOString();
      sessions.set(sessionToken, { subject: 'customer-user-1', authTime });
      return { subject: 'customer-user-1', sessionToken, authTime, expiresAt: new Date(Date.now() + 60_000).toISOString() };
    },
    async verifySession(token, context) {
      calls.push(['verifySession', context.tenantId]);
      const session = sessions.get(token);
      return session ? { ...session, expiresAt: new Date(Date.now() + 60_000).toISOString() } : null;
    },
    async revokeSession(token, context) {
      calls.push(['revokeSession', context.tenantId]);
      return sessions.delete(token);
    },
    async getIdentity(subject, context) {
      calls.push(['getIdentity', context.tenantId]);
      return identities.get(subject) ?? null;
    },
    async updateProfile(subject, patch, context) {
      calls.push(['updateProfile', context.tenantId]);
      const current = identities.get(subject);
      if (!current) return null;
      const updated = { ...current, ...patch };
      identities.set(subject, updated);
      return updated;
    },
  };
  return { provider, identities, sessions, calls };
}


test('customer provider readiness fails closed when its data source is unavailable', async () => {
  const { provider } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  provider.healthCheck = async () => true;
  assert.equal(await services.healthCheck(), true);
  provider.healthCheck = async () => false;
  assert.equal(await services.healthCheck(), false);
  provider.healthCheck = async () => { throw new Error('private database connection detail'); };
  await assert.rejects(services.healthCheck(), /private database connection detail/);
});

test('customer provider health check fails closed when missing', async () => {
  const { provider } = fixture();
  delete provider.healthCheck;
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  assert.equal(await services.healthCheck(), false);
});

test('customer adapter delegates credential verification and session issuance', async () => {
  const { provider, sessions } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const login = await services.authenticationService.login({ email: 'person@example.com', password: 'customer-owned-password' });
  assert.equal(login.identity.email, 'person@example.com');
  assert.equal(login.identity.id, customerIdentityId('tenant-a', 'customer-user-1'));
  assert.equal(login.token, 'customer-session-token-'.padEnd(48, 'x'));
  assert.equal(sessions.size, 1);
  assert.equal(Object.hasOwn(login.identity, 'passwordHash'), false);
});

test('customer session validation and revocation remain with the customer provider', async () => {
  const { provider, sessions } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const login = await services.authenticationService.login({ password: 'customer-owned-password' });
  assert.equal((await services.authenticationService.authenticate(login.token)).identity.id, login.identity.id);
  assert.equal(await services.authenticationService.logout(login.token), true);
  assert.equal(await services.authenticationService.authenticate(login.token), null);
  assert.equal(sessions.size, 0);
});

test('customer registration and lifecycle mutations are explicitly delegated', async () => {
  const { provider } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(services.identityService.register({ email: 'x@example.com' }), { code: 'IDENTITY_REGISTRATION_DELEGATED' });
  await assert.rejects(services.identityService.setStatus('anything', 'suspended'), { code: 'IDENTITY_LIFECYCLE_DELEGATED' });
});

test('customer identity identifiers are tenant-scoped and cannot cross tenant boundaries', async () => {
  const { provider } = fixture();
  const first = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const second = createCustomerIdentityServices({ provider, tenantId: 'tenant-b' });
  const login = await first.authenticationService.login({ password: 'customer-owned-password' });
  assert.notEqual(login.identity.id, customerIdentityId('tenant-b', 'customer-user-1'));
  assert.equal(await second.identityService.getById(login.identity.id), null);
});

test('inactive customer identities cannot authenticate and their delegated sessions are revoked', async () => {
  const { provider, identities, sessions } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const login = await services.authenticationService.login({ password: 'customer-owned-password' });
  identities.get('customer-user-1').status = 'suspended';
  assert.equal(await services.authenticationService.authenticate(login.token), null);
  assert.equal(sessions.size, 0);
});

test('provider contract is validated before adapter use', () => {
  assert.throws(() => createCustomerIdentityServices({ provider: { contractVersion: CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION }, tenantId: 'tenant-a' }), /missing required methods: authenticate/);
  assert.throws(() => createCustomerIdentityServices({ provider: { contractVersion: CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION }, tenantId: 'invalid tenant' }), /tenant identifier/);
});

test('customer profile updates are delegated without creating a local identity record', async () => {
  const { provider, calls } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const id = customerIdentityId('tenant-a', 'customer-user-1');
  const updated = await services.identityService.updateProfile(id, { displayName: 'Updated by customer store' });
  assert.equal(updated.displayName, 'Updated by customer store');
  assert.ok(calls.some(([name]) => name === 'updateProfile'));
});

test('provider session tokens must be URL-safe and match the HTTP cookie contract', async () => {
  const { provider } = fixture();
  provider.authenticate = async () => ({
    subject: 'customer-user-1',
    sessionToken: 'not a safe session token'.padEnd(48, 'x'),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(services.authenticationService.login({}), { code: 'INVALID_CUSTOMER_SESSION' });
});

test('provider session verification rejects expired and malformed results', async () => {
  const { provider } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  provider.verifySession = async () => ({
    subject: 'customer-user-1',
    expiresAt: new Date(Date.now() - 1_000).toISOString(),
  });
  assert.equal(await services.authenticationService.authenticate('x'.repeat(48)), null);
  provider.verifySession = async () => ({
    subject: 'customer-user-1',
    expiresAt: 'not-a-date',
  });
  assert.equal(await services.authenticationService.authenticate('x'.repeat(48)), null);
});

test('customer provider must explicitly report account status', async () => {
  const { provider } = fixture();
  provider.getIdentity = async () => ({ subject: 'customer-user-1', email: 'person@example.com' });
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(services.authenticationService.login({ password: 'customer-owned-password' }), { code: 'INVALID_CUSTOMER_IDENTITY' });
});

test('customer identity claims are allow-listed and never expose provider credential fields', async () => {
  const { provider } = fixture();
  provider.getIdentity = async () => ({
    subject: 'customer-user-1', email: 'person@example.com', displayName: 'Customer User',
    status: 'active', passwordHash: 'must-not-escape', recoverySecret: 'must-not-escape', mfaSeed: 'must-not-escape',
  });
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const login = await services.authenticationService.login({ password: 'customer-owned-password' });
  assert.deepEqual(Object.keys(login.identity).sort(), ['displayName', 'email', 'id', 'status']);
  assert.equal(JSON.stringify(login.identity).includes('must-not-escape'), false);
});


test('customer profile adapter rejects credential and lifecycle field updates', async () => {
  const { provider, calls } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const id = customerIdentityId('tenant-a', 'customer-user-1');
  await assert.rejects(
    services.identityService.updateProfile(id, { passwordHash: 'must-not-write' }),
    { code: 'INVALID_PROFILE_PATCH' },
  );
  await assert.rejects(
    services.identityService.updateProfile(id, { status: 'suspended' }),
    { code: 'INVALID_PROFILE_PATCH' },
  );
  assert.equal(calls.some(([name]) => name === 'updateProfile'), false);
});

test('customer profile adapter rejects provider subject substitution', async () => {
  const { provider } = fixture();
  provider.updateProfile = async () => ({
    subject: 'another-customer-user', email: 'person@example.com',
    displayName: 'Substituted', status: 'active',
  });
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(
    services.identityService.updateProfile(customerIdentityId('tenant-a', 'customer-user-1'), { displayName: 'Updated' }),
    { code: 'INVALID_CUSTOMER_IDENTITY' },
  );
});

test('HTTP login passes through customer sessions with matching cookie expiry and token format', async (t) => {
  const { createIdentityHttpServer } = await import('../src/http-server.mjs');
  const token = 'customer.session-token'.padEnd(48, 'x');
  const expiresAt = new Date(Date.now() + 120_000).toISOString();
  const identity = { id: customerIdentityId('tenant-a', 'customer-user-1'), email: 'person@example.com', displayName: 'Customer User', status: 'active' };
  const server = createIdentityHttpServer({
    identityService: { async register() { throw Object.assign(new Error('delegated'), { code: 'IDENTITY_REGISTRATION_DELEGATED', status: 409 }); } },
    authenticationService: {
      async login() { return { token, expiresAt, identity }; },
      async authenticate(received) { return received === token ? { identity, expiresAt, authTime: new Date().toISOString() } : null; },
      async logout() { return true; },
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const login = await fetch(base + '/v1/sessions', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'customer-user-1' }),
  });
  assert.equal(login.status, 201);
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /__Host-mdi_session=customer\.session-token/);
  assert.match(cookie, /Max-Age=1[01][0-9]/);
  const me = await fetch(base + '/v1/identities/me', { headers: { authorization: 'Bearer ' + token } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).identity.id, identity.id);
  const registration = await fetch(base + '/v1/identities', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}),
  });
  assert.equal(registration.status, 409);
});

test('provider integration kit exposes a versioned contract and optional capabilities', () => {
  const { provider } = fixture();
  const contract = validateCustomerIdentityProvider(provider);
  assert.equal(contract.contractVersion, CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION);
  assert.equal(contract.optionalCapabilities.healthCheck, false);
  provider.healthCheck = async () => true;
  assert.equal(validateCustomerIdentityProvider(provider).optionalCapabilities.healthCheck, true);
  assert.throws(() => validateCustomerIdentityProvider({ contractVersion: CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION }), /authenticate/);
});


test('invalid customer credentials are represented by a null provider result and map to 401', async () => {
  const { provider } = fixture();
  provider.authenticate = async () => null;
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(services.authenticationService.login({ password: 'wrong' }), { code: 'INVALID_CREDENTIALS' });
});

test('new sessions are revoked when the customer identity is inactive', async () => {
  const { provider, identities, sessions } = fixture();
  identities.get('customer-user-1').status = 'suspended';
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(services.authenticationService.login({ password: 'customer-owned-password' }), { code: 'INVALID_CREDENTIALS' });
  assert.equal(sessions.size, 0);
});

test('provider implementation errors are sanitized as service unavailable', async () => {
  const { provider } = fixture();
  provider.authenticate = async () => { throw new Error('private database host and password'); };
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(services.authenticationService.login({}), error =>
    error.code === 'CUSTOMER_IDENTITY_PROVIDER_UNAVAILABLE' &&
    error.message === 'Customer identity provider is unavailable.' &&
    !error.message.includes('private database'));
});

test('request context is forwarded without forwarding credentials or authorization headers', async () => {
  const { provider } = fixture();
  const seen = [];
  const originalAuthenticate = provider.authenticate;
  const originalVerify = provider.verifySession;
  const originalRevoke = provider.revokeSession;
  provider.authenticate = async (credentials, context) => {
    seen.push(context.request);
    return originalAuthenticate(credentials, context);
  };
  provider.verifySession = async (token, context) => {
    seen.push(context.request);
    return originalVerify(token, context);
  };
  provider.revokeSession = async (token, context) => {
    seen.push(context.request);
    return originalRevoke(token, context);
  };
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const request = { ipAddress: '127.0.0.1', userAgent: 'integration-test' };
  const login = await services.authenticationService.login({ password: 'customer-owned-password' }, request);
  await services.authenticationService.authenticate(login.token, request);
  await services.authenticationService.logout(login.token, request);
  assert.deepEqual(seen, [request, request, request]);
});


test('customer identity provider rejects missing and unsupported contract versions', () => {
  const { provider } = fixture();
  delete provider.contractVersion;
  assert.throws(() => validateCustomerIdentityProvider(provider), /contractVersion must equal 2.0.0/);
  provider.contractVersion = '0.9.0';
  assert.throws(() => validateCustomerIdentityProvider(provider), /contractVersion must equal 2.0.0/);
  provider.contractVersion = '1.0.0';
  assert.throws(() => validateCustomerIdentityProvider(provider), /contractVersion must equal 2.0.0/);
});


test('customer session verification requires the original authentication time', async () => {
  const { provider, sessions } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const login = await services.authenticationService.login({ password: 'customer-owned-password' });
  const originalAuthTime = login.authTime;
  assert.equal((await services.authenticationService.authenticate(login.token)).authTime, originalAuthTime);

  provider.verifySession = async () => ({
    subject: 'customer-user-1',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(await services.authenticationService.authenticate(login.token), null);
  assert.equal(sessions.size, 0);
});

test('customer session verification rejects future authentication timestamps', async () => {
  const { provider, sessions } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const login = await services.authenticationService.login({ password: 'customer-owned-password' });
  provider.verifySession = async () => ({
    subject: 'customer-user-1',
    authTime: new Date(Date.now() + 60_000).toISOString(),
    expiresAt: new Date(Date.now() + 120_000).toISOString(),
  });
  assert.equal(await services.authenticationService.authenticate(login.token), null);
  assert.equal(sessions.size, 0);
});


test('customer login requires the provider original authentication time', async () => {
  const { provider, sessions } = fixture();
  const authenticate = provider.authenticate;
  provider.authenticate = async (...args) => {
    const result = await authenticate(...args);
    const { authTime, ...withoutAuthTime } = result;
    return withoutAuthTime;
  };
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(
    services.authenticationService.login({ password: 'customer-owned-password' }),
    { code: 'INVALID_CUSTOMER_SESSION' },
  );
  assert.equal(sessions.size, 0);
});

test('customer login rejects future original authentication times', async () => {
  const { provider, sessions } = fixture();
  const authenticate = provider.authenticate;
  provider.authenticate = async (...args) => ({
    ...(await authenticate(...args)),
    authTime: new Date(Date.now() + 60_000).toISOString(),
  });
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(
    services.authenticationService.login({ password: 'customer-owned-password' }),
    { code: 'INVALID_CUSTOMER_SESSION' },
  );
  assert.equal(sessions.size, 0);
});

test('customer login rejects non-ISO authentication timestamps and revokes the session', async () => {
  const { provider, sessions } = fixture();
  const authenticate = provider.authenticate;
  provider.authenticate = async (...args) => ({
    ...(await authenticate(...args)),
    authTime: '2026-12-01',
  });
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(
    services.authenticationService.login({ password: 'customer-owned-password' }),
    { code: 'INVALID_CUSTOMER_SESSION' },
  );
  assert.equal(sessions.size, 0);
});

test('customer login rejects impossible calendar dates in original authentication time', async () => {
  const { provider, sessions } = fixture();
  const authenticate = provider.authenticate;
  provider.authenticate = async (...args) => ({
    ...(await authenticate(...args)),
    authTime: '2026-02-30T12:00:00.000Z',
  });
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(
    services.authenticationService.login({ password: 'customer-owned-password' }),
    { code: 'INVALID_CUSTOMER_SESSION' },
  );
  assert.equal(sessions.size, 0);
});


test('customer login rejects non-ISO and impossible session expiry timestamps and revokes the session', async () => {
  for (const expiresAt of ['tomorrow', '2026-12-01', '2026-02-30T12:00:00.000Z']) {
    const { provider, sessions } = fixture();
    const authenticate = provider.authenticate;
    provider.authenticate = async (...args) => ({ ...(await authenticate(...args)), expiresAt });
    const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
    await assert.rejects(
      services.authenticationService.login({ password: 'customer-owned-password' }),
      { code: 'INVALID_CUSTOMER_SESSION' },
    );
    assert.equal(sessions.size, 0);
  }
});

test('customer session verification rejects non-ISO and impossible expiry timestamps and revokes the session', async () => {
  for (const expiresAt of ['tomorrow', '2026-12-01', '2026-02-30T12:00:00.000Z']) {
    const { provider, sessions } = fixture();
    const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
    const login = await services.authenticationService.login({ password: 'customer-owned-password' });
    provider.verifySession = async () => ({
      subject: 'customer-user-1',
      authTime: login.authTime,
      expiresAt,
    });
    assert.equal(await services.authenticationService.authenticate(login.token), null);
    assert.equal(sessions.size, 0);
  }
});


test('delegated customer login returns a bounded MFA challenge and completes WebAuthn through account security', async () => {
  const { provider } = fixture();
  provider.authenticate = async () => ({ mfaRequired: true, challengeToken: 'c'.repeat(43), expiresIn: 300 });
  const calls = [];
  const accountSecurityService = {
    capabilities: { completeMfaLogin: true },
    async completeMfaLogin(token, proof, method, requestContext) {
      calls.push({ token, proof, method, requestContext });
      return { identity: { id: customerIdentityId('tenant-a', 'customer-user-1') },
        token: 'customer-mfa-session-token'.padEnd(48, 'x'),
        expiresAt: new Date(Date.now()+60_000).toISOString() };
    },
  };
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a', accountSecurityService });
  const challenge = await services.authenticationService.login({ email: 'person@example.com', password: 'customer-owned-password' });
  assert.deepEqual(challenge, { mfaRequired: true, challengeToken: 'c'.repeat(43), expiresIn: 300 });
  const response = { id: 'AQID', rawId: 'AQID', type: 'public-key',
    response: { clientDataJSON: 'AQID', authenticatorData: 'BAUG', signature: 'BwgJ' } };
  const session = await services.authenticationService.completeMfaLogin({
    challengeToken: challenge.challengeToken, method: 'webauthn', response,
  }, { ipAddress: '192.0.2.20', userAgent: 'synthetic-test' });
  assert.equal(calls[0].method, 'webauthn');
  assert.equal(calls[0].proof.response.signature, 'BwgJ');
  assert.equal(calls[0].requestContext.ipAddress, '192.0.2.20');
  assert.equal(session.identity.status, 'active');
});

test('delegated customer MFA challenge fails closed when account-security capability is absent', async () => {
  const { provider } = fixture();
  provider.authenticate = async () => ({ mfaRequired: true, challengeToken: 'c'.repeat(43), expiresIn: 300 });
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  await assert.rejects(services.authenticationService.login({}), { code: 'INVALID_CUSTOMER_MFA_CHALLENGE' });
});

test('delegated customer MFA challenge rejects malformed token and lifetime', async () => {
  const { provider } = fixture();
  provider.authenticate = async () => ({ mfaRequired: true, challengeToken: 'bad', expiresIn: 9999 });
  const services = createCustomerIdentityServices({
    provider, tenantId: 'tenant-a',
    accountSecurityService: { capabilities: { completeMfaLogin: true }, async completeMfaLogin() { return null; } },
  });
  await assert.rejects(services.authenticationService.login({}), { code: 'INVALID_CUSTOMER_MFA_CHALLENGE' });
});


test('HTTP MFA login route forwards WebAuthn assertions and issues a session only after provider success', async t => {
  const { createIdentityHttpServer } = await import('../src/http-server.mjs');
  let received;
  const identity = { id: customerIdentityId('tenant-a', 'customer-user-1'), email: 'person@example.com', status: 'active' };
  const token = 'customer-webauthn-session'.padEnd(48, 'x');
  const expiresAt = new Date(Date.now()+120_000).toISOString();
  const server = createIdentityHttpServer({
    identityService: { async getById() { return identity; } },
    authenticationService: {
      async login() { return { mfaRequired: true, challengeToken: 'c'.repeat(43), expiresIn: 300 }; },
      async completeMfaLogin(input, context) {
        received = { input, context };
        return { identity, token, expiresAt };
      },
      async authenticate() { return null; },
      async logout() { return true; },
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const first = await fetch(base + '/v1/sessions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.com', password: 'synthetic-password' }),
  });
  assert.equal(first.status, 202);
  assert.equal((await first.json()).mfaRequired, true);
  assert.equal(first.headers.get('set-cookie'), null);
  const response = { id: 'AQID', rawId: 'AQID', type: 'public-key',
    response: { clientDataJSON: 'AQID', authenticatorData: 'BAUG', signature: 'BwgJ' } };
  const second = await fetch(base + '/v1/sessions/mfa', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ challengeToken: 'c'.repeat(43), method: 'webauthn', response }),
  });
  assert.equal(second.status, 201);
  assert.equal(received.input.method, 'webauthn');
  assert.equal(received.input.response.response.signature, 'BwgJ');
  assert.match(second.headers.get('set-cookie'), /__Host-mdi_session=/);
});


test('delegated customer MFA session is revoked if the identity is suspended before response', async () => {
  const { provider } = fixture();
  let revoked = false;
  provider.getIdentity = async subject => ({ subject, email: 'person@example.com', status: 'suspended' });
  provider.revokeSession = async token => { revoked = token === 'customer-mfa-session-token'.padEnd(48, 'x'); return true; };
  const accountSecurityService = {
    capabilities: { completeMfaLogin: true },
    async completeMfaLogin() {
      return { identity: { id: customerIdentityId('tenant-a', 'customer-user-1') },
        token: 'customer-mfa-session-token'.padEnd(48, 'x'),
        expiresAt: new Date(Date.now()+60_000).toISOString() };
    },
  };
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a', accountSecurityService });
  assert.equal(await services.authenticationService.completeMfaLogin({
    challengeToken: 'c'.repeat(43), method: 'totp', code: '123456',
  }), null);
  assert.equal(revoked, true);
});


test('delegated authentication routes pending-deletion cancellation to the customer lifecycle authority', async () => {
  const { provider } = fixture();
  let received;
  const accountDeletionService = {
    async cancelPendingDeletion(input) {
      received = input;
      return { cancelled:true, identity:{id:customerIdentityId('tenant-a','customer-user-1'),status:'active'},
        token:'customer-recovered-session'.padEnd(48,'x'), expiresAt:new Date(Date.now()+60_000).toISOString() };
    },
  };
  const services = createCustomerIdentityServices({ provider, tenantId:'tenant-a', accountDeletionService });
  const result = await services.authenticationService.cancelPendingDeletion({
    email:'person@example.test',password:'synthetic password 123',mfaCode:'123456',requestId:'req-1',
  });
  assert.equal(received.email,'person@example.test');
  assert.equal(result.cancelled,true);
  assert.equal(result.identity.id,customerIdentityId('tenant-a','customer-user-1'));
});


test('customer identity decoder rejects encoded control characters before provider lookup', async () => {
  const { provider, calls } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const tenant = Buffer.from('tenant-a').toString('base64url');
  const subject = Buffer.from('customer\u0000user').toString('base64url');
  assert.equal(await services.identityService.getById(`mdi_ext_${tenant}.${subject}`), null);
  assert.equal(calls.some(([name]) => name === 'getIdentity'), false);
});
