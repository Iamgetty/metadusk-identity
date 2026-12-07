import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultReadSecret, installTradeMateCustomerEnv } from '../deploy/staging/install-trademate-customer-env.mjs';

const accessAudience = 'a'.repeat(64);
const databaseUrl = 'postgresql://trademate_identity_login:' + 'p'.repeat(64) + '@dii-db-egress:5432/trademate';
const totpKey = 'b'.repeat(64);
const rateLimitHmacKey = Buffer.alloc(32, 9).toString('base64url');
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'dii-trademate-env-test-'));
  const identityEnvFile = join(root, 'identity.env');
  const customerEnvFile = join(root, 'trademate-customer.env');
  writeFileSync(identityEnvFile, [
    'IDENTITY_AWS_WORKLOAD_ISSUER=https://dii-aws-oidc.trademate.cfd/aws-email-oidc',
    'IDENTITY_AWS_WORKLOAD_TOKEN_ENDPOINT=https://dii-aws-oidc-token.trademate.cfd/aws-email-oidc/token',
    'IDENTITY_AWS_WORKLOAD_SIGNING_PRIVATE_KEY_FILE=/var/lib/metadusk-identity/aws-workload-signing-key.pem',
    'IDENTITY_AWS_WORKLOAD_ACCESS_AUD=' + accessAudience,
    '',
  ].join('\n'));
  return { root, identityEnvFile, customerEnvFile };
}

test('TradeMate DII secret reader maps the STS Token field to AWS_SESSION_TOKEN', () => {
  let observed;
  const result = defaultReadSecret({
    credentials: {
      AccessKeyId: 'ASIAEXAMPLE',
      SecretAccessKey: 'synthetic-secret',
      Token: 'synthetic-session-token',
    },
    spawn: (command, args, options) => {
      observed = { command, args, env: options.env };
      return { status: 0, stdout: '{"synthetic":"secret"}', stderr: '' };
    },
  });
  assert.equal(result, '{"synthetic":"secret"}');
  assert.equal(observed.command, 'aws');
  assert.equal(observed.env.AWS_SESSION_TOKEN, 'synthetic-session-token');
  assert.equal(observed.env.AWS_ACCESS_KEY_ID, 'ASIAEXAMPLE');
  assert.equal(observed.env.AWS_SECRET_ACCESS_KEY, 'synthetic-secret');
});

test('TradeMate DII secret sync writes the four required customer environment fields with root-only permissions', async () => {
  const paths = setup();
  try {
    let received;
    const ownershipRequests = [];
    const result = await installTradeMateCustomerEnv({
      ...paths,
      uid: 0,
      chown: (path, uid, gid) => ownershipRequests.push({ path, uid, gid }),
      credentialProviderFactory: ({ env }) => {
        assert.equal(env.IDENTITY_AWS_WORKLOAD_ISSUER, 'https://dii-aws-oidc.trademate.cfd/aws-email-oidc');
        return async () => ({ AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'secret', SessionToken: 'session' });
      },
      readSecret: ({ credentials, secretId }) => {
        received = { credentials, secretId };
        return JSON.stringify({
          TRADEMATE_IDENTITY_DATABASE_URL: databaseUrl,
          IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY: totpKey,
        TRADEMATE_IDENTITY_RATE_LIMIT_HMAC_KEY: rateLimitHmacKey,
          TRADEMATE_IDENTITY_RATE_LIMIT_HMAC_KEY: rateLimitHmacKey,
        });
      },
    });
    assert.deepEqual(result, { path: paths.customerEnvFile, fields: 4 });
    assert.equal(received.secretId, 'trademate/staging/dii-identity');
    assert.equal(received.credentials.AccessKeyId, 'ASIAEXAMPLE');
    const contents = readFileSync(paths.customerEnvFile, 'utf8');
    assert.match(contents, new RegExp('^TRADEMATE_IDENTITY_DATABASE_URL=' + databaseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'm'));
    assert.match(contents, new RegExp('^IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY=' + totpKey + '$', 'm'));
    assert.match(contents, new RegExp('^TRADEMATE_IDENTITY_RATE_LIMIT_HMAC_KEY=' + rateLimitHmacKey + '
    assert.equal(statSync(paths.customerEnvFile).mode & 0o777, 0o600);
    assert.equal(ownershipRequests.length, 2);
    assert.ok(ownershipRequests.every(x => x.uid === 0 && x.gid === 0));
  } finally {
    rmSync(paths.root, { recursive: true, force: true });
  }
});

test('TradeMate DII secret sync refuses a database URL outside the fixed proxy and a malformed TOTP key', async () => {
  const paths = setup();
  try {
    await assert.rejects(installTradeMateCustomerEnv({
      ...paths,
      uid: 0,
      credentialProviderFactory: () => async () => ({ AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'secret', SessionToken: 'session' }),
      readSecret: () => JSON.stringify({
        TRADEMATE_IDENTITY_DATABASE_URL: databaseUrl.replace('dii-db-egress', 'public-rds-host'),
        IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY: totpKey,
      }),
    }), /restricted staging connection contract/);
    assert.throws(() => readFileSync(paths.customerEnvFile), /ENOENT/);
    await assert.rejects(installTradeMateCustomerEnv({
      ...paths,
      uid: 0,
      credentialProviderFactory: () => async () => ({ AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'secret', SessionToken: 'session' }),
      readSecret: () => JSON.stringify({
        TRADEMATE_IDENTITY_DATABASE_URL: databaseUrl,
        IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY: 'bad',
        TRADEMATE_IDENTITY_RATE_LIMIT_HMAC_KEY: rateLimitHmacKey,
      }),
    }), /TOTP encryption key is malformed/);
  } finally {
    rmSync(paths.root, { recursive: true, force: true });
  }
});

test('TradeMate DII secret sync requires root execution', async () => {
  const paths = setup();
  try {
    await assert.rejects(installTradeMateCustomerEnv({ ...paths, uid: 1000 }), /as root/);
  } finally {
    rmSync(paths.root, { recursive: true, force: true });
  }
});
, 'm'));
    assert.match(contents, new RegExp('^IDENTITY_AWS_WORKLOAD_ACCESS_AUD=' + accessAudience + '
    assert.equal(statSync(paths.customerEnvFile).mode & 0o777, 0o600);
    assert.equal(ownershipRequests.length, 2);
    assert.ok(ownershipRequests.every(x => x.uid === 0 && x.gid === 0));
  } finally {
    rmSync(paths.root, { recursive: true, force: true });
  }
});

