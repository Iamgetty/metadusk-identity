import test from 'node:test';
import assert from 'node:assert/strict';
import { loadVerificationRuntimeFromEnv } from '../dist/runtime-config.js';

const validIssuers = JSON.stringify([{
  issuer: 'https://issuer.example.test/',
  audience: 'metadusk-identity-api',
  jwksUri: 'https://issuer.example.test/.well-known/jwks.json',
}]);
const emptyCoverage = JSON.stringify({ version: 'test-v1', entries: [] });

test('leaves verification disabled when no runtime configuration is supplied', () => {
  assert.equal(loadVerificationRuntimeFromEnv({}), undefined);
});

test('requires issuer and coverage configuration together', () => {
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: validIssuers,
  }), /required together/);
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_COVERAGE_REGISTRY_JSON: emptyCoverage,
  }), /required together/);
});

test('builds an explicit stateless runtime without inventing provider adapters', () => {
  const runtime = loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: validIssuers,
    METADUSK_COVERAGE_REGISTRY_JSON: emptyCoverage,
    METADUSK_ABUSE_CONTROL_MODE: 'process-local-single-instance',
  });
  assert.equal(runtime.abuseControlMode, 'process-local-single-instance');
  assert.equal(runtime.coverageRegistry.version, 'test-v1');
  assert.deepEqual(runtime.providerAdapters, []);
});

test('rejects malformed JSON, non-HTTPS issuers and unsupported abuse-control modes', () => {
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: '{',
    METADUSK_COVERAGE_REGISTRY_JSON: emptyCoverage,
  }), /valid JSON/);
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: JSON.stringify([{
      issuer: 'http://issuer.example.test/',
      audience: 'metadusk-identity-api',
      jwksUri: 'https://issuer.example.test/jwks',
    }]),
    METADUSK_COVERAGE_REGISTRY_JSON: emptyCoverage,
  }), /OIDC issuer configuration is invalid/);
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: validIssuers,
    METADUSK_COVERAGE_REGISTRY_JSON: emptyCoverage,
    METADUSK_ABUSE_CONTROL_MODE: 'distributed',
  }), /must be process-local-single-instance under the strict no-persistence policy/);
});

test('rejects oversized and ambiguous runtime configuration', () => {
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: ' '.repeat(1_048_577),
    METADUSK_COVERAGE_REGISTRY_JSON: emptyCoverage,
  }), /size limit/);
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: JSON.stringify([{
      issuer: 'https://issuer.example.test/', audience: 'metadusk-identity-api',
      jwksUri: 'https://issuer.example.test/jwks', unexpected: true,
    }]),
    METADUSK_COVERAGE_REGISTRY_JSON: emptyCoverage,
  }), /issuer configuration is invalid/);
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: JSON.stringify([{
      issuer: 'https://issuer.example.test/', audience: 'metadusk-identity-api ',
      jwksUri: 'https://issuer.example.test/jwks',
    }]),
    METADUSK_COVERAGE_REGISTRY_JSON: emptyCoverage,
  }), /issuer configuration is invalid/);
});

test('rejects malformed coverage registries at startup', () => {
  assert.throws(() => loadVerificationRuntimeFromEnv({
    METADUSK_OIDC_ISSUERS_JSON: validIssuers,
    METADUSK_COVERAGE_REGISTRY_JSON: JSON.stringify({ version: 'x', entries: [{ status: 'live' }] }),
  }));
});
