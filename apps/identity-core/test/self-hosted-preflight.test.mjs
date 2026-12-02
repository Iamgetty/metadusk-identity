import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { validateSelfHostedEnvironment } from '../scripts/self-hosted-preflight.mjs';

const root = resolve(new URL('..', import.meta.url).pathname);
const provider = resolve(root, 'src/customer-identity-provider.mjs');
const databaseAuth = resolve(root, 'src/customer-database-authentication.mjs');
const metadata = resolve(root, 'src/customer-metadata-store.mjs');
const signing = resolve(root, 'src/managed-signing-key-store.mjs');
const limiter = resolve(root, 'src/runtime-readiness.mjs');
const trustedOwnerUid = process.getuid?.() ?? 0;
const validate = (env, version = '24.0.0') => validateSelfHostedEnvironment(env, version, trustedOwnerUid);

function validEnvironment(overrides = {}) {
  return {
    NODE_ENV: 'staging',
    PORT: '8788',
    HOST: '127.0.0.1',
    IDENTITY_SELF_HOSTED_NETWORK_MODE: 'systemd',
    IDENTITY_ISSUER: 'https://identity.customer.example',
    IDENTITY_TOKEN_AUDIENCES: 'https://api.customer.example',
    IDENTITY_PERSISTENCE: 'memory',
    IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'true',
    IDENTITY_CUSTOMER_TENANT_ID: 'tenant-a',
    IDENTITY_CUSTOMER_PROVIDER_MODULE: provider,
    IDENTITY_CUSTOMER_METADATA_STORE_MODULE: metadata,
    IDENTITY_SIGNING_KEY_PROVIDER_MODULE: signing,
    IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE: limiter,
    ...overrides,
  };
}

test('self-hosted preflight accepts complete delegated systemd staging configuration', () => {
  assert.deepEqual(validate(validEnvironment(), '24.0.0'), { ok: true, errors: [] });
});

test('self-hosted preflight accepts the customer-database authentication mode', () => {
  const env = validEnvironment({
    IDENTITY_CUSTOMER_PROVIDER_MODULE: '',
    IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE: databaseAuth,
  });
  assert.deepEqual(validate(env, '24.0.0'), { ok: true, errors: [] });
});

test('self-hosted preflight rejects configuring both or neither authentication mode', () => {
  const both = validate(validEnvironment({ IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE: databaseAuth }), '24.0.0');
  assert.ok(both.errors.some(error => error.includes('exactly one customer authentication module')));
  const neither = validate(validEnvironment({ IDENTITY_CUSTOMER_PROVIDER_MODULE: '' }), '24.0.0');
  assert.ok(neither.errors.some(error => error.includes('exactly one customer authentication module')));
});

test('self-hosted preflight rejects production while the release gate is active', () => {
  const result = validate(validEnvironment({ NODE_ENV: 'production' }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('release-gated')));
});

test('self-hosted preflight requires absolute provider paths and all delegated adapters', () => {
  const result = validate(validEnvironment({
    IDENTITY_CUSTOMER_PROVIDER_MODULE: './provider.mjs',
    IDENTITY_CUSTOMER_METADATA_STORE_MODULE: '',
  }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('absolute path')));
  assert.ok(result.errors.some(error => error.includes('IDENTITY_CUSTOMER_METADATA_STORE_MODULE')));
});

test('self-hosted preflight rejects weak runtime and persistence configuration', () => {
  const result = validate(validEnvironment({
    IDENTITY_PERSISTENCE: 'postgres',
    IDENTITY_AUTO_MIGRATE: 'true',
    IDENTITY_ISSUER: 'http://identity.customer.example',
    IDENTITY_TOKEN_AUDIENCES: '',
    PORT: '70000',
  }), '20.0.0');
  assert.ok(result.errors.length >= 6);
});

test('self-hosted preflight rejects missing provider module paths', () => {
  const result = validate(validEnvironment({
    IDENTITY_SIGNING_KEY_PROVIDER_MODULE: '/does/not/exist.mjs',
  }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('IDENTITY_SIGNING_KEY_PROVIDER_MODULE')));
});

test('self-hosted preflight rejects writable provider modules and directories', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-preflight-'));
  const modulePath = join(directory, 'provider.mjs');
  try {
    writeFileSync(modulePath, 'export default {};');
    chmodSync(modulePath, 0o666);
    const result = validate(validEnvironment({
      IDENTITY_CUSTOMER_PROVIDER_MODULE: modulePath,
    }), '24.0.0');
    assert.ok(result.errors.some(error => error.includes('group-writable or world-writable')));
    assert.ok(result.errors.some(error => error.includes('directories')));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('self-hosted preflight requires explicit dependency health checks', () => {
  const result = validate(validEnvironment({
    IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'false',
  }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK')));
});

test('systemd profile rejects non-loopback listener addresses', () => {
  const result = validate(validEnvironment({ HOST: '0.0.0.0' }), '24.0.0');
  assert.ok(result.errors.some(error => error.includes('loopback')));
});

test('container profile allows wildcard bind only with explicit container network mode', () => {
  const valid = validate(validEnvironment({
    HOST: '0.0.0.0',
    IDENTITY_SELF_HOSTED_NETWORK_MODE: 'container',
  }), '24.0.0');
  assert.deepEqual(valid, { ok: true, errors: [] });
  const invalid = validate(validEnvironment({
    HOST: '0.0.0.0',
    IDENTITY_SELF_HOSTED_NETWORK_MODE: 'systemd',
  }), '24.0.0');
  assert.ok(invalid.errors.some(error => error.includes('loopback')));
});


test('Lambda profile requires the exact Web Adapter and trusted Authorization restoration settings', () => {
  const lambda = {
    HOST: '0.0.0.0',
    IDENTITY_SELF_HOSTED_NETWORK_MODE: 'lambda',
    AWS_LAMBDA_EXEC_WRAPPER: '/opt/bootstrap',
    AWS_LWA_PORT: '8788',
    AWS_LWA_READINESS_CHECK_PATH: '/health/ready',
    AWS_LWA_READINESS_CHECK_HEALTHY_STATUS: '200-299',
    AWS_LWA_AUTHORIZATION_SOURCE: 'x-mdi-client-authorization',
  };
  assert.deepEqual(validate(validEnvironment(lambda), '24.0.0'), { ok: true, errors: [] });

  const invalid = validate(validEnvironment({
    ...lambda,
    AWS_LWA_AUTHORIZATION_SOURCE: 'authorization',
    AWS_LWA_PORT: '9000',
    AWS_LWA_READINESS_CHECK_PATH: '/health/live',
    AWS_LAMBDA_EXEC_WRAPPER: '',
  }), '24.0.0');
  assert.ok(invalid.errors.some(error => error.includes('AWS_LAMBDA_EXEC_WRAPPER')));
  assert.ok(invalid.errors.some(error => error.includes('AWS_LWA_PORT')));
  assert.ok(invalid.errors.some(error => error.includes('AWS_LWA_READINESS_CHECK_PATH')));
  assert.ok(invalid.errors.some(error => error.includes('x-mdi-client-authorization')));

  const oldNode = validate(validEnvironment(lambda), '20.0.0');
  assert.ok(oldNode.errors.some(error => error.includes('Node.js 24')));
});

test('self-hosted preflight rejects provider modules not owned by root or trusted deployment account', () => {
  const result = validateSelfHostedEnvironment(validEnvironment(), '24.0.0', trustedOwnerUid + 1);
  assert.ok(result.errors.some(error => error.includes('owned by root or the trusted deployment account')));
});
