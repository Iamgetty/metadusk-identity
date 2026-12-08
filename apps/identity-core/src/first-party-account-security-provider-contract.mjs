/**
 * First-party DII account-security provider contract.
 *
 * This is an adapter boundary, not a storage implementation. Providers are
 * trusted executable modules and must be independently reviewed and pass
 * isolated conformance before production use.
 */
export const FIRST_PARTY_ACCOUNT_SECURITY_CONTRACT_VERSION = '1.0.0';

export const FIRST_PARTY_ACCOUNT_SECURITY_OPERATIONS = Object.freeze([
  'healthCheck',
  'changePassword',
  'requestPasswordReset',
  'completePasswordReset',
  'requestEmailVerification',
  'completeEmailVerification',
  'isMfaEnabled',
  'beginMfaEnrollment',
  'confirmMfaEnrollment',
  'createMfaLoginChallenge',
  'completeMfaLogin',
  'disableMfa',
  'beginMfaDisable',
  'revokeAllSessions',
  'listSessions',
  'revokeSession',
  'verifyCurrentMfa',
]);

export const FIRST_PARTY_ACCOUNT_SECURITY_GUARANTEES = Object.freeze([
  'durableState',
  'crossInstanceConsistency',
  'atomicSingleUse',
  'totpReplayProtection',
  'recoveryCodeVerifierOnly',
  'encryptedMfaSecretStorage',
  'sessionRevocation',
  'passwordResetInvalidatesSessions',
]);

const fail = (message, code = 'ACCOUNT_SECURITY_PROVIDER_INVALID') =>
  Object.assign(new TypeError(message), { code });

/**
 * Validate the explicit first-party provider contract without invoking it.
 * Declared guarantees are assertions to be proven by conformance evidence;
 * this function does not treat declarations as proof of security.
 */
export function assertFirstPartyAccountSecurityProvider(provider, {
  requireProductionGuarantees = false,
} = {}) {
  if (!provider || typeof provider !== 'object' || Array.isArray(provider)) {
    throw fail('A first-party account-security provider object is required.');
  }
  if (provider.contractVersion !== FIRST_PARTY_ACCOUNT_SECURITY_CONTRACT_VERSION) {
    throw fail('First-party account-security provider contract version is missing or unsupported.',
      'ACCOUNT_SECURITY_PROVIDER_VERSION_UNSUPPORTED');
  }

  const missing = FIRST_PARTY_ACCOUNT_SECURITY_OPERATIONS.filter(
    operation => typeof provider[operation] !== 'function',
  );
  if (missing.length) {
    throw fail('First-party account-security provider is missing required operations: ' + missing.join(', '));
  }

  if (requireProductionGuarantees) {
    const guarantees = provider.guarantees;
    const unproven = FIRST_PARTY_ACCOUNT_SECURITY_GUARANTEES.filter(
      guarantee => guarantees?.[guarantee] !== true,
    );
    if (unproven.length) {
      throw fail('First-party account-security provider has not declared required production guarantees: ' + unproven.join(', '),
        'ACCOUNT_SECURITY_PROVIDER_GUARANTEES_MISSING');
    }
  }

  return provider;
}
