import { accessSync, constants, lstatSync, statSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CUSTOMER_MODULE_ENV_VARS = Object.freeze([
  'IDENTITY_CUSTOMER_PROVIDER_MODULE',
  'IDENTITY_CUSTOMER_METADATA_STORE_MODULE',
]);
const SHARED_MODULE_ENV_VARS = Object.freeze([
  'IDENTITY_SIGNING_KEY_PROVIDER_MODULE',
  'IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE',
]);
const FIRST_PARTY_MODULE_ENV_VARS = Object.freeze(['IDENTITY_EMAIL_DELIVERY_PROVIDER_MODULE']);

export function validateSelfHostedEnvironment(env = process.env, nodeVersion = process.versions.node, trustedOwnerUid = 0) {
  const errors = [];
  const major = Number(String(nodeVersion).split('.')[0]);
  if (!Number.isInteger(major) || major < 24) errors.push('Node.js 24 or later is required.');
  if (env.NODE_ENV === 'production') errors.push('Production startup remains release-gated.');
  if (env.NODE_ENV !== 'staging') errors.push('Set NODE_ENV=staging for the self-hosted staging profile.');
  const authority = env.IDENTITY_AUTHORITY ?? 'customer';
  if (!['customer', 'metadusk'].includes(authority)) errors.push('IDENTITY_AUTHORITY must be customer or metadusk.');
  if (authority === 'customer') {
    if (!env.IDENTITY_CUSTOMER_TENANT_ID || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(env.IDENTITY_CUSTOMER_TENANT_ID)) {
      errors.push('A valid IDENTITY_CUSTOMER_TENANT_ID is required for customer authority.');
    }
    if (env.IDENTITY_PERSISTENCE !== 'memory') errors.push('Delegated customer authority requires IDENTITY_PERSISTENCE=memory; customer-owned adapters hold durable identity data.');
    if (env.IDENTITY_AUTO_MIGRATE === 'true') errors.push('Automatic PostgreSQL migrations are not part of the delegated customer-provider profile.');
  } else {
    if (env.IDENTITY_CUSTOMER_TENANT_ID || env.IDENTITY_CUSTOMER_PROVIDER_MODULE || env.IDENTITY_CUSTOMER_METADATA_STORE_MODULE) {
      errors.push('Metadusk authority must not configure customer-owned identity or metadata providers.');
    }
    if (env.IDENTITY_PERSISTENCE !== 'postgres') errors.push('Metadusk authority requires IDENTITY_PERSISTENCE=postgres.');
    if (env.IDENTITY_AUTO_MIGRATE !== 'true') errors.push('Metadusk staging authority requires explicit IDENTITY_AUTO_MIGRATE=true.');
  }
  if (authority === 'metadusk') {
    const key = env.IDENTITY_MFA_ENCRYPTION_KEY;
    let decoded;
    try { decoded = Buffer.from(typeof key === 'string' ? key : '', 'base64url'); } catch { decoded = Buffer.alloc(0); }
    if (decoded.length !== 32 || decoded.toString('base64url') !== key) errors.push('IDENTITY_MFA_ENCRYPTION_KEY must be a canonical base64url-encoded 32-byte key.');
  }
  if (env.IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK !== 'true') errors.push('Set IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK=true so every external dependency must expose a health check.');
  const port = Number(env.PORT ?? 8788);
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push('PORT must be an integer between 1 and 65535.');
  const networkMode = env.IDENTITY_SELF_HOSTED_NETWORK_MODE ?? 'systemd';
  if (!['systemd', 'container'].includes(networkMode)) errors.push('IDENTITY_SELF_HOSTED_NETWORK_MODE must be systemd or container.');
  const allowedHosts = networkMode === 'container' ? ['0.0.0.0', '::'] : ['127.0.0.1', '::1'];
  if (!allowedHosts.includes(env.HOST ?? '127.0.0.1')) {
    errors.push(networkMode === 'container'
      ? 'Container profile HOST must bind to 0.0.0.0 or ::.'
      : 'Systemd profile HOST must be loopback (127.0.0.1 or ::1).');
  }
  try {
    const issuer = new URL(env.IDENTITY_ISSUER ?? '');
    if (issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.search || issuer.hash) {
      errors.push('IDENTITY_ISSUER must be a canonical HTTPS URL without credentials, query or fragment.');
    }
  } catch {
    errors.push('IDENTITY_ISSUER must be a valid HTTPS URL.');
  }
  const audiences = String(env.IDENTITY_TOKEN_AUDIENCES ?? '').split(',').map(value => value.trim()).filter(Boolean);
  if (!audiences.length) errors.push('IDENTITY_TOKEN_AUDIENCES must contain at least one configured audience.');
  const moduleEnvVars = authority === 'metadusk'
    ? [...SHARED_MODULE_ENV_VARS, ...FIRST_PARTY_MODULE_ENV_VARS]
    : [...CUSTOMER_MODULE_ENV_VARS, ...SHARED_MODULE_ENV_VARS];
  for (const name of moduleEnvVars) {
    const value = env[name];
    if (typeof value !== 'string' || !value.trim()) {
      errors.push(name + ' must point to a trusted provider module.');
      continue;
    }
    if (!isAbsolute(value)) {
      errors.push(name + ' must use an absolute path in the self-hosted profile.');
      continue;
    }
    try {
      const modulePath = resolve(value);
      accessSync(modulePath, constants.R_OK);
      const linkStat = lstatSync(modulePath);
      const stat = statSync(modulePath);
      if (linkStat.isSymbolicLink() || !stat.isFile()) errors.push(name + ' must point directly to a regular file, not a symbolic link.');
      else if (stat.uid !== trustedOwnerUid && stat.uid !== 0) errors.push(name + ' must be owned by root or the trusted deployment account.');
      else if ((stat.mode & 0o022) !== 0) errors.push(name + ' must not be group-writable or world-writable.');
      let directory = dirname(modulePath);
      while (true) {
        const directoryStat = statSync(directory);
        if (directoryStat.uid !== trustedOwnerUid && directoryStat.uid !== 0) {
          errors.push(name + ' must be stored under directories owned by the trusted deployment account.');
          break;
        }
        if ((directoryStat.mode & 0o022) !== 0) {
          errors.push(name + ' must be stored under directories that are not group-writable or world-writable.');
          break;
        }
        const parent = dirname(directory);
        if (parent === directory) break;
        directory = parent;
      }
    } catch {
      errors.push(name + ' does not point to a readable provider module.');
    }
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const result = validateSelfHostedEnvironment();
  if (!result.ok) {
    process.stderr.write('Self-hosted preflight failed:\n' + result.errors.map(error => '- ' + error).join('\n') + '\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('Self-hosted staging preflight passed. No provider modules were executed.\n');
  }
}
