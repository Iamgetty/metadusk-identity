import { pathToFileURL } from 'node:url';
import { isAbsolute, resolve } from 'node:path';
import { assertFirstPartyAccountSecurityProvider } from './first-party-account-security-provider-contract.mjs';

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

  const loaded = await import(pathToFileURL(resolve(modulePath)).href);
  const factory = loaded.createFirstPartyAccountSecurityProvider ?? loaded.default;
  if (typeof factory !== 'function') {
    throw new TypeError('First-party account-security provider module must export createFirstPartyAccountSecurityProvider().');
  }
  const provider = await factory(Object.freeze({ ...dependencies }));
  return assertFirstPartyAccountSecurityProvider(provider, { requireProductionGuarantees });
}
