import { pathToFileURL } from 'node:url';
import { dirname, isAbsolute, resolve } from 'node:path';
import { lstatSync, realpathSync } from 'node:fs';
import { assertFirstPartyAccountSecurityProvider } from './first-party-account-security-provider-contract.mjs';

function assertTrustedProviderModule(modulePath) {
  const resolved = resolve(modulePath);
  const canonical = realpathSync(resolved);
  if (canonical !== resolved) {
    throw new TypeError('First-party account-security provider path must not traverse symbolic links.');
  }

  const file = lstatSync(resolved);
  const directory = lstatSync(dirname(resolved));
  const trustedUid = process.getuid?.() ?? 0;
  if (file.isSymbolicLink() || !file.isFile()) {
    throw new TypeError('First-party account-security provider must be a regular file, not a symbolic link.');
  }
  if (directory.isSymbolicLink() || !directory.isDirectory()) {
    throw new TypeError('First-party account-security provider directory must be a real directory.');
  }
  for (const [label, stat] of [['file', file], ['directory', directory]]) {
    if (stat.uid !== 0 && stat.uid !== trustedUid) {
      throw new TypeError('First-party account-security provider ' + label + ' must be owned by root or the trusted runtime account.');
    }
    if ((stat.mode & 0o022) !== 0) {
      throw new TypeError('First-party account-security provider ' + label + ' must not be group-writable or world-writable.');
    }
  }
  return resolved;
}

/**
 * Load the first-party account-security authority through an explicit,
 * operator-selected provider module. Module paths are trusted deployment
 * configuration, never values accepted from an API request.
 *
 * The built-in PostgreSQL adapter remains the compatibility default until
 * another provider has passed the same contract and independent conformance.
 */
export async function loadFirstPartyAccountSecurityProvider({
  modulePath,
  postgresProviderFactory,
  dependencies,
  requireProductionGuarantees = false,
}) {
  if (modulePath === undefined || modulePath === '' || modulePath === 'builtin:postgres') {
    if (typeof postgresProviderFactory !== 'function') {
      throw new TypeError('The built-in first-party account-security provider factory is required.');
    }
    const provider = await postgresProviderFactory(dependencies);
    return assertFirstPartyAccountSecurityProvider(provider, { requireProductionGuarantees });
  }

  if (typeof modulePath !== 'string' || modulePath.length > 4096 ||
      modulePath.trim() !== modulePath || !isAbsolute(modulePath)) {
    throw new TypeError('IDENTITY_FIRST_PARTY_ACCOUNT_SECURITY_PROVIDER_MODULE must be an absolute trusted module path or builtin:postgres.');
  }

  const trustedModulePath = assertTrustedProviderModule(modulePath);
  const loaded = await import(pathToFileURL(trustedModulePath).href);
  const factory = loaded.createFirstPartyAccountSecurityProvider ?? loaded.default;
  if (typeof factory !== 'function') {
    throw new TypeError('First-party account-security provider module must export createFirstPartyAccountSecurityProvider().');
  }
  const provider = await factory(Object.freeze({ ...dependencies }));
  return assertFirstPartyAccountSecurityProvider(provider, { requireProductionGuarantees });
}
