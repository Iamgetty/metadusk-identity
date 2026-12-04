import { readFileSync } from 'node:fs';
import { createPostgresPool } from '../src/postgres-persistence.mjs';
import { migrate } from '../src/migrations.mjs';
import { ManagedEd25519SigningKeyStore } from '../src/managed-signing-key-store.mjs';

const secretDir = '/var/lib/metadusk-identity';
const password = readFileSync(secretDir + '/db-password', 'utf8').trim();
process.env.DATABASE_URL = 'postgresql://dii_staging:' + password + '@identity-db:5432/metadusk_identity';
process.env.IDENTITY_MFA_ENCRYPTION_KEY = readFileSync(secretDir + '/mfa-encryption-key', 'utf8').trim();

let pool;
const report = (name, error = null) => {
  if (error) {
    process.stdout.write(name + ':failed (' + (error.code || error.name || 'UNKNOWN') + ')\n');
    process.exitCode = 1;
  } else {
    process.stdout.write(name + ':ok\n');
  }
};

try {
  pool = await createPostgresPool();
  await pool.query('SELECT 1');
  report('database');
  await migrate(pool);
  report('migrations');
  const signingModule = await import(process.env.IDENTITY_SIGNING_KEY_PROVIDER_MODULE);
  const signingProvider = await signingModule.createSigningKeyProvider({ env: process.env });
  const signing = new ManagedEd25519SigningKeyStore(signingProvider);
  report('signing-key', await signing.healthCheck() === true ? null : new Error('health check false'));
  const limiterModule = await import(process.env.IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE);
  const limiter = await limiterModule.createAccountSecurityRateLimiter({ env: process.env, pool });
  report('rate-limiter', await limiter.healthCheck() === true ? null : new Error('health check false'));
  const emailModule = await import(process.env.IDENTITY_EMAIL_DELIVERY_PROVIDER_MODULE);
  const email = await emailModule.createEmailDeliveryProvider({ env: process.env });
  report('mailpit', await email.healthCheck() === true ? null : new Error('health check false'));
} catch (error) {
  report('staging-dependency-qualification', error);
} finally {
  if (pool) await pool.end();
}
