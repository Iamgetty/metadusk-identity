import {
  createCustomerIdentityServices,
  validateCustomerIdentityProvider,
  CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION,
} from './customer-identity-provider.mjs';

/**
 * Runs non-destructive integration checks against a customer-owned identity provider.
 * Supply credentials for a dedicated test identity, never a real customer account.
 * The report deliberately excludes credentials, session tokens, identity claims and
 * provider exception messages.
 */
export async function runCustomerIdentityProviderConformance({
  provider,
  tenantId,
  credentials,
  expectedSubject,
}) {
  const checks = [];
  let services;
  let sessionToken;

  const record = (name, passed, detail) => {
    checks.push(Object.freeze({ name, passed, detail }));
    return passed;
  };

  try {
    validateCustomerIdentityProvider(provider);
    services = createCustomerIdentityServices({ provider, tenantId });
    record('provider-contract', true, 'All required provider methods are present.');
  } catch {
    record('provider-contract', false, 'The provider does not satisfy the required contract.');
    return Object.freeze({
      contractVersion: CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION,
      tenantId: typeof tenantId === 'string' ? tenantId : null,
      passed: false,
      checks: Object.freeze(checks),
    });
  }

  if (typeof provider.healthCheck === 'function') {
    try {
      record('optional-health-check', (await provider.healthCheck({ tenantId })) === true,
        'The optional health check must return exactly true.');
    } catch {
      record('optional-health-check', false, 'The optional health check failed.');
    }
  } else {
    record('optional-health-check', true, 'Not implemented; this optional capability is skipped.');
  }

  try {
    const login = await services.authenticationService.login(credentials, { purpose: 'provider-conformance' });
    sessionToken = login.token;
    const subjectMatches = typeof expectedSubject === 'string' && expectedSubject.length > 0 &&
      login.identity.id === (await import('./customer-identity-provider.mjs'))
        .customerIdentityId(tenantId, expectedSubject);
    record('credential-authentication', subjectMatches,
      subjectMatches ? 'The dedicated test identity authenticated.' : 'Authentication did not resolve to the expected test identity.');
  } catch {
    record('credential-authentication', false, 'The dedicated test identity could not authenticate.');
  }

  if (sessionToken) {
    try {
      const authenticated = await services.authenticationService.authenticate(sessionToken, { purpose: 'provider-conformance' });
      record('session-verification', Boolean(authenticated) &&
        authenticated.identity.id === (await import('./customer-identity-provider.mjs'))
          .customerIdentityId(tenantId, expectedSubject),
      'The customer provider must verify the issued session and preserve its subject.');
    } catch {
      record('session-verification', false, 'The customer provider could not verify the issued session.');
    }

    try {
      const identity = await services.identityService.getById(
        (await import('./customer-identity-provider.mjs')).customerIdentityId(tenantId, expectedSubject),
      );
      record('identity-lookup', Boolean(identity) && identity.status === 'active',
        'The expected test identity must be retrievable and active.');
    } catch {
      record('identity-lookup', false, 'The customer provider could not return the expected identity.');
    }

    try {
      const revoked = await services.authenticationService.logout(sessionToken, { purpose: 'provider-conformance' });
      record('session-revocation', revoked === true,
        'The customer provider must confirm revocation of the test session.');
    } catch {
      record('session-revocation', false, 'The customer provider could not revoke the test session.');
    }

    try {
      const afterRevoke = await services.authenticationService.authenticate(sessionToken, { purpose: 'provider-conformance' });
      record('revocation-enforcement', afterRevoke === null,
        'A revoked customer session must no longer authenticate.');
    } catch {
      record('revocation-enforcement', false, 'The revoked session could not be safely rechecked.');
    }
  } else {
    for (const name of ['session-verification', 'identity-lookup', 'session-revocation', 'revocation-enforcement']) {
      record(name, false, 'Skipped because test authentication did not produce a valid session.');
    }
  }

  return Object.freeze({
    contractVersion: CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION,
    tenantId,
    passed: checks.every(check => check.passed),
    checks: Object.freeze(checks),
  });
}
