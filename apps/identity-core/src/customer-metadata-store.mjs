const GROUPS = Object.freeze({
  applications: ['create', 'list', 'find', 'authenticate', 'rotate', 'revoke'],
  organisations: ['create', 'find', 'listForIdentity', 'membership', 'members', 'addMember', 'updateRole', 'removeMember'],
  serviceIdentities: ['create', 'find', 'authenticate', 'rotate', 'revoke'],
  federation: ['create', 'list', 'find', 'findByAudience', 'revoke'],
  oauthState: ['getConsent', 'saveConsent', 'createPending', 'consumePending', 'createAuthorizationCode', 'redeemAuthorizationCode', 'recordIssuedToken', 'isTokenRevoked', 'revokeToken', 'revokeConsent'],
});

export const CUSTOMER_METADATA_STORE_CONTRACT_VERSION = '1.1.0';
export const CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION = '1.1.0';

export function validateCustomerMetadataStore(provider) {
  if (provider?.contractVersion !== CUSTOMER_METADATA_STORE_CONTRACT_VERSION) {
    throw new TypeError('Customer metadata store contractVersion must equal ' + CUSTOMER_METADATA_STORE_CONTRACT_VERSION + '.');
  }
  if (provider?.oauthState?.contractVersion !== CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION) {
    throw new TypeError('Customer OAuth/OIDC state store contractVersion must equal ' + CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION + '.');
  }
  const missing = [];
  for (const [group, methods] of Object.entries(GROUPS)) {
    for (const method of methods) {
      if (typeof provider?.[group]?.[method] !== 'function') missing.push(group + '.' + method);
    }
  }
  if (missing.length) {
    throw new TypeError('Customer metadata store is missing required methods: ' + missing.join(', ') + '.');
  }
  return Object.freeze({
    contractVersion: CUSTOMER_METADATA_STORE_CONTRACT_VERSION,
    oauthStateContractVersion: CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION,
    groups: Object.freeze(Object.fromEntries(Object.entries(GROUPS).map(([name, methods]) => [name, Object.freeze([...methods])]))),
  });
}

function createDelegatedGroup(provider, group, context) {
  return Object.freeze(Object.fromEntries(GROUPS[group].map(method => [
    method,
    async (...args) => {
      const result = await provider[group][method](...args, context);
      if (group === 'oauthState' && method === 'isTokenRevoked' && typeof result !== 'boolean') {
        throw new TypeError('Customer OAuth state store isTokenRevoked() must return a boolean.');
      }
      return result;
    },
  ])));
}

/**
 * Delegates identity metadata and OAuth/OIDC protocol state to the integrator's
 * own durable store. The provider owns persistence, transactionality, tenant
 * isolation, uniqueness, expiry and atomic single-use/revocation semantics.
 * This adapter never falls back to a process-local registry.
 */
export function createCustomerMetadataRegistries({ provider, tenantId }) {
  if (typeof tenantId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(tenantId)) {
    throw new TypeError('A valid customer tenant identifier is required.');
  }
  validateCustomerMetadataStore(provider);
  const context = Object.freeze({ tenantId });
  const baseOauthStateStore = createDelegatedGroup(provider, 'oauthState', context);
  const optionalOauthMethods = ['getAuthorizationCodeChallenge','createRefreshToken','rotateRefreshToken','revokeRefreshToken','listConsents'];
  const applicationRegistry = Object.freeze({
    ...createDelegatedGroup(provider, 'applications', context),
    updateScopes: async (...args) => {
      if (typeof provider.applications?.updateScopes !== 'function') throw new TypeError('Customer application registry must implement updateScopes().');
      return provider.applications.updateScopes(...args, context);
    },
  });
  const serviceIdentityRegistry = Object.freeze({
    ...createDelegatedGroup(provider, 'serviceIdentities', context),
    list: async (...args) => {
      if (typeof provider.serviceIdentities?.list !== 'function') throw new TypeError('Customer service-identity registry must implement list().');
      return provider.serviceIdentities.list(...args, context);
    },
    updateScopes: async (...args) => {
      if (typeof provider.serviceIdentities?.updateScopes !== 'function') throw new TypeError('Customer service-identity registry must implement updateScopes().');
      return provider.serviceIdentities.updateScopes(...args, context);
    },
  });
  const oauthStateStore = Object.freeze({
    ...baseOauthStateStore,
    ...Object.fromEntries(optionalOauthMethods.map(method => [method, async (...args) => {
      if (typeof provider.oauthState?.[method] !== 'function') throw new TypeError('Customer OAuth state store must implement ' + method + '().');
      return provider.oauthState[method](...args, context);
    }])),
  });
  const healthCheck = async () => typeof provider.healthCheck !== 'function' || (await provider.healthCheck(context)) === true;
  return Object.freeze({
    healthCheck,
    applicationRegistry,
    organisationRegistry: createDelegatedGroup(provider, 'organisations', context),
    serviceIdentityRegistry,
    federationRegistry: createDelegatedGroup(provider, 'federation', context),
    oauthStateStore,
    revocationStore: oauthStateStore,
    oidcLoginStateStore: Object.freeze({
      saveOidcLoginState: (...args) => {
        if (typeof provider.oauthState?.saveOidcLoginState !== 'function') throw new TypeError('Customer metadata provider does not support OIDC login state.');
        return provider.oauthState?.saveOidcLoginState(...args, context);
      },
      consumeOidcLoginState: (...args) => {
        if (typeof provider.oauthState?.consumeOidcLoginState !== 'function') throw new TypeError('Customer metadata provider does not support OIDC login state.');
        return provider.oauthState?.consumeOidcLoginState(...args, context);
      },
      saveOidcSession: (...args) => {
        if (typeof provider.oauthState?.saveOidcSession !== 'function') throw new TypeError('Customer metadata provider does not support OIDC sessions.');
        return provider.oauthState?.saveOidcSession(...args, context);
      },
      getOidcSession: (...args) => {
        if (typeof provider.oauthState?.getOidcSession !== 'function') throw new TypeError('Customer metadata provider does not support OIDC sessions.');
        return provider.oauthState?.getOidcSession(...args, context);
      },
      deleteOidcSession: (...args) => {
        if (typeof provider.oauthState?.deleteOidcSession !== 'function') throw new TypeError('Customer metadata provider does not support OIDC sessions.');
        return provider.oauthState?.deleteOidcSession(...args, context);
      },
      saveOidcIdentity: (...args) => {
        if (typeof provider.oauthState?.saveOidcIdentity !== 'function') throw new TypeError('Customer metadata provider does not support OIDC identity snapshots.');
        return provider.oauthState?.saveOidcIdentity(...args, context);
      },
      getOidcIdentity: (...args) => {
        if (typeof provider.oauthState?.getOidcIdentity !== 'function') throw new TypeError('Customer metadata provider does not support OIDC identity snapshots.');
        return provider.oauthState?.getOidcIdentity(...args, context);
      },
    }),
    cleanupExpired: async () => {
      if (typeof provider.cleanupExpired !== 'function') return 0;
      return provider.cleanupExpired(context);
    },
    close: async () => {
      if (typeof provider.close === 'function') await provider.close();
    },
  });
}
