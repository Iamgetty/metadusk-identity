import { randomUUID } from 'node:crypto';
import { createCustomerAccountSecurityServices } from './customer-account-security.mjs';
import { customerIdentityId } from './customer-identity-provider.mjs';

const SYNTHETIC_TENANT = /^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/;
const SYNTHETIC_SUBJECT = /^(?:synthetic|conformance)-[A-Za-z0-9._:-]{1,100}$/;

/**
 * Runs WebAuthn registration and assertion vectors through the same customer
 * account-security adapter used by the HTTP service. The provider must verify
 * clientData challenge/type/origin, RP ID hash, attestation/signature,
 * user-presence/verification policy, credential ownership and counter/replay.
 * Invalid vectors are intentionally opaque to this harness; their expected
 * failure semantics are part of the provider contract.
 */
export async function runCustomerWebAuthnConformance({
  provider, tenantId, expectedSubject, fixtures, checkSessionsAfterDisable,
  allowTestWrites = false,
}) {
  const checks = [];
  const runId = randomUUID();
  const record = (id, passed, detail) => checks.push(Object.freeze({ id, passed: passed === true, detail }));
  const report = () => Object.freeze({ runId, passed: checks.length > 0 && checks.every(x => x.passed), checks: Object.freeze([...checks]) });
  const validCredential = value => value && typeof value === 'object' && !Array.isArray(value) &&
    value.type === 'public-key' && typeof value.id === 'string' && typeof value.rawId === 'string' &&
    value.id === value.rawId && value.response && typeof value.response.clientDataJSON === 'string';
  if (allowTestWrites !== true || typeof tenantId !== 'string' || !SYNTHETIC_TENANT.test(tenantId) ||
      typeof expectedSubject !== 'string' || !SYNTHETIC_SUBJECT.test(expectedSubject) ||
      !fixtures || typeof fixtures !== 'object' ||
      !validCredential(fixtures.registrationCredential) ||
      !validCredential(fixtures.assertionCredential) ||
      !Array.isArray(fixtures.invalidRegistrationCredentials) ||
      fixtures.invalidRegistrationCredentials.length < 4 || fixtures.invalidRegistrationCredentials.length > 8 ||
      !fixtures.invalidRegistrationCredentials.every(validCredential) ||
      !Array.isArray(fixtures.invalidAssertionCredentials) ||
      fixtures.invalidAssertionCredentials.length < 5 || fixtures.invalidAssertionCredentials.length > 10 ||
      !fixtures.invalidAssertionCredentials.every(validCredential) ||
      typeof fixtures.expiredChallengeId !== 'string' ||
      typeof checkSessionsAfterDisable !== 'function') {
    record('synthetic-webauthn-fixtures', false,
      'Explicit test-write authorization, reserved synthetic tenant/subject, valid-shaped positive and negative WebAuthn vectors, expiry fixture and session observer are required.');
    return report();
  }
  let services, foreignServices, identityId, foreignIdentityId, otherIdentityId;
  try {
    services = createCustomerAccountSecurityServices({ provider, tenantId });
    const foreignTenantId = 'mdi-conformance-foreign-' + randomUUID();
    foreignServices = createCustomerAccountSecurityServices({ provider, tenantId: foreignTenantId });
    identityId = customerIdentityId(tenantId, expectedSubject);
    foreignIdentityId = customerIdentityId(foreignTenantId, expectedSubject);
    otherIdentityId = customerIdentityId(tenantId, 'synthetic-other-' + randomUUID());
  } catch {
    record('provider-contract', false, 'The customer WebAuthn provider or synthetic tenant is invalid.');
    return report();
  }
  record('synthetic-webauthn-fixtures', true, 'Synthetic WebAuthn vectors and explicit write authorization were validated.');
  record('provider-contract', true, 'Customer account-security adapter initialized for isolated synthetic tenants.');

  const invoke = async fn => { try { return await fn(); } catch { return null; } };
  const rejected = value => value === false || value?.enabled === false || value?.disabled === false;

  const expired = await invoke(() => services.confirmMfaEnrollment(identityId, fixtures.expiredChallengeId, fixtures.registrationCredential));
  record('registration-challenge-expiry', rejected(expired),
    'Expired WebAuthn registration challenges are rejected.');

  const enrollment = await invoke(() => services.beginMfaEnrollment(identityId, 'webauthn'));
  const registrationChallenge = enrollment?.challengeId;
  const options = enrollment?.publicOptions;
  const optionChallenge = typeof options?.challenge === 'string' ? options.challenge : null;
  record('registration-options', typeof registrationChallenge === 'string' && Boolean(optionChallenge) &&
    typeof options?.rp?.id === 'string' && Array.isArray(options?.pubKeyCredParams),
    'The provider issues bounded WebAuthn creation options containing a challenge and relying-party identity.');

  const foreignRegistration = registrationChallenge
    ? await invoke(() => foreignServices.confirmMfaEnrollment(foreignIdentityId, registrationChallenge, fixtures.registrationCredential))
    : null;
  const otherSubjectRegistration = registrationChallenge
    ? await invoke(() => services.confirmMfaEnrollment(otherIdentityId, registrationChallenge, fixtures.registrationCredential))
    : null;
  record('registration-tenant-subject-binding', rejected(foreignRegistration) && rejected(otherSubjectRegistration),
    'A registration challenge cannot be redeemed by another tenant or subject.');

  const invalidRegistration = registrationChallenge
    ? await Promise.all(fixtures.invalidRegistrationCredentials.map(credential =>
      invoke(() => services.confirmMfaEnrollment(identityId, registrationChallenge, credential))))
    : [];
  record('registration-cryptographic-negative-vectors', invalidRegistration.length === fixtures.invalidRegistrationCredentials.length &&
    invalidRegistration.every(rejected),
    'Invalid registration vectors (including origin, challenge, RP ID and attestation-policy failures) are rejected by the customer provider.');

  const registrationAttempts = registrationChallenge
    ? await Promise.all([
      invoke(() => services.confirmMfaEnrollment(identityId, registrationChallenge, fixtures.registrationCredential)),
      invoke(() => services.confirmMfaEnrollment(identityId, registrationChallenge, fixtures.registrationCredential)),
    ]) : [];
  const registrationSuccesses = registrationAttempts.filter(x => x?.enabled === true).length;
  record('registration-single-use-concurrency', registrationSuccesses === 1,
    'Concurrent redemption of one valid registration challenge enables exactly one credential.');
  const registrationReplay = registrationChallenge
    ? await invoke(() => services.confirmMfaEnrollment(identityId, registrationChallenge, fixtures.registrationCredential))
    : null;
  record('registration-replay', rejected(registrationReplay),
    'A successful WebAuthn registration challenge cannot be replayed.');

  const disable = await invoke(() => services.beginMfaDisable(identityId, 'webauthn'));
  const disableChallenge = disable?.challengeId;
  const requestChallenge = disable?.publicOptions?.challenge;
  record('assertion-options', typeof disableChallenge === 'string' && typeof requestChallenge === 'string',
    'The provider issues a fresh WebAuthn assertion challenge for step-up authentication.');

  const foreignAssertion = disableChallenge
    ? await invoke(() => foreignServices.disableMfa(foreignIdentityId, 'webauthn', fixtures.assertionCredential, disableChallenge))
    : null;
  const otherSubjectAssertion = disableChallenge
    ? await invoke(() => services.disableMfa(otherIdentityId, 'webauthn', fixtures.assertionCredential, disableChallenge))
    : null;
  record('assertion-tenant-subject-binding', rejected(foreignAssertion) && rejected(otherSubjectAssertion),
    'A step-up assertion cannot disable MFA for another tenant or subject.');

  const invalidAssertions = disableChallenge
    ? await Promise.all(fixtures.invalidAssertionCredentials.map(credential =>
      invoke(() => services.disableMfa(identityId, 'webauthn', credential, disableChallenge))))
    : [];
  record('assertion-cryptographic-negative-vectors', invalidAssertions.length === fixtures.invalidAssertionCredentials.length &&
    invalidAssertions.every(rejected),
    'Invalid assertion vectors (including origin, challenge, RP ID, signature, user-verification and counter/replay failures) are rejected.');

  const disableAttempts = disableChallenge
    ? await Promise.all([
      invoke(() => services.disableMfa(identityId, 'webauthn', fixtures.assertionCredential, disableChallenge)),
      invoke(() => services.disableMfa(identityId, 'webauthn', fixtures.assertionCredential, disableChallenge)),
    ]) : [];
  const disableSuccesses = disableAttempts.filter(x => x?.disabled === true).length;
  record('assertion-single-use-concurrency', disableSuccesses === 1,
    'Concurrent redemption of one valid step-up assertion disables MFA exactly once.');
  const disableReplay = disableChallenge
    ? await invoke(() => services.disableMfa(identityId, 'webauthn', fixtures.assertionCredential, disableChallenge))
    : null;
  record('assertion-replay', rejected(disableReplay),
    'A WebAuthn assertion and its step-up challenge cannot be replayed.');
  const sessionsValid = await invoke(() => checkSessionsAfterDisable());
  record('session-revocation-after-disable', sessionsValid === false,
    'The provider invalidates existing synthetic sessions after WebAuthn MFA disablement.');

  return report();
}
