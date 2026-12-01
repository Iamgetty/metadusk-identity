import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryIdentityRepository } from '../src/identity-repository.mjs';
import { IdentityService } from '../src/identity-service.mjs';
import { InMemorySessionService } from '../src/session-service.mjs';
import { AuthenticationService } from '../src/authentication-service.mjs';
import { createIdentityHttpServer } from '../src/http-server.mjs';

function setup() {
  const repository = new InMemoryIdentityRepository();
  const sessions = new InMemorySessionService({ ttlSeconds: 60 });
  const identities = new IdentityService(repository, {
    onStatusChange: async (identityId) => sessions.revokeAllForIdentity(identityId),
  });
  const authentication = new AuthenticationService({ identityRepository: repository, identityService: identities, sessions });
  return { repository, identities, sessions, authentication };
}

test('registration normalizes email and never exposes password hashes', async () => {
  const { identities, repository } = setup();
  const identity = await identities.register({ email: ' USER@Example.COM ', displayName: 'User', password: 'correct horse battery' });
  assert.match(identity.id, /^mdi_[a-f0-9]{32}$/);
  assert.equal(identity.email, 'user@example.com');
  assert.equal(identity.status, 'active');
  assert.equal(Object.hasOwn(identity, 'passwordHash'), false);
  assert.match((await repository.findById(identity.id)).passwordHash, /^scrypt\$/);
});

test('registration rejects invalid email, short password and duplicate accounts', async () => {
  const { identities } = setup();
  await assert.rejects(identities.register({ email: 'bad', displayName: 'User', password: 'correct horse battery' }), { code: 'INVALID_EMAIL' });
  await assert.rejects(identities.register({ email: 'u@example.com', displayName: 'User', password: 'short' }), { code: 'INVALID_PASSWORD' });
  await identities.register({ email: 'u@example.com', displayName: 'User', password: 'correct horse battery' });
  await assert.rejects(identities.register({ email: 'U@example.com', displayName: 'Other', password: 'correct horse battery' }), { code: 'IDENTITY_EXISTS' });
});

test('login creates opaque session and profile can be updated', async () => {
  const { identities, authentication } = setup();
  const created = await identities.register({ email: 'u@example.com', displayName: 'User', password: 'correct horse battery' });
  const session = await authentication.login({ email: 'u@example.com', password: 'correct horse battery' });
  assert.equal(session.identity.id, created.id);
  assert.ok(session.token.length >= 40);
  assert.equal((await authentication.authenticate(session.token)).identity.id, created.id);
  assert.equal((await identities.updateProfile(created.id, { displayName: 'New Name' })).displayName, 'New Name');
});

test('invalid credentials and suspended identities cannot authenticate', async () => {
  const { identities, authentication } = setup();
  const identity = await identities.register({ email: 'u@example.com', displayName: 'User', password: 'correct horse battery' });
  await assert.rejects(authentication.login({ email: 'u@example.com', password: 'wrong password' }), { code: 'INVALID_CREDENTIALS' });
  await identities.setStatus(identity.id, 'suspended');
  await assert.rejects(authentication.login({ email: 'u@example.com', password: 'correct horse battery' }), { code: 'INVALID_CREDENTIALS' });
});

test('session expiry and revocation are enforced', () => {
  let now = 1_000_000;
  const sessions = new InMemorySessionService({ ttlSeconds: 60, now: () => now });
  const session = sessions.create('mdi_0123456789abcdef0123456789abcdef');
  assert.ok(sessions.get(session.token));
  assert.equal(sessions.revoke(session.token), true);
  assert.equal(sessions.get(session.token), null);
  const next = sessions.create('mdi_0123456789abcdef0123456789abcdef');
  now += 61_000;
  assert.equal(sessions.get(next.token), null);
});

test('HTTP server exposes registration, login, profile and logout', async (t) => {
  const services = setup();
  const server = createIdentityHttpServer({ identityService: services.identities, authenticationService: services.authentication });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;
  const register = await fetch(`${base}/v1/identities`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'api@example.com', displayName: 'API User', password: 'correct horse battery' }),
  });
  assert.equal(register.status, 201);
  const login = await fetch(`${base}/v1/sessions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'api@example.com', password: 'correct horse battery' }),
  });
  assert.equal(login.status, 201);
  const { session } = await login.json();
  const profile = await fetch(`${base}/v1/identities/me`, { headers: { authorization: `Bearer ${session.token}` } });
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).identity.email, 'api@example.com');
  const logout = await fetch(`${base}/v1/sessions/current`, { method: 'DELETE', headers: { authorization: `Bearer ${session.token}` } });
  assert.equal(logout.status, 204);
});


test('suspension revokes existing sessions so reactivation cannot revive them', async () => {
  const { identities, authentication } = setup();
  const identity = await identities.register({ email: 'lifecycle@example.test', displayName: 'Lifecycle', password: 'correct horse battery' });
  const session = await authentication.login({ email: 'lifecycle@example.test', password: 'correct horse battery' });
  await identities.setStatus(identity.id, 'suspended');
  await identities.setStatus(identity.id, 'active');
  assert.equal(await authentication.authenticate(session.token), null);
});

test('HTTP API accepts bounded verification evidence payloads and rejects oversized JSON bodies', async (t) => {
  const services = setup();
  const server = createIdentityHttpServer({ identityService: services.identities, authenticationService: services.authentication });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const largeEvidenceMetadata = await fetch(`${base}/v1/identities`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'large-payload@example.test',
      displayName: 'Large Payload',
      password: 'correct horse battery',
      evidenceMetadata: 'x'.repeat(32 * 1024),
    }),
  });
  assert.equal(largeEvidenceMetadata.status, 201);
  const oversized = await fetch(`${base}/v1/identities`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'oversized-payload@example.test',
      displayName: 'Oversized Payload',
      password: 'correct horse battery',
      evidenceMetadata: 'x'.repeat(2 * 1024 * 1024 + 1),
    }),
  });
  assert.equal(oversized.status, 413);
});
