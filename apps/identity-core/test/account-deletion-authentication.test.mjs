import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthenticationService } from '../src/authentication-service.mjs';
import { hashPassword } from '../src/passwords.mjs';

const email = 'recover@example.test';
const password = 'a sufficiently strong password';
const identity = { id: 'mdi_pending_recovery', email, status: 'pending_deletion' };

async function fixture(overrides = {}) {
  const passwordHash = await hashPassword(password);
  const calls = { mfa: 0, cancel: 0, sessions: 0, lookups: 0 };
  const record = { ...identity, passwordHash };
  const service = new AuthenticationService({
    identityRepository: {
      async findByEmail(value) { calls.lookups++; return value === email ? record : null; },
    },
    identityService: {
      async getById(id) { return id === identity.id ? { id, email } : null; },
    },
    sessions: {
      async create(id) {
        calls.sessions++;
        return { token: 'r'.repeat(40), expiresAt: new Date(Date.now() + 3600000).toISOString() };
      },
    },
    accountSecurityService: {
      async verifyCurrentMfa(id, code, options) {
        calls.mfa++;
        calls.mfaInput = { id, code, options };
        return { required: true, verified: code === '123456' };
      },
    },
    accountDeletionService: {
      async cancel(id, options) {
        calls.cancel++;
        calls.cancelInput = { id, options };
        return { cancelled: true, status: 'active', requiresNewSession: true };
      },
    },
    ...overrides,
  });
  return { service, calls, passwordHash };
}

test('real authentication service requires the correct password and current MFA before cancellation', async () => {
  const { service, calls } = await fixture();
  await assert.rejects(
    service.cancelPendingDeletion({ email, password: 'incorrect password', mfaCode: '123456' }),
    (error) => error.code === 'INVALID_DELETION_RECOVERY' && error.status === 401,
  );
  assert.equal(calls.mfa, 0);
  assert.equal(calls.cancel, 0);
  assert.equal(calls.sessions, 0);

  await assert.rejects(
    service.cancelPendingDeletion({ email, password, mfaCode: '000000' }),
    (error) => error.code === 'INVALID_DELETION_RECOVERY' && error.status === 401,
  );
  assert.equal(calls.mfa, 1);
  assert.deepEqual(calls.mfaInput.options, { allowPendingDeletion: true, method: 'totp' });
  assert.equal(calls.cancel, 0);
  assert.equal(calls.sessions, 0);
});

test('real authentication service cancels pending deletion and creates a fresh session only after recovery succeeds', async () => {
  const { service, calls } = await fixture();
  const result = await service.cancelPendingDeletion({
    email: '  RECOVER@EXAMPLE.TEST ',
    password,
    mfaCode: '123456',
    requestId: 'request-recovery-test',
  });
  assert.equal(result.identity.id, identity.id);
  assert.equal(result.token, 'r'.repeat(40));
  assert.equal(calls.cancel, 1);
  assert.deepEqual(calls.cancelInput, {
    id: identity.id,
    options: { requestId: 'request-recovery-test' },
  });
  assert.equal(calls.sessions, 1);
});

test('real authentication service does not create a session when the grace-period cancellation loses a race', async () => {
  const { service, calls } = await fixture({
    accountDeletionService: {
      async cancel() { calls.cancel++; return { cancelled: false }; },
    },
  });
  await assert.rejects(
    service.cancelPendingDeletion({ email, password, mfaCode: '123456' }),
    (error) => error.code === 'INVALID_DELETION_RECOVERY' && error.status === 401,
  );
  assert.equal(calls.cancel, 1);
  assert.equal(calls.sessions, 0);
});

test('real authentication service uses the same generic recovery error for unknown and non-pending accounts', async () => {
  const { service, calls } = await fixture({
    identityRepository: {
      async findByEmail(value) {
        calls.lookups++;
        if (value === email) return { ...identity, status: 'active', passwordHash: 'not-used' };
        return null;
      },
    },
  });
  for (const candidate of ['missing@example.test', email]) {
    await assert.rejects(
      service.cancelPendingDeletion({ email: candidate, password, mfaCode: '123456' }),
      (error) => error.code === 'INVALID_DELETION_RECOVERY' && error.status === 401,
    );
  }
  assert.equal(calls.sessions, 0);
  assert.equal(calls.cancel, 0);
});
