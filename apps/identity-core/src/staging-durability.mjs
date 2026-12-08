import { Buffer } from 'node:buffer';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const required = (env, name) => typeof env[name] === 'string' && env[name].trim().length > 0;
const decodeKey = value => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === 32 && decoded.toString('base64url') === value ? decoded : null;
};

export function loadMfaEncryptionKey(env = process.env) {
  if (required(env, 'IDENTITY_MFA_ENCRYPTION_KEY') && required(env, 'IDENTITY_MFA_ENCRYPTION_KEY_FILE')) {
    throw new TypeError('Configure either the MFA encryption key or its protected file, not both.');
  }
  if (required(env, 'IDENTITY_MFA_ENCRYPTION_KEY_FILE')) {
    const path = env.IDENTITY_MFA_ENCRYPTION_KEY_FILE;
    if (!isAbsolute(path)) throw new TypeError('The MFA encryption key file path must be absolute.');
    const stat = lstatSync(path);
    if (stat.isSymbolicLink() || !stat.isFile() || (stat.mode & 0o077) !== 0) {
      throw new TypeError('The MFA encryption key file must be a regular owner-only file.');
    }
    const key = decodeKey(readFileSync(path, 'utf8').trim());
    if (!key) throw new TypeError('The MFA encryption key file must contain a canonical 32-byte base64url key.');
    return key;
  }
  const key = decodeKey(env.IDENTITY_MFA_ENCRYPTION_KEY);
  if (!key) throw new TypeError('IDENTITY_MFA_ENCRYPTION_KEY must be a canonical 32-byte base64url key.');
  return key;
}

/**
 * Durable first-party staging is deliberately opt-in and customer-database-owned.
 * This validates configuration only; it never connects, migrates or provisions.
 */
export function validateDurableStagingEnvironment(env = process.env) {
  const errors = [];
  if (env.IDENTITY_STAGING_DURABLE !== 'true') errors.push('IDENTITY_STAGING_DURABLE must be explicitly true.');
  if (env.NODE_ENV !== 'staging') errors.push('NODE_ENV must be staging.');
  if (env.IDENTITY_AUTHORITY !== 'metadusk') errors.push('IDENTITY_AUTHORITY must be metadusk.');
  if (env.IDENTITY_PERSISTENCE !== 'postgres') errors.push('IDENTITY_PERSISTENCE must be postgres.');
  if (env.IDENTITY_DATABASE_OWNER !== 'customer') errors.push('IDENTITY_DATABASE_OWNER must explicitly be customer.');
  if (env.IDENTITY_AUTO_MIGRATE !== 'false') errors.push('IDENTITY_AUTO_MIGRATE must be explicitly false; the database owner applies migrations.');
  if (!required(env, 'IDENTITY_CUSTOMER_DATABASE_URL')) errors.push('IDENTITY_CUSTOMER_DATABASE_URL is required.');
  else {
    try {
      const url = new URL(env.IDENTITY_CUSTOMER_DATABASE_URL);
      if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname || url.pathname === '/') {
        errors.push('IDENTITY_CUSTOMER_DATABASE_URL must be a PostgreSQL connection URL.');
      }
    } catch { errors.push('IDENTITY_CUSTOMER_DATABASE_URL must be a valid PostgreSQL connection URL.'); }
  }
  if (!required(env, 'IDENTITY_SIGNING_KEY_PROVIDER_MODULE')) errors.push('A durable signing-key provider is required.');
  if (!required(env, 'IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE')) errors.push('A distributed account-security rate limiter is required.');
  if (!required(env, 'IDENTITY_EMAIL_DELIVERY_PROVIDER_MODULE')) errors.push('A first-party email delivery provider is required for recovery.');
  try { loadMfaEncryptionKey(env).fill(0); } catch { errors.push('A protected canonical 32-byte MFA encryption key is required.'); }
  if (env.IDENTITY_CUSTOMER_PROVIDER_MODULE || env.IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE ||
      env.IDENTITY_CUSTOMER_METADATA_STORE_MODULE || env.IDENTITY_CUSTOMER_TENANT_ID) {
    errors.push('First-party durable staging cannot load delegated customer identity or metadata adapters.');
  }
  if (env.IDENTITY_SIGNING_KEY_PROVIDER_MODULE === 'builtin:aws-kms') {
    for (const name of ['AWS_REGION', 'IDENTITY_KMS_TENANT_ID', 'IDENTITY_KMS_KEY_NAMESPACE',
      'IDENTITY_KMS_ACTIVE_KEY_ID', 'IDENTITY_KMS_VERIFY_KEY_IDS']) {
      if (!required(env, name)) errors.push(name + ' is required for the AWS KMS signing provider.');
    }
  }
  if (env.IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE === 'builtin:postgres' &&
      !required(env, 'IDENTITY_CUSTOMER_DATABASE_URL')) {
    errors.push('PostgreSQL rate limiting requires the customer-owned DII database.');
  }
  if (env.IDENTITY_EMAIL_DELIVERY_PROVIDER_MODULE === 'builtin:cloudflare-relay') {
    for (const name of ['IDENTITY_EMAIL_RELAY_URL', 'IDENTITY_AWS_WORKLOAD_ISSUER',
      'IDENTITY_AWS_WORKLOAD_SIGNING_PRIVATE_KEY_FILE', 'IDENTITY_AWS_WORKLOAD_ACCESS_AUD',
      'IDENTITY_AWS_WORKLOAD_TOKEN_ENDPOINT']) {
      if (!required(env, name)) errors.push(name + ' is required for the Cloudflare email relay.');
    }
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}
