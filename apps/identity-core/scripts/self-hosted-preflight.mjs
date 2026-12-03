import { accessSync, constants, lstatSync, statSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AUTH_MODULE_ENV_VARS = Object.freeze([
  'IDENTITY_CUSTOMER_PROVIDER_MODULE',
  'IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE',
]);
const REQUIRED_MODULE_ENV_VARS = Object.freeze([
  'IDENTITY_CUSTOMER_METADATA_STORE_MODULE',
  'IDENTITY_SIGNING_KEY_PROVIDER_MODULE',
  'IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE',
]);

export function validateSelfHostedEnvironment(env = process.env, nodeVersion = process.versions.node, trustedOwnerUid = 0) {
  const errors = [];
  const major = Number(String(nodeVersion).split('.')[0]);
  if (!Number.isInteger(major) || major < 24) errors.push('Node.js 24 or later is required.');
  if (env.NODE_ENV === 'production') errors.push('Production startup remains release-gated.');
  if (env.NODE_ENV !== 'staging') errors.push('Set NODE_ENV=staging for the self-hosted staging profile.');
  if (!env.IDENTITY_CUSTOMER_TENANT_ID || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(env.IDENTITY_CUSTOMER_TENANT_ID)) {
    errors.push('A valid IDENTITY_CUSTOMER_TENANT_ID is required.');
  }
  if (env.IDENTITY_PERSISTENCE !== 'memory') errors.push('Delegated self-hosted mode requires IDENTITY_PERSISTENCE=memory; customer-owned adapters hold durable identity data.');
  if (env.IDENTITY_AUTO_MIGRATE === 'true') errors.push('Automatic PostgreSQL migrations are not part of the self-hosted customer-provider profile.');
  if (env.IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK !== 'true') errors.push('Set IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK=true so every external dependency must expose a health check.');
  const port = Number(env.PORT ?? 8788);
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push('PORT must be an integer between 1 and 65535.');
  const networkMode = env.IDENTITY_SELF_HOSTED_NETWORK_MODE ?? 'systemd';
  if (!['systemd', 'container', 'lambda'].includes(networkMode)) errors.push('IDENTITY_SELF_HOSTED_NETWORK_MODE must be systemd, container, or lambda.');
  const wildcardNetworkMode = networkMode === 'container' || networkMode === 'lambda';
  const allowedHosts = wildcardNetworkMode ? ['0.0.0.0', '::'] : ['127.0.0.1', '::1'];
  if (!allowedHosts.includes(env.HOST ?? '127.0.0.1')) {
    errors.push(wildcardNetworkMode
      ? 'Container and Lambda profiles must bind to 0.0.0.0 or ::.'
      : 'Systemd profile HOST must be loopback (127.0.0.1 or ::1).');
  }
  if (networkMode === 'lambda') {
    if (env.AWS_LAMBDA_EXEC_WRAPPER !== '/opt/bootstrap') errors.push('Lambda profile requires AWS_LAMBDA_EXEC_WRAPPER=/opt/bootstrap.');
    if (String(env.AWS_LWA_PORT ?? '') !== String(port)) errors.push('AWS_LWA_PORT must match PORT for the Lambda Web Adapter.');
    if (env.AWS_LWA_READINESS_CHECK_PATH !== '/health/ready') errors.push('Lambda profile requires AWS_LWA_READINESS_CHECK_PATH=/health/ready.');
    if (env.AWS_LWA_READINESS_CHECK_HEALTHY_STATUS !== '200-299') errors.push('Lambda readiness must accept only HTTP 200-299.');
    if (env.AWS_LWA_AUTHORIZATION_SOURCE !== 'x-mdi-client-authorization') errors.push('Lambda profile must restore client Authorization only from x-mdi-client-authorization.');
    if (env.IDENTITY_AUTO_MIGRATE === 'true') errors.push('Lambda profile must never run database migrations at startup.');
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
  const configuredAuthModules = AUTH_MODULE_ENV_VARS.filter(name => typeof env[name] === 'string' && env[name].trim());
  if (configuredAuthModules.length !== 1) {
    errors.push('Configure exactly one customer authentication module: IDENTITY_CUSTOMER_PROVIDER_MODULE or IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE.');
  }
  for (const name of [...REQUIRED_MODULE_ENV_VARS, ...configuredAuthModules]) {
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
