import { writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseOptions } from '../args.mjs';
import { IdentityCliError } from '../errors.mjs';

const CONTRACT_VERSION = '1.0.0';
const REQUIRED_METHODS = Object.freeze(['authenticate', 'verifySession', 'revokeSession', 'getIdentity', 'updateProfile']);
const TENANT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

const TEMPLATE = `/**
 * Customer-owned Metadusk Identity provider adapter.
 *
 * Replace every TODO with calls into YOUR existing identity/authentication system.
 * Do not create a second credential database for Metadusk Identity.
 * Do not return password hashes, MFA seeds, recovery secrets or customer-issued
 * credentials other than the short-lived sessionToken returned by authenticate().
 *
 * Contract version: 1.0.0
 */
export async function createCustomerIdentityProvider({ tenantId, env }) {
  if (!tenantId) throw new Error('A tenant ID is required');

  // TODO: connect to your existing identity service/database using env.
  // Do not migrate or copy customer identity records into Metadusk Identity.

  return {
    contractVersion: '1.0.0',

    async authenticate(credentials, context) {
      // TODO: verify credentials using your existing authentication service.
      // Return null for invalid credentials.
      // On success return { subject, sessionToken, expiresAt, authTime? }.
      // sessionToken must be URL-safe and 40–128 characters.
      throw new Error('TODO: implement customer-owned authentication');
    },

    async verifySession(sessionToken, context) {
      // TODO: verify this token against your existing session authority.
      // Return { subject, expiresAt, authTime? } or null.
      throw new Error('TODO: implement customer-owned session verification');
    },

    async revokeSession(sessionToken, context) {
      // TODO: revoke the session in your existing session authority.
      // Return true only when the session is confirmed revoked.
      throw new Error('TODO: implement customer-owned session revocation');
    },

    async getIdentity(subject, context) {
      // TODO: retrieve only approved public claims from your existing identity store.
      // Return { subject, email?, displayName?, status: 'active'|'suspended'|'closed' }.
      throw new Error('TODO: implement customer identity lookup');
    },

    async updateProfile(subject, patch, context) {
      // TODO: update allowed profile fields in your existing identity store.
      // Only displayName is currently accepted by the adapter contract.
      throw new Error('TODO: implement customer-owned profile update');
    },

    // Optional: omit healthCheck entirely if your provider has no readiness probe.
    // If supplied, it must return exactly true when the provider is ready.
    // async healthCheck(context) { return true; },
  };
}
`;

function safeFailure(message, code = 'PROVIDER_VALIDATION_FAILED') {
  return new IdentityCliError(message, code);
}

export async function runProvider(action, args, io = {}) {
  const out = io.stdout ?? process.stdout;
  if (action === 'init') {
    const options = parseOptions(args, ['module']);
    const target = resolve(options.module || 'customer-identity-provider.mjs');
    if (extname(target) !== '.mjs') throw safeFailure('Provider module must use the .mjs extension.', 'INVALID_PROVIDER_MODULE');
    try {
      await writeFile(target, TEMPLATE, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error?.code === 'EEXIST') throw safeFailure('Provider module already exists; it was not overwritten.', 'PROVIDER_MODULE_EXISTS');
      throw safeFailure('Provider module could not be created.', 'PROVIDER_MODULE_WRITE_FAILED');
    }
    out.write('Customer provider starter created: ' + target + '\n');
    out.write('This is a scaffold, not a working adapter. Implement each TODO against your existing identity system.\n');
    out.write('No customer credentials or identity records were created or copied.\n');
    return;
  }

  if (action === 'validate') {
    const options = parseOptions(args, ['module', 'tenant-id']);
    if (!options.module) throw safeFailure('Usage: mdi provider validate --module <local-file.mjs> --tenant-id <tenant>', 'INVALID_ARGUMENT');
    const tenantId = options['tenant-id'] || (io.env ?? process.env).MDI_CUSTOMER_TENANT_ID;
    if (typeof tenantId !== 'string' || !TENANT_PATTERN.test(tenantId)) throw safeFailure('A valid --tenant-id or MDI_CUSTOMER_TENANT_ID is required.', 'INVALID_TENANT_ID');
    const modulePath = resolve(options.module);
    if (extname(modulePath) !== '.mjs') throw safeFailure('Provider module must use the .mjs extension.', 'INVALID_PROVIDER_MODULE');

    let imported;
    try {
      imported = await import(pathToFileURL(modulePath).href);
    } catch {
      throw safeFailure('Provider module could not be loaded. Check its local imports and syntax.', 'PROVIDER_MODULE_LOAD_FAILED');
    }
    const factory = imported.createCustomerIdentityProvider ?? imported.default;
    if (typeof factory !== 'function') throw safeFailure('Provider module must export createCustomerIdentityProvider() or a default factory.', 'INVALID_PROVIDER_FACTORY');

    let provider;
    try {
      provider = await factory({ tenantId, env: io.env ?? process.env });
    } catch {
      throw safeFailure('Provider factory failed. Provider exception details were suppressed.', 'PROVIDER_FACTORY_FAILED');
    }

    if (provider?.contractVersion !== CONTRACT_VERSION) {
      throw safeFailure('Provider contractVersion must equal ' + CONTRACT_VERSION + '.', 'PROVIDER_CONTRACT_VERSION_MISMATCH');
    }
    const missing = REQUIRED_METHODS.filter(name => typeof provider?.[name] !== 'function');
    if (missing.length) throw safeFailure('Provider is missing required methods: ' + missing.join(', '), 'PROVIDER_CONTRACT_INVALID');

    let health = 'not implemented (optional)';
    if (typeof provider.healthCheck === 'function') {
      try {
        const ready = await provider.healthCheck({ tenantId });
        if (ready !== true) throw safeFailure('Optional provider healthCheck() did not return exactly true.', 'PROVIDER_NOT_READY');
        health = 'passed';
      } catch (error) {
        if (error instanceof IdentityCliError) throw error;
        throw safeFailure('Optional provider healthCheck() failed; provider details were suppressed.', 'PROVIDER_NOT_READY');
      }
    }

    out.write('Customer provider contract validation passed.\n');
    out.write('Contract: ' + CONTRACT_VERSION + '\n');
    out.write('Required methods: ' + REQUIRED_METHODS.join(', ') + '\n');
    out.write('Optional healthCheck: ' + health + '\n');
    out.write('Note: this checks module loading and contract shape only; it does not authenticate a test user or prove session revocation.\n');
    out.write('Only validate provider modules you trust: importing a local module executes its code.\n');
    return;
  }

  throw safeFailure('Usage: mdi provider init|validate ...', 'INVALID_ARGUMENT');
}
