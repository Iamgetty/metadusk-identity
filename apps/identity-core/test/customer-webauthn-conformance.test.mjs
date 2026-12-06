import test from 'node:test';
import assert from 'node:assert/strict';
import { runCustomerWebAuthnConformance } from '../src/customer-webauthn-conformance.mjs';

function credential(kind, marker) {
  const response = { clientDataJSON: marker };
  if (kind === 'registration') response.attestationObject = 'BAUG';
  else Object.assign(response, { authenticatorData: 'BwgJ', signature: 'CgsM', userHandle: null });
  return { id: 'AQID', rawId: 'AQID', type: 'public-key', response };
}

function fixture() {
  const state = { registered: false, disabled: false, sessionValid: true };
  const fixtures = {
    registrationCredential: credential('registration', 'dmFsaWQtcmVnaXN0cmF0aW9u'),
    assertionCredential: credential('assertion', 'dmFsaWQtYXNzZXJ0aW9u'),
    invalidRegistrationCredentials: ['bad-origin', 'bad-challenge', 'bad-rp-id', 'bad-attestation']
      .map(x => credential('registration', Buffer.from(x).toString('base64url'))),
    invalidAssertionCredentials: ['bad-origin', 'bad-challenge', 'bad-rp-id', 'bad-signature', 'bad-counter', 'bad-user-verification']
      .map(x => credential('assertion', Buffer.from(x).toString('base64url'))),
    expiredChallengeId: 'expired-registration-challenge',
  };
  const provider = {
    async beginMfaEnrollment(subject, method, context) {
      if (context.tenantId !== 'mdi-conformance-webauthn' || subject !== 'synthetic-webauthn-user' || method !== 'webauthn') return null;
      return { challengeId: 'registration-challenge', publicOptions: {
        challenge: 'cmVnaXN0cmF0aW9uLWNoYWxsZW5nZQ',
        rp: { id: 'identity.example', name: 'Metadusk Identity' },
        user: { id: 'c3ludGhldGljLXVzZXI', name: 'synthetic', displayName: 'Synthetic' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      }};
    },
    async confirmMfaEnrollment(subject, challengeId, proof, context) {
      if (context.tenantId !== 'mdi-conformance-webauthn' || subject !== 'synthetic-webauthn-user' ||
          challengeId !== 'registration-challenge' || proof.response.clientDataJSON !== fixtures.registrationCredential.response.clientDataJSON ||
          state.registered) return false;
      state.registered = true;
      return true;
    },
    async beginMfaDisable(subject, method, context) {
      if (context.tenantId !== 'mdi-conformance-webauthn' || subject !== 'synthetic-webauthn-user' || method !== 'webauthn') return null;
      return { challengeId: 'disable-challenge', publicOptions: { challenge: 'ZGlzYWJsZS1jaGFsbGVuZ2U' } };
    },
    async disableMfa(subject, method, proof, context) {
      if (context.tenantId !== 'mdi-conformance-webauthn' || subject !== 'synthetic-webauthn-user' ||
          method !== 'webauthn' || proof.challengeId !== 'disable-challenge' ||
          proof.response.response.clientDataJSON !== fixtures.assertionCredential.response.clientDataJSON ||
          state.disabled) return false;
      state.disabled = true;
      state.sessionValid = false;
      return true;
    },
  };
  return { provider, fixtures, state, checkSessionsAfterDisable: async () => state.sessionValid };
}

test('customer WebAuthn conformance checks cryptographic negative vectors, tenant binding, replay and session revocation', async () => {
  const f = fixture();
  const report = await runCustomerWebAuthnConformance({
    provider: f.provider, tenantId: 'mdi-conformance-webauthn',
    expectedSubject: 'synthetic-webauthn-user', fixtures: f.fixtures,
    checkSessionsAfterDisable: f.checkSessionsAfterDisable, allowTestWrites: true,
  });
  assert.equal(report.passed, true, JSON.stringify(report.checks));
  assert.equal(report.checks.length, 14);
  assert.equal(JSON.stringify(report).includes('synthetic-webauthn-user'), false);
  assert.equal(JSON.stringify(report).includes(f.fixtures.registrationCredential.response.clientDataJSON), false);
});

test('customer WebAuthn conformance refuses non-synthetic tenant before provider calls', async () => {
  const f = fixture();
  const report = await runCustomerWebAuthnConformance({
    provider: f.provider, tenantId: 'customer-production',
    expectedSubject: 'real-user', fixtures: f.fixtures,
    checkSessionsAfterDisable: f.checkSessionsAfterDisable, allowTestWrites: true,
  });
  assert.equal(report.passed, false);
  assert.equal(f.state.registered, false);
});
