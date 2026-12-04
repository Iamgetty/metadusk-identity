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


test('first-party MFA enrollment serializes identity state before replacing pending challenges', async () => {
  const calls = [];
  const client = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('SELECT id,email_normalized FROM identities')) {
        return { rows: [{ id: 'mdi_test_identity', email_normalized: 'person@example.com' }], rowCount: 1 };
      }
      if (sql.includes('SELECT 1 FROM identity_mfa_credentials')) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 1 };
    },
    release() { calls.push({ sql: 'RELEASE' }); },
  };
  const service = createFirstPartyAccountSecurityService({
    pool: { connect: async () => client, query: async () => ({ rows: [] }) },
    identityRepository: {},
    sessions: {},
    encryptionKey: randomBytes(32),
    emailDelivery: {
      async sendPasswordReset() {},
      async sendEmailVerification() {},
      async healthCheck() { return true; },
    },
  });
  const enrollment = await service.beginMfaEnrollment('mdi_test_identity', 'totp');
  assert.equal(enrollment.method, 'totp');
  assert.match(enrollment.provisioningUri, /^otpauth:\/\/totp\//);
  assert.equal(calls[0].sql, 'BEGIN');
  assert.match(calls[1].sql, /FOR UPDATE/);
  assert.match(calls[2].sql, /identity_mfa_credentials/);
  assert.match(calls[3].sql, /DELETE FROM identity_mfa_enrollments/);
  assert.match(calls[4].sql, /INSERT INTO identity_mfa_enrollments/);
  assert.equal(calls[5].sql, 'COMMIT');
  assert.equal(calls.at(-1).sql, 'RELEASE');
});

test('email verification cannot activate a suspended identity', async () => {
  const calls = [];
  const client = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('SELECT t.identity_id')) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  const service = createFirstPartyAccountSecurityService({
    pool: { connect: async () => client, query: async () => ({ rows: [] }) },
    identityRepository: {},
    sessions: {},
    encryptionKey: randomBytes(32),
    emailDelivery: {
      async sendPasswordReset() {},
      async sendEmailVerification() {},
      async healthCheck() { return true; },
    },
  });
  assert.deepEqual(await service.completeEmailVerification('v'.repeat(43)), { verified: false });
  assert.equal(calls.includes('COMMIT'), true);
  assert.equal(calls.some(sql => sql.startsWith('UPDATE identities')), false);
});


test('password reset revokes refresh-token families as well as sessions and access tokens', async () => {
  const calls = [];
  const client = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('SELECT t.identity_id')) return { rows: [{ identity_id: 'mdi_test_identity' }], rowCount: 1 };
      if (sql.startsWith('UPDATE identities')) return { rows: [{ id: 'mdi_test_identity' }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const service = createFirstPartyAccountSecurityService({
    pool: { connect: async () => client, query: async () => ({ rows: [] }) },
    identityRepository: {},
    sessions: {},
    encryptionKey: randomBytes(32),
    emailDelivery: {
      async sendPasswordReset() {},
      async sendEmailVerification() {},
      async healthCheck() { return true; },
    },
  });
  const result = await service.completePasswordReset('r'.repeat(43), 'a new sufficiently long password');
  assert.deepEqual(result, { completed: true });
  assert.equal(calls.some(({ sql }) => sql.includes('UPDATE oauth_refresh_tokens SET revoked_at')), true);
  assert.equal(calls.some(({ sql }) => sql.includes('INSERT INTO oauth_token_revocations')), true);
  assert.equal(calls.some(({ sql }) => sql.includes('UPDATE identity_sessions SET revoked_at')), true);
});
