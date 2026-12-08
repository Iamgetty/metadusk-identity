import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runCustomerAccountSecurityConformance } from '../src/customer-account-security-conformance.mjs';

function fixture({ ignoreTenant = false } = {}) {
  const recoveryCode = 'A1B2-C3D4-E5F6-7788';
  const recoveryCodeHash = createHash('sha256').update(recoveryCode.replaceAll('-', '')).digest('hex');
  const state = {
    recoveryCodeHash, recoveryCodeUsed: false,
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
    async completeMfaLogin(input, context) {
      if ((!ignoreTenant && context.tenantId !== 'mdi-conformance-security') ||
          input.method !== 'recovery_code' || input.proof !== recoveryCode ||
          !['a'.repeat(43), 'b'.repeat(43)].includes(input.challengeToken) || state.recoveryCodeUsed) return null;
      state.recoveryCodeUsed = true;
      return { subject: 'synthetic-security-user', sessionToken: 'synthetic-recovery-session-token'.padEnd(48, 'x'),
        expiresAt: new Date(Date.now()+60_000).toISOString(), authTime: new Date(Date.now()-1_000).toISOString() };
    },
    async getIdentity(subject, context) {
      if (!ignoreTenant && context.tenantId !== 'mdi-conformance-security') return null;
      return subject === 'synthetic-security-user' ? { subject, status: 'active' } : null;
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
    recoveryCode,
    recoveryChallengeTokenA: 'a'.repeat(43),
    recoveryChallengeTokenB: 'b'.repeat(43),
  };
  return {
    provider, state, fixtures,
    checkPasswordResetSubject: async () => state.resetSubject,
    checkEmailVerificationSubject: async () => state.verifiedSubject,
    checkSessionAfterPasswordReset: async () => state.resetSessionValid,
    checkSessionsAfterMfaDisable: async () => state.mfaSessionValid,
    checkRecoveryCodeStoredAsVerifier: async code => state.recoveryCodeHash === createHash('sha256').update(code.replaceAll('-', '')).digest('hex'),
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
    checkRecoveryCodeStoredAsVerifier: f.checkRecoveryCodeStoredAsVerifier,
    allowTestWrites: true,
  });
  assert.equal(report.passed, true, JSON.stringify(report.checks));
  assert.equal(report.checks.length, 26);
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
    checkRecoveryCodeStoredAsVerifier: f.checkRecoveryCodeStoredAsVerifier,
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
    checkRecoveryCodeStoredAsVerifier: f.checkRecoveryCodeStoredAsVerifier,
    allowTestWrites: true,
  });
  assert.equal(report.passed, false);
  assert.equal(f.state.resetUsed, false);
});
