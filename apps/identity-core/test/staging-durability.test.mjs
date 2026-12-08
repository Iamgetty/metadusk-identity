import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMfaEncryptionKey, validateDurableStagingEnvironment } from '../src/staging-durability.mjs';

const valid = () => ({
  NODE_ENV: 'staging',
  IDENTITY_AUTHORITY: 'metadusk',
  IDENTITY_STAGING_DURABLE: 'true',
  IDENTITY_PERSISTENCE: 'postgres',
  IDENTITY_DATABASE_OWNER: 'customer',
  IDENTITY_CUSTOMER_DATABASE_URL: 'postgresql://dii_runtime:synthetic@db.customer.test:5432/dii_identity',
  IDENTITY_AUTO_MIGRATE: 'false',
  IDENTITY_SIGNING_KEY_PROVIDER_MODULE: 'builtin:aws-kms',
  IDENTITY_KMS_TENANT_ID: 'metadusk-dii-staging',
  AWS_REGION: 'eu-north-1',
  IDENTITY_KMS_KEY_NAMESPACE: 'dii-staging',
  IDENTITY_KMS_ACTIVE_KEY_ID: 'key-active',
  IDENTITY_KMS_VERIFY_KEY_IDS: 'key-active,key-previous',
  IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE: 'builtin:postgres',
  IDENTITY_EMAIL_DELIVERY_PROVIDER_MODULE: 'builtin:cloudflare-relay',
  IDENTITY_EMAIL_RELAY_URL: 'https://email-relay.example.test/send',
  IDENTITY_AWS_WORKLOAD_ISSUER: 'https://identity.example.test/aws-email-oidc',
  IDENTITY_AWS_WORKLOAD_SIGNING_PRIVATE_KEY_FILE: '/run/secrets/aws-workload-signing-key.pem',
  IDENTITY_AWS_WORKLOAD_ACCESS_AUD: Buffer.alloc(32, 9).toString('hex'),
  IDENTITY_AWS_WORKLOAD_TOKEN_ENDPOINT: 'https://identity.example.test/aws-email-oidc/token',
  IDENTITY_MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64url'),
});

test('durable first-party staging accepts only customer-owned PostgreSQL and persistent security providers', () => {
  const result = validateDurableStagingEnvironment(valid());
  assert.deepEqual(result, { ok: true, errors: [] });
});

test('durable staging requires an explicit opt-in flag', () => {
  for (const value of [undefined, 'false', 'TRUE']) {
    const env = valid();
    if (value === undefined) delete env.IDENTITY_STAGING_DURABLE;
    else env.IDENTITY_STAGING_DURABLE = value;
    assert.equal(validateDurableStagingEnvironment(env).ok, false);
  }
});

test('durable staging fails closed when any durability dependency is absent', () => {
  for (const key of [
    'IDENTITY_CUSTOMER_DATABASE_URL',
    'IDENTITY_SIGNING_KEY_PROVIDER_MODULE',
    'IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE',
    'IDENTITY_EMAIL_DELIVERY_PROVIDER_MODULE',
    'IDENTITY_MFA_ENCRYPTION_KEY',
    'IDENTITY_KMS_TENANT_ID',
    'IDENTITY_KMS_ACTIVE_KEY_ID',
  ]) {
    const env = valid();
    delete env[key];
    const result = validateDurableStagingEnvironment(env);
    assert.equal(result.ok, false, key + ' must be mandatory');
  }
});

test('durable staging rejects Metadusk-owned DB, implicit or automatic migrations, and invalid MFA key material', () => {
  for (const patch of [
    { IDENTITY_DATABASE_OWNER: 'metadusk' },
    { IDENTITY_AUTO_MIGRATE: 'true' },
    { IDENTITY_AUTO_MIGRATE: undefined },
    { IDENTITY_PERSISTENCE: 'memory' },
    { IDENTITY_MFA_ENCRYPTION_KEY: 'not-a-key' },
    { IDENTITY_CUSTOMER_TENANT_ID: 'unexpected-delegated-tenant' },
    { NODE_ENV: 'production' },
  ]) {
    const result = validateDurableStagingEnvironment({ ...valid(), ...patch });
    assert.equal(result.ok, false);
  }
});

test('durable staging validates a PostgreSQL URL rather than accepting arbitrary URL schemes', () => {
  const result = validateDurableStagingEnvironment({
    ...valid(),
    IDENTITY_CUSTOMER_DATABASE_URL: 'https://not-postgres.example.test',
  });
  assert.equal(result.ok, false);
});


test('durable staging loads MFA encryption material from a protected owner-only file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-mfa-key-'));
  const path = join(directory, 'mfa-encryption-key');
  const encoded = Buffer.alloc(32, 11).toString('base64url');
  try {
    writeFileSync(path, encoded, { mode: 0o400 });
    chmodSync(path, 0o400);
    const env = { ...valid(), IDENTITY_MFA_ENCRYPTION_KEY: undefined, IDENTITY_MFA_ENCRYPTION_KEY_FILE: path };
    assert.deepEqual(validateDurableStagingEnvironment(env), { ok: true, errors: [] });
    const key = loadMfaEncryptionKey(env);
    assert.equal(key.length, 32);
    key.fill(0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('durable staging rejects permissive or symlinked MFA key files', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-mfa-key-'));
  const path = join(directory, 'mfa-encryption-key');
  try {
    writeFileSync(path, Buffer.alloc(32, 12).toString('base64url'), { mode: 0o644 });
    chmodSync(path, 0o644);
    const env = { ...valid(), IDENTITY_MFA_ENCRYPTION_KEY: undefined, IDENTITY_MFA_ENCRYPTION_KEY_FILE: path };
    assert.equal(validateDurableStagingEnvironment(env).ok, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});


test('durable staging rejects a symlinked MFA key file and duplicate key sources', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-mfa-key-'));
  const target = join(directory, 'target');
  const link = join(directory, 'link');
  try {
    writeFileSync(target, Buffer.alloc(32, 13).toString('base64url'), { mode: 0o400 });
    chmodSync(target, 0o400);
    symlinkSync(target, link);
    const fileEnv = { ...valid(), IDENTITY_MFA_ENCRYPTION_KEY: undefined, IDENTITY_MFA_ENCRYPTION_KEY_FILE: link };
    assert.equal(validateDurableStagingEnvironment(fileEnv).ok, false);
    const duplicateEnv = { ...valid(), IDENTITY_MFA_ENCRYPTION_KEY_FILE: target };
    assert.equal(validateDurableStagingEnvironment(duplicateEnv).ok, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
