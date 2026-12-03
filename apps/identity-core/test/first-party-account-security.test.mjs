import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { AuthenticationService } from '../src/authentication-service.mjs';
import { createFirstPartyAccountSecurityService } from '../src/first-party-account-security.mjs';
import { hashPassword } from '../src/passwords.mjs';

test('first-party MFA pauses password login before issuing a session', async () => {
  const passwordHash = await hashPassword('a sufficiently long test password');
  const record = { id: 'mdi_test_identity', email: 'person@example.com', displayName: 'Person', status: 'active', passwordHash };
  let sessionCreates = 0;
  const service = new AuthenticationService({
    identityRepository: { async findByEmail() { return record; }, async findById() { return record; } },
    identityService: { async getById() { return { id: record.id, email: record.email }; } },
    sessions: { async create() { sessionCreates++; return { token: 'x'.repeat(43), expiresAt: new Date(Date.now()+3600000).toISOString() }; } },
    accountSecurityService: {
      async isMfaEnabled(id) { assert.equal(id, record.id); return true; },
      async createMfaLoginChallenge(id) { return { mfaRequired: true, challengeToken: 'c'.repeat(43), expiresIn: 300 }; },
      async completeMfaLogin(token, code) { assert.equal(token, 'c'.repeat(43)); assert.equal(code, '123456'); return { identity: record, token: 'x'.repeat(43), expiresAt: new Date(Date.now()+3600000).toISOString() }; },
    },
  });
  const result = await service.login({ email: record.email, password: 'a sufficiently long test password' });
  assert.equal(result.mfaRequired, true);
  assert.equal(sessionCreates, 0);
  const completed = await service.completeMfaLogin(result.challengeToken, '123456');
  assert.deepEqual(completed.identity, { id: record.id, email: record.email });
});

test('invalid MFA login challenge does not issue a session', async () => {
  const service = new AuthenticationService({
    identityRepository: { async findByEmail() { return null; }, async findById() { return null; } },
    identityService: { async getById() { return null; } },
    sessions: { async create() { throw new Error('must not issue a session'); } },
    accountSecurityService: { async completeMfaLogin() { return null; } },
  });
  assert.equal(await service.completeMfaLogin('invalid', '000000'), null);
});


test('first-party account-security readiness fails closed when email delivery is unhealthy', async () => {
  const createService = healthCheck => createFirstPartyAccountSecurityService({
    pool: { async query() { return { rows: [] }; } },
    identityRepository: {},
    sessions: {},
    encryptionKey: randomBytes(32),
    emailDelivery: {
      async sendPasswordReset() {},
      async sendEmailVerification() {},
      healthCheck,
    },
  });

  assert.equal(await createService(async () => true).healthCheck(), true);
  assert.equal(await createService(async () => false).healthCheck(), false);
  assert.equal(await createService(async () => undefined).healthCheck(), false);
  await assert.rejects(createService(async () => { throw new Error('provider unavailable'); }).healthCheck(), /provider unavailable/);
});


test('first-party account security exposes idempotent key cleanup without mutating caller-owned key material', () => {
  const encryptionKey = randomBytes(32);
  const original = Buffer.from(encryptionKey);
  const service = createFirstPartyAccountSecurityService({
    pool: { async query() { return { rows: [] }; } },
    identityRepository: {},
    sessions: {},
    encryptionKey,
    emailDelivery: {
      async sendPasswordReset() {},
      async sendEmailVerification() {},
      async healthCheck() { return true; },
    },
  });
  assert.equal(typeof service.close, 'function');
  assert.doesNotThrow(() => service.close());
  assert.doesNotThrow(() => service.close());
  assert.deepEqual(encryptionKey, original);
});
