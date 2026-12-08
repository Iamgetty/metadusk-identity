import { createPublicKey, verify } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCloudflareRemoteSigningKeyProvider } from '../src/cloudflare-remote-signing-provider.mjs';
import { ManagedEd25519SigningKeyStore } from '../src/managed-signing-key-store.mjs';

const TENANT_PATTERN = /^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/;
const PRIVATE_JWK_FIELDS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'];

function add(checks, id, passed, detail) {
  checks.push(Object.freeze({ id, passed: passed === true, detail }));
  if (passed !== true) throw new Error(id);
}

async function jsonResponse(response) {
  if (!response?.ok) throw new Error('http');
  return response.json();
}

/**
 * End-to-end, synthetic-only qualification of the Cloudflare remote signer
 * against the public DII discovery/JWKS endpoints. The report contains no
 * tokens, signatures, JWK values, shared secrets, or provider error strings.
 */
export async function runCloudflareRemoteSigningQualification({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const checks = [];
  let provider;
  try {
    add(checks, 'staging-only', env.NODE_ENV === 'staging' &&
      env.IDENTITY_REMOTE_SIGNING_QUALIFICATION === 'true' &&
      env.IDENTITY_ALLOW_CONFORMANCE_SIGNING === 'true',
    'Qualification requires explicit staging-only synthetic signing authorization.');

    const tenantId = env.IDENTITY_CONFORMANCE_TENANT_ID;
    const keyNamespace = env.IDENTITY_CONFORMANCE_SIGNING_KEY_NAMESPACE;
    add(checks, 'synthetic-namespace', typeof tenantId === 'string' &&
      TENANT_PATTERN.test(tenantId) && keyNamespace === tenantId,
    'A reserved synthetic tenant and matching signing-key namespace are required.');

    if (typeof fetchImpl !== 'function') throw new Error('fetch');
    const issuer = new URL(env.IDENTITY_ISSUER);
    add(checks, 'https-issuer', issuer.protocol === 'https:' && issuer.pathname === '/' &&
      !issuer.username && !issuer.password && !issuer.search && !issuer.hash,
    'DII issuer must be an HTTPS origin.');

    provider = createCloudflareRemoteSigningKeyProvider({ env, fetchImpl });
    const healthy = await provider.healthCheck();
    add(checks, 'remote-signer-health', healthy === true,
      'Authenticated remote signer health, active key and key-set agreement passed.');

    const store = new ManagedEd25519SigningKeyStore(provider);
    const configuredKeys = store.jwks().keys;
    add(checks, 'configured-jwks-public-only', configuredKeys.length > 0 &&
      configuredKeys.every(key => PRIVATE_JWK_FIELDS.every(field => !Object.hasOwn(key, field))),
    'Configured DII JWKS contains public Ed25519 keys only.');

    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: issuer.href.replace(/\/$/, ''),
      sub: 'mdi-synthetic-signing-qualification-subject',
      aud: 'mdi-staging-signing-qualification',
      iat: now,
      exp: now + 120,
      jti: 'mdi-synthetic-signing-qualification',
    };
    const token = await store.signClaims(claims);
    const locallyVerified = store.verifyToken(token);
    add(checks, 'remote-sign-round-trip', Boolean(locallyVerified) &&
      locallyVerified.sub === claims.sub && locallyVerified.aud === claims.aud,
    'Remote Ed25519 signing completed and DII locally verified the returned signature.');

    const metadataUrl = new URL('/.well-known/openid-configuration', issuer);
    const metadata = await jsonResponse(await fetchImpl(metadataUrl, {
      method: 'GET', headers: { accept: 'application/json', 'cache-control': 'no-store' },
      redirect: 'error', signal: AbortSignal.timeout(5000),
    }));
    const expectedJwksUrl = new URL('/oauth2/jwks', issuer).href;
    add(checks, 'discovery-jwks-uri', metadata.issuer === issuer.href.replace(/\/$/, '') &&
      metadata.jwks_uri === expectedJwksUrl,
    'DII discovery metadata advertises its expected public JWKS endpoint.');

    const jwks = await jsonResponse(await fetchImpl(metadata.jwks_uri, {
      method: 'GET', headers: { accept: 'application/json', 'cache-control': 'no-store' },
      redirect: 'error', signal: AbortSignal.timeout(5000),
    }));
    const publishedKeys = jwks?.keys;
    const publicOnly = Array.isArray(publishedKeys) && publishedKeys.length > 0 &&
      publishedKeys.length <= 12 && publishedKeys.every(key =>
        PRIVATE_JWK_FIELDS.every(field => !Object.hasOwn(key, field)));
    add(checks, 'published-jwks-public-only', publicOnly,
      'Live DII JWKS endpoint publishes public keys only.');

    const expected = new Map(configuredKeys.map(key => [key.kid, key.x]));
    const actual = new Map((publishedKeys ?? []).map(key => [key.kid, key.x]));
    const matchingSet = actual.size === expected.size &&
      [...expected].every(([kid, x]) => actual.get(kid) === x);
    add(checks, 'published-jwks-key-set', matchingSet,
      'Live DII JWKS key identifiers and public-key values match the configured remote signer.');

    const parts = token.split('.');
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const jwk = publishedKeys.find(key => key.kid === header.kid);
    const signature = Buffer.from(parts[2], 'base64url');
    const signatureValid = header.alg === 'EdDSA' && header.typ === 'JWT' &&
      typeof header.kid === 'string' && jwk && signature.length === 64 &&
      signature.toString('base64url') === parts[2] &&
      verify(null, Buffer.from(parts[0] + '.' + parts[1]), createPublicKey({ key: jwk, format: 'jwk' }), signature);
    add(checks, 'published-jwks-signature-verification', signatureValid === true,
      'A token signed by the remote Worker verifies independently using the live DII JWKS response.');

    const tampered = parts[0] + '.' + parts[1] + '.' +
      (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
    const tamperedBytes = Buffer.from(tampered.split('.')[2], 'base64url');
    const tamperedRejected = store.verifyToken(tampered) === null &&
      !verify(null, Buffer.from(parts[0] + '.' + parts[1]),
        createPublicKey({ key: jwk, format: 'jwk' }), tamperedBytes);
    add(checks, 'tampered-signature-rejected', tamperedRejected,
      'DII rejects a modified signature both locally and against the published JWKS.');

    return Object.freeze({
      passed: checks.every(check => check.passed),
      checks: Object.freeze([...checks]),
      activeKid: provider.getActiveKey().kid,
      publishedKeyIds: Object.freeze(publishedKeys.map(key => key.kid).sort()),
    });
  } catch {
    if (!checks.some(check => check.passed === false)) {
      checks.push(Object.freeze({
        id: 'qualification-execution',
        passed: false,
        detail: 'Remote signing staging qualification did not complete; sensitive values and provider errors were suppressed.',
      }));
    }
    return Object.freeze({
      passed: false,
      checks: Object.freeze([...checks]),
      activeKid: null,
      publishedKeyIds: Object.freeze([]),
    });
  } finally {
    if (typeof provider?.close === 'function') {
      try { await provider.close(); } catch {}
    }
  }
}

async function main() {
  const report = await runCloudflareRemoteSigningQualification();
  process.stdout.write(JSON.stringify(report, null, 2) + '\\n');
  if (!report.passed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    process.stderr.write('DII remote signing staging qualification failed. Sensitive values and provider errors were suppressed.\\n');
    process.exitCode = 1;
  });
}
