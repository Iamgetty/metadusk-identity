import test from 'node:test';
import assert from 'node:assert/strict';
import { runCustomerAccountSecurityConformance } from '../src/customer-account-security-conformance.mjs';

function fixture({ ignoreTenant = false } = {}) {
  const state = {
    resetUsed: false, verificationUsed: false, challengeUsed: false,
    disableUsed: false, resetSessionValid: true, mfaSessionValid: true,
    resetSubject: null, verifiedSubject: null,
    challenge: 'synthetic-mfa-challenge',
  };
  const provider = {
    async requestPasswordReset() { return undefined; },
    async requestEmailVerification() { return undefined; },
    async completePasswordReset(input, context) {
      if ((!ignoreTenant && context.tenantId !== 'mdi-conformance-security') ||
          input.token !== 'synthetic-password-reset-token-123456' || state.resetUsed) return false;
      state.resetUsed = true;
      state.resetSubject = 'synthetic-security-user';
      state.resetSessionValid = false;
      return true;
    },
    async completeEmailVerification(input, context) {
      if (context.tenantId !== 'mdi-conformance-security' ||
          input.token !== 'synthetic-email-verification-token-123456' || state.verificationUsed) return false;
      state.verificationUsed = true;
      state.verifiedSubject = 'synthetic-security-user';
      return true;
    },
    async beginMfaEnrollment(subject, method, context) {
      if (context.tenantId !== 'mdi-conformance-security' || method !== 'totp') return null;
      return { challengeId: state.challenge, provisioningUri: 'otpauth://totp/synthetic-security-user?secret=ABCDEFGHIJKLMNOP' };
    },
    async confirmMfaEnrollment(subject, challengeId, proof, context) {
      if (context.tenantId !== 'mdi-conformance-security' || subject !== 'synthetic-security-user' ||
          challengeId !== state.challenge || proof !== '123456' || state.challengeUsed) return false;
      state.challengeUsed = true;
      return true;
    },
    async disableMfa(subject, method, proof, context) {
      if (context.tenantId !== 'mdi-conformance-security' || subject !== 'synthetic-security-user' ||
          method !== 'totp' || proof !== '654321' || state.disableUsed) return false;
      state.disableUsed = true;
      state.mfaSessionValid = false;
      return true;
    },
  };
  const fixtures = {
    passwordResetToken: 'synthetic-password-reset-token-123456',
    expiredPasswordResetToken: 'synthetic-expired-password-reset-token-123456',
    emailVerificationToken: 'synthetic-email-verification-token-123456',
    newPassword: 'synthetic test password 123',
    totpProof: '123456',
    totpDisableProof: '654321',
    expiredMfaChallengeId: 'synthetic-expired-mfa-challenge',
  };
  return {
    provider, state, fixtures,
    checkPasswordResetSubject: async () => state.resetSubject,
    checkEmailVerificationSubject: async () => state.verifiedSubject,
    checkSessionAfterPasswordReset: async () => state.resetSessionValid,
    checkSessionsAfterMfaDisable: async () => state.mfaSessionValid,
  };
}

test('customer account-security conformance verifies recovery, tenant binding, replay and session revocation', async () => {
  const f = fixture();
  const report = await runCustomerAccountSecurityConformance({
    provider: f.provider,
    tenantId: 'mdi-conformance-security',
    expectedSubject: 'synthetic-security-user',
    email: 'security-user@example.test',
    unknownEmail: 'unknown-user@example.test',
    fixtures: f.fixtures,
    checkPasswordResetSubject: f.checkPasswordResetSubject,
    checkEmailVerificationSubject: f.checkEmailVerificationSubject,
    checkSessionAfterPasswordReset: f.checkSessionAfterPasswordReset,
    checkSessionsAfterMfaDisable: f.checkSessionsAfterMfaDisable,
    allowTestWrites: true,
  });
  assert.equal(report.passed, true, JSON.stringify(report.checks));
  assert.equal(report.checks.length, 22);
  assert.equal(JSON.stringify(report).includes(f.fixtures.passwordResetToken), false);
  assert.equal(JSON.stringify(report).includes('mdi-conformance-security'), false);
});

test('customer account-security conformance rejects providers that ignore tenant context', async () => {
  const f = fixture({ ignoreTenant: true });
  const report = await runCustomerAccountSecurityConformance({
    provider: f.provider,
    tenantId: 'mdi-conformance-security',
    expectedSubject: 'synthetic-security-user',
    email: 'security-user@example.test',
    unknownEmail: 'unknown-user@example.test',
    fixtures: f.fixtures,
    checkPasswordResetSubject: f.checkPasswordResetSubject,
    checkEmailVerificationSubject: f.checkEmailVerificationSubject,
    checkSessionAfterPasswordReset: f.checkSessionAfterPasswordReset,
    checkSessionsAfterMfaDisable: f.checkSessionsAfterMfaDisable,
    allowTestWrites: true,
  });
  assert.equal(report.checks.find(check => check.id === 'password-reset-tenant-binding').passed, false);
  assert.equal(report.passed, false);
});

test('customer account-security conformance refuses writes without explicit synthetic authorization', async () => {
  const f = fixture();
  const report = await runCustomerAccountSecurityConformance({
    provider: f.provider,
    tenantId: 'customer-production-tenant',
    expectedSubject: 'real-customer',
    email: 'customer@example.com',
    unknownEmail: 'unknown-customer@example.test',
    fixtures: f.fixtures,
    checkPasswordResetSubject: f.checkPasswordResetSubject,
    checkEmailVerificationSubject: f.checkEmailVerificationSubject,
    checkSessionAfterPasswordReset: f.checkSessionAfterPasswordReset,
    checkSessionsAfterMfaDisable: f.checkSessionsAfterMfaDisable,
    allowTestWrites: true,
  });
  assert.equal(report.passed, false);
  assert.equal(f.state.resetUsed, false);
});
