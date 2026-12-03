import { randomBytes, randomUUID } from 'node:crypto';
import {
  createCustomerMetadataRegistries,
  validateCustomerMetadataStore,
  CUSTOMER_METADATA_STORE_CONTRACT_VERSION,
  CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION,
} from './customer-metadata-store.mjs';

const hash = () => randomBytes(32);
const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Qualifies a customer metadata/OAuth-state provider using a dedicated,
 * synthetic identity and application in an isolated test tenant.
 *
 * This runner writes and revokes test consent/state. It refuses to run unless
 * allowTestWrites is explicitly true. Never point it at a production tenant.
 * The report excludes tenant, identity, client, token, nonce, hash and provider
 * exception values.
 */
export async function runCustomerMetadataStoreConformance({
  provider,
  tenantId,
  testIdentityId,
  testClientId,
  allowTestWrites = false,
  requireHealthCheck = true,
}) {
  const runId = randomUUID();
  const checks = [];
  let registries;
  let cleanupRequired = false;

  const record = (id, passed, detail) => {
    checks.push(Object.freeze({ id, passed: passed === true, detail }));
    return passed === true;
  };
  const report = () => Object.freeze({
    runId,
    contractVersion: CUSTOMER_METADATA_STORE_CONTRACT_VERSION,
    oauthStateContractVersion: CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION,
    passed: checks.length > 0 && checks.every(check => check.passed),
    checks: Object.freeze([...checks]),
  });

  if (allowTestWrites !== true) {
    record('isolated-test-write-authorization', false, 'Explicit authorization for an isolated synthetic test tenant is required.');
    return report();
  }
  const syntheticTenant = typeof tenantId === 'string' &&
    /^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/.test(tenantId);
  const syntheticSubject = typeof testIdentityId === 'string' && (() => {
    const prefix = 'mdi_ext_' + Buffer.from(tenantId ?? '', 'utf8').toString('base64url') + '.';
    if (!testIdentityId.startsWith(prefix)) return false;
    try {
      const encodedSubject = testIdentityId.slice(prefix.length);
      const subject = Buffer.from(encodedSubject, 'base64url').toString('utf8');
      return Buffer.from(subject, 'utf8').toString('base64url') === encodedSubject &&
        /^(synthetic|conformance)-[A-Za-z0-9._-]{1,120}$/.test(subject);
    } catch {
      return false;
    }
  })();
  const syntheticClient = typeof testClientId === 'string' &&
    /^mdi_app_conformance_[A-Za-z0-9_-]{3,80}$/.test(testClientId);
  if (!syntheticTenant || !syntheticSubject || !syntheticClient) {
    record('synthetic-fixtures', false,
      'A reserved conformance tenant, identity belonging to that tenant with a synthetic subject, and dedicated conformance application ID are required.');
    return report();
  }

  try {
    validateCustomerMetadataStore(provider);
    registries = createCustomerMetadataRegistries({ provider, tenantId });
    record('provider-contract', true, 'Metadata and OAuth/OIDC state-store contract versions and required methods match.');
  } catch {
    record('provider-contract', false, 'Provider contract validation failed.');
    return report();
  }

  if (typeof provider.healthCheck === 'function') {
    try {
      record('provider-health', (await provider.healthCheck({ tenantId })) === true,
        'Customer metadata provider health check must return exactly true.');
    } catch {
      record('provider-health', false, 'Customer metadata provider health check failed.');
    }
  } else {
    record('provider-health', !requireHealthCheck,
      requireHealthCheck ? 'A provider health check is required but not implemented.' : 'Optional provider health check is not implemented.');
  }

  const state = registries.oauthStateStore;
  const scopes = ['openid', 'profile'];
  const expiresAt = nowSeconds() + 180;
  const pendingPayload = () => ({
    identityId: testIdentityId,
    clientId: testClientId,
    scopes,
    state: randomUUID(),
    nonce: randomUUID(),
    redirectUri: 'https://identity-conformance.example.test/callback',
    codeChallenge: randomBytes(32).toString('base64url'),
    codeChallengeMethod: 'S256',
  });
  const codeRecord = () => ({
    clientId: testClientId,
    identityId: testIdentityId,
    redirectUri: 'https://identity-conformance.example.test/callback',
    scopes,
    codeChallenge: randomBytes(32).toString('base64url'),
    nonce: randomUUID(),
    authTime: nowSeconds(),
    expiresAt,
  });

  let stage = 'consent-roundtrip';
  try {
    cleanupRequired = true;
    await state.saveConsent(testIdentityId, testClientId, scopes);
    const savedScopes = await state.getConsent(testIdentityId, testClientId);
    record('consent-roundtrip', Array.isArray(savedScopes) && scopes.every(scope => savedScopes.includes(scope)),
      'Granted scopes are durably readable for the same tenant, identity and client.');

    const revoked = await state.revokeConsent(testIdentityId, testClientId);
    await state.saveConsent(testIdentityId, testClientId, ['openid']);
    const renewedScopes = await state.getConsent(testIdentityId, testClientId);
    record('revoked-consent-scope-reset', revoked === true &&
      Array.isArray(renewedScopes) && renewedScopes.length === 1 && renewedScopes[0] === 'openid',
    'After consent revocation, renewed consent contains only newly approved scopes and does not restore previously revoked scopes.');
    await state.saveConsent(testIdentityId, testClientId, scopes);

    stage = 'pending-consent';
    const pendingHash = hash();
    const pending = pendingPayload();
    await state.createPending(pendingHash, pending, expiresAt);
    const wrongIdentity = await state.consumePending(pendingHash, testIdentityId + '-wrong');
    const consumed = await state.consumePending(pendingHash, testIdentityId);
    const replay = await state.consumePending(pendingHash, testIdentityId);
    record('pending-consent-identity-binding', wrongIdentity === null && consumed?.identityId === testIdentityId,
      'Pending consent is identity-bound and cannot be consumed by another subject.');
    record('oidc-state-nonce-binding', consumed?.state === pending.state && consumed?.nonce === pending.nonce &&
      consumed?.redirectUri === pending.redirectUri,
    'OIDC state, nonce and redirect URI survive persistence without substitution.');
    record('pkce-challenge-binding', consumed?.codeChallenge === pending.codeChallenge &&
      consumed?.codeChallengeMethod === 'S256',
    'The PKCE S256 challenge binding survives pending-consent persistence.');
    record('pending-consent-single-use', consumed !== null && replay === null,
      'Pending consent is consumed at most once.');

    const concurrentPendingHash = hash();
    await state.createPending(concurrentPendingHash, pendingPayload(), expiresAt);
    const concurrentPending = await Promise.all([
      state.consumePending(concurrentPendingHash, testIdentityId),
      state.consumePending(concurrentPendingHash, testIdentityId),
    ]);
    record('pending-consent-concurrency', concurrentPending.filter(Boolean).length === 1,
      'Concurrent pending-consent consumers produce exactly one successful result.');

    const expiredPendingHash = hash();
    await state.createPending(expiredPendingHash, pendingPayload(), nowSeconds() - 1);
    const expiredPending = await state.consumePending(expiredPendingHash, testIdentityId);
    record('pending-consent-expiry', expiredPending === null,
      'Expired pending consent cannot be consumed.');

    stage = 'authorization-code';
    const codeHash = hash();
    const recordForCode = codeRecord();
    stage = 'authorization-code-create';
    await state.createAuthorizationCode(codeHash, recordForCode);
    stage = 'authorization-code-pkce-lookup';
    const expectedChallenge = await state.getAuthorizationCodeChallenge(codeHash, testClientId, recordForCode.redirectUri);
    record('authorization-code-pkce-challenge-lookup', expectedChallenge === recordForCode.codeChallenge,
      'The store exposes the expected PKCE challenge only for the matching unredeemed code, client and redirect URI.');
    stage = 'authorization-code-wrong-client';
    const wrongClientCode = await state.redeemAuthorizationCode(codeHash, testClientId + '-wrong', recordForCode.redirectUri, expectedChallenge);
    stage = 'authorization-code-wrong-redirect';
    const wrongRedirectCode = await state.redeemAuthorizationCode(codeHash, testClientId, 'https://wrong-redirect.example.test/callback', expectedChallenge);
    stage = 'authorization-code-redeem';
    const redeemed = await state.redeemAuthorizationCode(codeHash, testClientId, recordForCode.redirectUri, expectedChallenge);
    stage = 'authorization-code-replay';
    const replayedCode = await state.redeemAuthorizationCode(codeHash, testClientId, recordForCode.redirectUri, expectedChallenge);
    record('authorization-code-client-redirect-binding', wrongClientCode === null && wrongRedirectCode === null && redeemed?.identityId === testIdentityId,
      'Wrong client IDs and redirect URIs cannot consume a valid authorization code.');
    record('authorization-code-single-use', redeemed?.identityId === testIdentityId &&
      redeemed?.clientId === testClientId && replayedCode === null,
    'Authorization codes are bound to the test identity/client and redeemed at most once.');
    record('authorization-code-pkce-nonce-binding', redeemed?.codeChallenge === recordForCode.codeChallenge &&
      redeemed?.nonce === recordForCode.nonce && redeemed?.redirectUri === recordForCode.redirectUri &&
      Array.isArray(redeemed?.scopes) && redeemed.scopes.length === recordForCode.scopes.length,
    'Authorization-code redemption preserves PKCE challenge, OIDC nonce, redirect URI and scopes.');

    stage = 'authorization-code-concurrency';
    const concurrentCodeHash = hash();
    const concurrentCodeRecord = codeRecord();
    await state.createAuthorizationCode(concurrentCodeHash, concurrentCodeRecord);
    const concurrentChallenge = await state.getAuthorizationCodeChallenge(concurrentCodeHash, testClientId, concurrentCodeRecord.redirectUri);
    const concurrentCodes = await Promise.all([
      state.redeemAuthorizationCode(concurrentCodeHash, testClientId, concurrentCodeRecord.redirectUri, concurrentChallenge),
      state.redeemAuthorizationCode(concurrentCodeHash, testClientId, concurrentCodeRecord.redirectUri, concurrentChallenge),
    ]);
    record('authorization-code-concurrency', concurrentCodes.filter(Boolean).length === 1,
      'Concurrent authorization-code redemption produces exactly one successful result.');

    stage = 'authorization-code-expiry';
    const expiredCodeHash = hash();
    await state.createAuthorizationCode(expiredCodeHash, { ...codeRecord(), expiresAt: nowSeconds() - 1 });
    const expiredCode = await state.redeemAuthorizationCode(expiredCodeHash, testClientId, 'https://identity-conformance.example.test/callback', null);
    record('authorization-code-expiry', expiredCode === null,
      'Expired authorization codes cannot be redeemed.');

    stage = 'token-revocation';
    const tokenJti = 'mdi-conformance-' + runId;
    await state.recordIssuedToken(tokenJti, testIdentityId, testClientId, expiresAt);
    const beforeRevoke = await state.isTokenRevoked(tokenJti);
    await state.revokeToken(tokenJti, testClientId, 'oidc_access', expiresAt);
    const afterRevoke = await state.isTokenRevoked(tokenJti);
    const reinitialized = createCustomerMetadataRegistries({ provider, tenantId });
    const afterReinitialize = await reinitialized.revocationStore.isTokenRevoked(tokenJti);
    record('token-revocation-persistence', beforeRevoke === false && afterRevoke === true && afterReinitialize === true,
      'Issued-token state and revocation remain observable after adapter reinitialization.');

    stage = 'consent-revocation-cascade';
    const cascadePendingHash = hash();
    const cascadeCodeHash = hash();
    const cascadeJti = 'mdi-conformance-cascade-' + runId;
    await state.createPending(cascadePendingHash, pendingPayload(), expiresAt);
    await state.createAuthorizationCode(cascadeCodeHash, codeRecord());
    await state.recordIssuedToken(cascadeJti, testIdentityId, testClientId, expiresAt);
    const consentRevoked = await state.revokeConsent(testIdentityId, testClientId);
    const consentAfterRevoke = await state.getConsent(testIdentityId, testClientId);
    const pendingAfterRevoke = await state.consumePending(cascadePendingHash, testIdentityId);
    const codeAfterRevoke = await state.redeemAuthorizationCode(cascadeCodeHash, testClientId, 'https://identity-conformance.example.test/callback', null);
    const tokenAfterRevoke = await state.isTokenRevoked(cascadeJti);
    record('consent-revocation-cascade', consentRevoked === true &&
      Array.isArray(consentAfterRevoke) && consentAfterRevoke.length === 0 &&
      pendingAfterRevoke === null && codeAfterRevoke === null && tokenAfterRevoke === true,
    'Consent revocation clears pending/unused codes and revokes outstanding test tokens.');
    let postRevokeTokenAccepted = false;
    try {
      await state.recordIssuedToken('mdi-conformance-post-revoke-' + runId, testIdentityId, testClientId, expiresAt);
      postRevokeTokenAccepted = true;
    } catch {}
    record('issued-token-after-consent-revocation', postRevokeTokenAccepted === false,
      'The store refuses to record new OIDC tokens after consent has been revoked.');

    stage = 'revocation-recording-race';
    await state.saveConsent(testIdentityId, testClientId, scopes);
    const raceJti = 'mdi-conformance-race-' + runId;
    const [recordResult, revokeResult] = await Promise.allSettled([
      state.recordIssuedToken(raceJti, testIdentityId, testClientId, expiresAt),
      state.revokeConsent(testIdentityId, testClientId),
    ]);
    const raceRevoked = await state.isTokenRevoked(raceJti);
    const raceSafe = revokeResult.status === 'fulfilled' &&
      (recordResult.status === 'rejected' || (recordResult.status === 'fulfilled' && raceRevoked === true));
    record('revocation-recording-race', raceSafe,
      'Concurrent token recording and consent revocation cannot leave a successfully recorded token active.');

    stage = 'tenant-isolation';
    await state.saveConsent(testIdentityId, testClientId, scopes);
    const foreignTenantId = tenantId === 'mdi-conformance-foreign' ? 'mdi-conformance-foreign-2' : 'mdi-conformance-foreign';
    const foreign = createCustomerMetadataRegistries({ provider, tenantId: foreignTenantId });
    const foreignConsent = await foreign.oauthStateStore.getConsent(testIdentityId, testClientId);
    record('tenant-isolation', Array.isArray(foreignConsent) && foreignConsent.length === 0,
      'A live consent record in one tenant is not visible through another tenant context.');
    await state.revokeConsent(testIdentityId, testClientId);
  } catch {
    record('provider-state-conformance', false,
      'One or more state, transaction, expiry, replay or revocation operations failed during ' + stage + '.');
  } finally {
    if (cleanupRequired) {
      try {
        await state.revokeConsent(testIdentityId, testClientId);
        record('test-state-cleanup', true, 'Test consent, pending state and unused authorization codes were cleaned up.');
      } catch {
        record('test-state-cleanup', false, 'Test state cleanup failed; operator review is required for the isolated test tenant.');
      }
    }
  }

  return report();
}