test('TradeMate DII secret sync refuses a database URL outside the fixed proxy and a malformed TOTP key', async () => {
  const paths = setup();
  try {
    await assert.rejects(installTradeMateCustomerEnv({
      ...paths,
      uid: 0,
      credentialProviderFactory: () => async () => ({ AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'secret', SessionToken: 'session' }),
      readSecret: () => JSON.stringify({
        TRADEMATE_IDENTITY_DATABASE_URL: databaseUrl.replace('dii-db-egress', 'public-rds-host'),
        IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY: totpKey,
      }),
    }), /restricted staging connection contract/);
    assert.throws(() => readFileSync(paths.customerEnvFile), /ENOENT/);
    await assert.rejects(installTradeMateCustomerEnv({
      ...paths,
      uid: 0,
      credentialProviderFactory: () => async () => ({ AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'secret', SessionToken: 'session' }),
      readSecret: () => JSON.stringify({
        TRADEMATE_IDENTITY_DATABASE_URL: databaseUrl,
        IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY: 'bad',
      }),
    }), /TOTP encryption key is malformed/);
  } finally {
    rmSync(paths.root, { recursive: true, force: true });
  }
});

test('TradeMate DII secret sync requires root execution', async () => {
  const paths = setup();
  try {
    await assert.rejects(installTradeMateCustomerEnv({ ...paths, uid: 1000 }), /as root/);
  } finally {
    rmSync(paths.root, { recursive: true, force: true });
  }
});
, 'm'));
    assert.equal(statSync(paths.customerEnvFile).mode & 0o777, 0o600);
    assert.equal(ownershipRequests.length, 2);
    assert.ok(ownershipRequests.every(x => x.uid === 0 && x.gid === 0));
  } finally {
    rmSync(paths.root, { recursive: true, force: true });
  }
});

test('TradeMate DII secret sync refuses a database URL outside the fixed proxy and a malformed TOTP key', async () => {
  const paths = setup();
  try {
    await assert.rejects(installTradeMateCustomerEnv({
      ...paths,
      uid: 0,
      credentialProviderFactory: () => async () => ({ AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'secret', SessionToken: 'session' }),
      readSecret: () => JSON.stringify({
        TRADEMATE_IDENTITY_DATABASE_URL: databaseUrl.replace('dii-db-egress', 'public-rds-host'),
        IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY: totpKey,
      }),
    }), /restricted staging connection contract/);
    assert.throws(() => readFileSync(paths.customerEnvFile), /ENOENT/);
    await assert.rejects(installTradeMateCustomerEnv({
      ...paths,
      uid: 0,
      credentialProviderFactory: () => async () => ({ AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'secret', SessionToken: 'session' }),
      readSecret: () => JSON.stringify({
        TRADEMATE_IDENTITY_DATABASE_URL: databaseUrl,
        IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY: 'bad',
      }),
    }), /TOTP encryption key is malformed/);
  } finally {
    rmSync(paths.root, { recursive: true, force: true });
  }
});

test('TradeMate DII secret sync requires root execution', async () => {
  const paths = setup();
  try {
    await assert.rejects(installTradeMateCustomerEnv({ ...paths, uid: 1000 }), /as root/);
  } finally {
    rmSync(paths.root, { recursive: true, force: true });
  }
});
