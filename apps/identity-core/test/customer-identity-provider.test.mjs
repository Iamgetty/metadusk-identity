import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerIdentityServices, customerIdentityId } from '../src/customer-identity-provider.mjs';

function fixture() {
  const identities = new Map([['customer-user-1', {
    subject: 'customer-user-1', email: 'person@example.com', displayName: 'Customer User', status: 'active',
  }]]);
  const sessions = new Map();
  const calls = [];
  const provider = {
    async authenticate(credentials, context) {
      calls.push(['authenticate', context.tenantId]);
      assert.equal(credentials.password, 'customer-owned-password');
      const sessionToken = 'customer-session-token-'.padEnd(48, 'x');
      sessions.set(sessionToken, 'customer-user-1');
      return { subject: 'customer-user-1', sessionToken, expiresAt: new Date(Date.now() + 60_000).toISOString() };
    },
    async verifySession(token, context) {
      calls.push(['verifySession', context.tenantId]);
      const subject = sessions.get(token);
      return subject ? { subject, expiresAt: new Date(Date.now() + 60_000).toISOString() } : null;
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

test('inactive customer identities cannot authenticate or retain active sessions', async () => {
  const { provider, identities } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const login = await services.authenticationService.login({ password: 'customer-owned-password' });
  identities.get('customer-user-1').status = 'suspended';
  assert.equal(await services.authenticationService.authenticate(login.token), null);
});

test('provider contract is validated before adapter use', () => {
  assert.throws(() => createCustomerIdentityServices({ provider: {}, tenantId: 'tenant-a' }), /must implement authenticate/);
  assert.throws(() => createCustomerIdentityServices({ provider: {}, tenantId: 'invalid tenant' }), /tenant identifier/);
});

test('customer profile updates are delegated without creating a local identity record', async () => {
  const { provider, calls } = fixture();
  const services = createCustomerIdentityServices({ provider, tenantId: 'tenant-a' });
  const id = customerIdentityId('tenant-a', 'customer-user-1');
  const updated = await services.identityService.updateProfile(id, { displayName: 'Updated by customer store' });
  assert.equal(updated.displayName, 'Updated by customer store');
  assert.ok(calls.some(([name]) => name === 'updateProfile'));
});
