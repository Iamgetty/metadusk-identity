import { randomUUID } from 'node:crypto';
import { createCustomerAccountSecurityServices } from './customer-account-security.mjs';
import { customerIdentityId } from './customer-identity-provider.mjs';

/**
 * Exercises recovery, verification and TOTP lifecycle guarantees against an
 * isolated customer-owned provider. Tokens must come from a synthetic mail
 * sink; session callbacks must inspect only the synthetic test identity.
 */
export async function runCustomerAccountSecurityConformance({
  provider,
  tenantId,
  expectedSubject,
  email,
  unknownEmail,
  fixtures,
  checkPasswordResetSubject,
  checkEmailVerificationSubject,
  checkSessionAfterPasswordReset,
  checkSessionsAfterMfaDisable,
  checkRecoveryCodeStoredAsVerifier,
  allowTestWrites = false,
}) {
  const checks = [];
  const runId = randomUUID();
  const record = (id, passed, detail) => checks.push(Object.freeze({ id, passed: passed === true, detail }));
  const report = () => Object.freeze({
    runId,
    passed: checks.length > 0 && checks.every(item => item.passed),
    checks: Object.freeze([...checks]),
  });
  const requiredFixtures = [
    'passwordResetToken', 'expiredPasswordResetToken', 'emailVerificationToken',
    'newPassword', 'totpProof', 'totpDisableProof', 'expiredMfaChallengeId', 'recoveryCode', 'recoveryChallengeTokenA', 'recoveryChallengeTokenB',
  ];
  if (allowTestWrites !== true || typeof tenantId !== 'string' ||
      !tenantId.startsWith('mdi-conformance-') ||
      typeof expectedSubject !== 'string' ||
      !/^(?:synthetic|conformance)-[A-Za-z0-9._:-]{1,100}$/.test(expectedSubject) ||
      typeof email !== 'string' || !email.endsWith('.test') ||
      typeof unknownEmail !== 'string' || !unknownEmail.endsWith('.test') || unknownEmail === email ||
      !fixtures || typeof fixtures !== 'object' ||
      requiredFixtures.some(name => typeof fixtures[name] !== 'string' || !fixtures[name])) {
    record('isolated-test-write-authorization', false,
      'Explicit write authorization, reserved synthetic tenant/identity/email and all synthetic token fixtures are required.');
    return report();
  }
  if (typeof checkPasswordResetSubject !== 'function' ||
      typeof checkEmailVerificationSubject !== 'function' ||
      typeof checkSessionAfterPasswordReset !== 'function' ||
      typeof checkSessionsAfterMfaDisable !== 'function' ||
      typeof checkRecoveryCodeStoredAsVerifier !== 'function') {
    record('session-revocation-observation', false,
      'Callbacks that verify session revocation and hashed recovery-code storage are required.');
    return report();
  }
  record('isolated-test-write-authorization', true,
    'Explicit write authorization and reserved synthetic test identifiers were verified.');

  let services;
  let foreignServices;
  let identityId;
  let foreignIdentityId;
  let otherIdentityId;
  try {
    services = createCustomerAccountSecurityServices({ provider, tenantId });
    const foreignTenantId = 'mdi-conformance-foreign-' + randomUUID();
    foreignServices = createCustomerAccountSecurityServices({ provider, tenantId: foreignTenantId });
    identityId = customerIdentityId(tenantId, expectedSubject);
    foreignIdentityId = customerIdentityId(foreignTenantId, expectedSubject);
    otherIdentityId = customerIdentityId(tenantId, 'synthetic-other-' + randomUUID());
  } catch {
    record('provider-contract', false, 'The customer account-security provider or synthetic tenant is invalid.');
    return report();
  }
  record('provider-contract', true, 'Customer account-security adapter initialized for isolated synthetic tenants.');

  const invoke = async operation => {
    try { return await operation(); } catch { return null; }
  };
  const falseResult = value => value === null || value === undefined || value === false || value?.completed === false ||
    value?.verified === false || value?.enabled === false || value?.disabled === false;

  const resetRequest = await invoke(() => services.requestPasswordReset(email));
  const unknownResetRequest = await invoke(() => services.requestPasswordReset(unknownEmail));
  const verificationRequest = await invoke(() => services.requestEmailVerification(identityId));
  record('generic-recovery-responses',
    resetRequest?.accepted === true && unknownResetRequest?.accepted === true &&
    JSON.stringify(resetRequest) === JSON.stringify(unknownResetRequest) && verificationRequest?.accepted === true,
    'Password-reset and email-verification requests return the same non-enumerating accepted response shape.');

  const crossTenantReset = await invoke(() =>
    foreignServices.completePasswordReset(fixtures.passwordResetToken, fixtures.newPassword));
  record('password-reset-tenant-binding', falseResult(crossTenantReset),
    'A password-reset token issued in the test tenant is rejected in a different tenant.');

  const resetAsVerification = await invoke(() =>
    services.completeEmailVerification(fixtures.passwordResetToken));
  const verificationAsReset = await invoke(() =>
    services.completePasswordReset(fixtures.emailVerificationToken, fixtures.newPassword));
  record('recovery-token-purpose-binding',
    falseResult(resetAsVerification) && falseResult(verificationAsReset),
    'Password-reset and email-verification tokens cannot be exchanged across purposes.');

  const expiredReset = await invoke(() =>
    services.completePasswordReset(fixtures.expiredPasswordResetToken, fixtures.newPassword));
  record('password-reset-expiry', falseResult(expiredReset),
    'An expired password-reset token is rejected.');

  const resetAttempts = await Promise.all([
    invoke(() => services.completePasswordReset(fixtures.passwordResetToken, fixtures.newPassword)),
    invoke(() => services.completePasswordReset(fixtures.passwordResetToken, fixtures.newPassword)),
  ]);
  const resetSuccesses = resetAttempts.filter(value => value?.completed === true).length;
  record('password-reset-single-use-concurrency', resetSuccesses === 1,
    'Concurrent redemption of one password-reset token succeeds exactly once.');
  const resetReplay = await invoke(() =>
    services.completePasswordReset(fixtures.passwordResetToken, fixtures.newPassword));
  record('password-reset-replay', falseResult(resetReplay),
    'A successfully redeemed password-reset token cannot be replayed.');

  const resetSubject = await invoke(() => checkPasswordResetSubject());
  record('password-reset-subject-binding', resetSubject === expectedSubject,
    'Password reset changes only the identity bound to the synthetic reset token.');
  const sessionAfterReset = await invoke(() => checkSessionAfterPasswordReset());
  record('password-reset-session-revocation', sessionAfterReset === false,
    'A pre-existing synthetic session is no longer valid after password reset.');

  const crossTenantVerification = await invoke(() =>
    foreignServices.completeEmailVerification(fixtures.emailVerificationToken));
  record('email-verification-tenant-binding', falseResult(crossTenantVerification),
    'An email-verification token issued in the test tenant is rejected in a different tenant.');

  const verificationAttempts = await Promise.all([
    invoke(() => services.completeEmailVerification(fixtures.emailVerificationToken)),
    invoke(() => services.completeEmailVerification(fixtures.emailVerificationToken)),
  ]);
  const verificationSuccesses = verificationAttempts.filter(value => value?.verified === true).length;
  record('email-verification-single-use-concurrency', verificationSuccesses === 1,
    'Concurrent redemption of one email-verification token succeeds exactly once.');
  const verifiedSubject = await invoke(() => checkEmailVerificationSubject());
  record('email-verification-subject-binding', verifiedSubject === expectedSubject,
    'Email verification applies only to the identity and email bound to the synthetic token.');
  const verificationReplay = await invoke(() =>
    services.completeEmailVerification(fixtures.emailVerificationToken));
  record('email-verification-replay', falseResult(verificationReplay),
    'A successfully redeemed email-verification token cannot be replayed.');

  const enrollment = await invoke(() => services.beginMfaEnrollment(identityId, 'totp'));
  const challengeId = enrollment?.challengeId;
  record('mfa-enrollment-challenge', typeof challengeId === 'string',
    'The provider issues a challenge for the synthetic identity and requested MFA method.');

  const foreignChallenge = typeof challengeId === 'string'
    ? await invoke(() => foreignServices.confirmMfaEnrollment(
      foreignIdentityId, challengeId, fixtures.totpProof))
    : null;
  const otherSubjectChallenge = typeof challengeId === 'string'
    ? await invoke(() => services.confirmMfaEnrollment(otherIdentityId, challengeId, fixtures.totpProof))
    : null;
  record('mfa-challenge-tenant-subject-binding', falseResult(foreignChallenge) && falseResult(otherSubjectChallenge),
    'An MFA challenge issued for one tenant/subject is rejected for both a foreign tenant and a different subject in the same tenant.');

  const expiredChallenge = await invoke(() => services.confirmMfaEnrollment(
    identityId, fixtures.expiredMfaChallengeId, fixtures.totpProof));
  record('mfa-challenge-expiry', falseResult(expiredChallenge),
    'An expired MFA enrollment challenge is rejected.');

  const enrollmentAttempts = typeof challengeId === 'string'
    ? await Promise.all([
      invoke(() => services.confirmMfaEnrollment(identityId, challengeId, fixtures.totpProof)),
      invoke(() => services.confirmMfaEnrollment(identityId, challengeId, fixtures.totpProof)),
    ])
    : [];
  const enrollmentSuccesses = enrollmentAttempts.filter(value => value?.enabled === true).length;
  record('mfa-enrollment-single-use-concurrency', enrollmentSuccesses === 1,
    'Concurrent confirmation of one MFA enrollment challenge enables MFA exactly once.');
  const enrollmentReplay = typeof challengeId === 'string'
    ? await invoke(() => services.confirmMfaEnrollment(identityId, challengeId, fixtures.totpProof))
    : null;
  record('mfa-enrollment-replay', falseResult(enrollmentReplay),
    'An MFA enrollment challenge cannot be replayed after successful confirmation.');

  const recoveryStorage = await invoke(() => checkRecoveryCodeStoredAsVerifier(fixtures.recoveryCode));
  record('recovery-code-hash-storage', recoveryStorage === true,
    'Recovery codes are stored only as one-way verifiers, not plaintext.');
  const foreignRecovery = await invoke(() => foreignServices.completeMfaLogin(
    fixtures.recoveryChallengeTokenA, fixtures.recoveryCode, 'recovery_code'));
  record('recovery-code-tenant-binding', falseResult(foreignRecovery),
    'A recovery code and login challenge cannot be redeemed from another tenant.');
  const recoveryAttempts = await Promise.all([
    invoke(() => services.completeMfaLogin(fixtures.recoveryChallengeTokenA, fixtures.recoveryCode, 'recovery_code')),
    invoke(() => services.completeMfaLogin(fixtures.recoveryChallengeTokenB, fixtures.recoveryCode, 'recovery_code')),
  ]);
  const recoverySuccesses = recoveryAttempts.filter(value => value?.token).length;
  record('recovery-code-single-use-concurrency', recoverySuccesses === 1,
    'Concurrent use of one recovery code across distinct synthetic login challenges creates exactly one session.');
  const recoveryReplay = await invoke(() => services.completeMfaLogin(
    fixtures.recoveryChallengeTokenA, fixtures.recoveryCode, 'recovery_code'));
  record('recovery-code-replay', falseResult(recoveryReplay),
    'A successfully consumed recovery code cannot be replayed.');

  const disableAttempts = await Promise.all([
    invoke(() => services.disableMfa(identityId, 'totp', fixtures.totpDisableProof)),
    invoke(() => services.disableMfa(identityId, 'totp', fixtures.totpDisableProof)),
  ]);
  const disableSuccesses = disableAttempts.filter(value => value?.disabled === true).length;
  record('totp-step-up-single-use', disableSuccesses === 1,
    'A TOTP proof used for MFA disablement is accepted at most once.');
  const disableReplay = await invoke(() =>
    services.disableMfa(identityId, 'totp', fixtures.totpDisableProof));
  record('totp-step-up-replay', falseResult(disableReplay),
    'A TOTP proof accepted for MFA disablement cannot be replayed.');
  const sessionsAfterDisable = await invoke(() => checkSessionsAfterMfaDisable());
  record('mfa-disable-session-revocation', sessionsAfterDisable === false,
    'The provider invalidates affected synthetic sessions after MFA disablement.');

  return report();
}
