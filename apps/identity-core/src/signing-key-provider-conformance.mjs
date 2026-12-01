import { randomUUID } from 'node:crypto';
import {
  ManagedEd25519SigningKeyStore,
  SIGNING_KEY_PROVIDER_CONTRACT_VERSION,
} from './managed-signing-key-store.mjs';

/**
 * Qualifies a customer KMS/HSM signing adapter using its dedicated non-production
 * key namespace. Signing and rotation are explicit write operations and require
 * separate authorization flags. Reports never contain key IDs, JWK material,
 * signatures, JWTs, provider errors or secret configuration.
 */
export async function runSigningKeyProviderConformance({
  provider,
  allowTestSigning = false,
  allowTestRotation = false,
  requireHealthCheck = true,
  requireRotation = true,
}) {
  const runId = randomUUID();
  const checks = [];
  const record = (id, passed, detail) => {
    checks.push(Object.freeze({ id, passed: passed === true, detail }));
    return passed === true;
  };
  const report = () => Object.freeze({
    runId,
    contractVersion: SIGNING_KEY_PROVIDER_CONTRACT_VERSION,
    passed: checks.length > 0 && checks.every(check => check.passed),
    checks: Object.freeze([...checks]),
  });

  if (allowTestSigning !== true) {
    record('test-signing-authorization', false, 'Explicit authorization for synthetic non-production signing is required.');
    return report();
  }
  if (!provider || provider.contractVersion !== SIGNING_KEY_PROVIDER_CONTRACT_VERSION) {
    record('provider-contract', false, 'Signing provider contract version is missing or unsupported.');
    return report();
  }

  let store;
  try {
    store = new ManagedEd25519SigningKeyStore(provider);
    record('provider-contract', true, 'Signing provider version and required operations match.');
  } catch {
    record('provider-contract', false, 'Signing provider metadata or required operations are invalid.');
    return report();
  }

  if (typeof provider.healthCheck !== 'function') {
    record('provider-health', !requireHealthCheck,
      requireHealthCheck ? 'A signing-provider health check is required but not implemented.' : 'Optional signing-provider health check is not implemented.');
  } else {
    try {
      const healthy = await store.healthCheck();
      record('provider-health', healthy === true, 'Provider health check must return exactly true.');
    } catch {
      record('provider-health', false, 'Signing provider health check failed.');
    }
  }

  let beforeKeys;
  let beforeToken;
  let beforeKid;
  try {
    const active = provider.getActiveKey();
    beforeKeys = store.jwks().keys;
    const privateMaterial = beforeKeys.some(key =>
      ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth'].some(field => Object.hasOwn(key, field)));
    const duplicateKids = new Set(beforeKeys.map(key => key.kid)).size !== beforeKeys.length;
    record('public-key-set', beforeKeys.length > 0 && beforeKeys.length <= 12 && !privateMaterial && !duplicateKids &&
      beforeKeys.some(key => key.kid === active.kid && key.x === active.publicJwk.x),
    'JWKS contains unique public-only Ed25519 keys and publishes the active key.');
  } catch {
    record('public-key-set', false, 'Public-key metadata could not be safely loaded.');
  }

  try {
    const claims = { iss: 'https://identity.conformance.example.test', sub: 'synthetic-signing-subject', aud: 'conformance-api', iat: 1, exp: 2 };
    beforeToken = await store.signClaims(claims);
    const verified = store.verifyToken(beforeToken);
    beforeKid = JSON.parse(Buffer.from(beforeToken.split('.')[0], 'base64url').toString('utf8')).kid;
    record('sign-and-verify', Boolean(verified) && verified.sub === claims.sub && verified.aud === claims.aud,
      'A synthetic JWT is signed by the configured provider and verified with its published public key.');
    const parts = beforeToken.split('.');
    const tampered = parts[0] + '.' + parts[1] + '.' + (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
    record('signature-tamper-rejection', store.verifyToken(tampered) === null,
      'A modified Ed25519 signature is rejected.');
    const unknownHeader = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid: 'unknown-conformance-key' })).toString('base64url');
    record('unknown-key-rejection', store.verifyToken(unknownHeader + '.' + parts[1] + '.' + parts[2]) === null,
      'Tokens referencing an unpublished key identifier are rejected.');
    const wrongAlgorithmHeader = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: beforeKid })).toString('base64url');
    record('wrong-algorithm-rejection', store.verifyToken(wrongAlgorithmHeader + '.' + parts[1] + '.' + parts[2]) === null,
      'Tokens declaring an unsupported signing algorithm are rejected.');
  } catch {
    record('sign-and-verify', false, 'Synthetic signing or verification failed.');
    record('signature-tamper-rejection', false, 'Signature tamper rejection could not be verified.');
    record('unknown-key-rejection', false, 'Unknown-key rejection could not be verified.');
    record('wrong-algorithm-rejection', false, 'Wrong-algorithm rejection could not be verified.');
  }

  try {
    const unavailableProvider = {
      contractVersion: provider.contractVersion,
      getActiveKey: () => provider.getActiveKey(),
      getPublicKeys: () => provider.getPublicKeys(),
      sign: async () => { throw new Error('private signing service details'); },
    };
    const unavailableStore = new ManagedEd25519SigningKeyStore(unavailableProvider);
    let rejected = false;
    try {
      await unavailableStore.signClaims({ sub: 'synthetic-outage-subject', exp: 2 });
    } catch {
      rejected = true;
    }
    record('signing-provider-outage-fails-closed', rejected,
      'Signing provider failures reject token issuance without exposing provider details in the conformance report.');
  } catch {
    record('signing-provider-outage-fails-closed', false, 'Signing outage behavior could not be qualified.');
  }

  try {
    const malformedProvider = {
      contractVersion: provider.contractVersion,
      getActiveKey: () => provider.getActiveKey(),
      getPublicKeys: () => provider.getPublicKeys(),
      sign: async () => 'not-a-valid-ed25519-signature',
    };
    const malformedStore = new ManagedEd25519SigningKeyStore(malformedProvider);
    let rejected = false;
    try {
      await malformedStore.signClaims({ sub: 'synthetic-malformed-signature', exp: 2 });
    } catch {
      rejected = true;
    }
    record('malformed-signature-rejected', rejected,
      'Malformed signing output is rejected before a JWT can be issued.');
  } catch {
    record('malformed-signature-rejected', false, 'Malformed signature behavior could not be qualified.');
  }

  if (requireRotation && allowTestRotation !== true) {
    record('key-rotation-overlap', false, 'Rotation is required but explicit authorization for the isolated test-key rotation was not supplied.');
  } else if (allowTestRotation === true && typeof provider.rotate === 'function') {
    try {
      const oldKeys = new Set((beforeKeys ?? []).map(key => key.kid));
      const newKid = await store.rotate();
      const afterKeys = store.jwks().keys;
      const overlap = oldKeys.has(beforeKid) && afterKeys.some(key => key.kid === beforeKid) &&
        afterKeys.some(key => key.kid === newKid) && store.verifyToken(beforeToken) !== null;
      const newToken = await store.signClaims({ iss: 'https://identity.conformance.example.test', sub: 'synthetic-after-rotation', aud: 'conformance-api', iat: 1, exp: 2 });
      const newHeader = JSON.parse(Buffer.from(newToken.split('.')[0], 'base64url').toString('utf8'));
      record('key-rotation-overlap', overlap && newHeader.kid === newKid && store.verifyToken(newToken)?.sub === 'synthetic-after-rotation',
        'Rotation publishes the new key, retains the previous verification key and verifies tokens on both sides of rotation.');
    } catch {
      record('key-rotation-overlap', false, 'The isolated signing-key rotation or overlap check failed.');
    }
  } else {
    record('key-rotation-overlap', !requireRotation,
      requireRotation ? 'The provider does not expose a qualified rotation operation.' : 'Rotation qualification is not required for this run.');
  }

  return report();
}
