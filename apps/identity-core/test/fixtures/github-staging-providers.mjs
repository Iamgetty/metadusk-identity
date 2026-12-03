import { generateKeyPairSync, sign } from 'node:crypto';

const subject = 'github-synthetic-user';
const sessionToken = 'github-synthetic-session-token-0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
const authTime = new Date(Date.now() - 60_000).toISOString();
let sessionActive = true;
let displayName = 'GitHub Synthetic User';

export function createCustomerIdentityProvider({ tenantId }) {
  return {
    contractVersion: '2.0.0',
    async healthCheck(context) { return context.tenantId === tenantId; },
    async authenticate(credentials, context) {
      if (context.tenantId !== tenantId || credentials?.email !== 'synthetic-user@example.test' ||
          credentials?.password !== 'synthetic-only-password-not-for-real-accounts') return null;
      sessionActive = true;
      return { subject, sessionToken, expiresAt, authTime };
    },
    async verifySession(token, context) {
      if (context.tenantId !== tenantId || token !== sessionToken || !sessionActive) return null;
      return { subject, expiresAt, authTime };
    },
    async revokeSession(token, context) {
      if (context.tenantId !== tenantId || token !== sessionToken) return false;
      sessionActive = false;
      return true;
    },
    async getIdentity(value, context) {
      if (context.tenantId !== tenantId || value !== subject) return null;
      return { subject, email: 'synthetic-user@example.test', displayName, status: 'active' };
    },
    async updateProfile(value, patch, context) {
      if (context.tenantId !== tenantId || value !== subject) return null;
      if (typeof patch.displayName === 'string') displayName = patch.displayName;
      return { subject, email: 'synthetic-user@example.test', displayName, status: 'active' };
    },
  };
}

const groups = {
  applications: ['create', 'list', 'find', 'authenticate', 'rotate', 'revoke'],
  organisations: ['create', 'find', 'listForIdentity', 'membership', 'members', 'addMember', 'updateRole', 'removeMember'],
  serviceIdentities: ['create', 'find', 'authenticate', 'rotate', 'revoke'],
  federation: ['create', 'list', 'find', 'findByAudience', 'revoke'],
  oauthState: ['getConsent', 'saveConsent', 'createPending', 'consumePending', 'createAuthorizationCode', 'getAuthorizationCodeChallenge', 'redeemAuthorizationCode', 'recordIssuedToken', 'isTokenRevoked', 'revokeToken', 'revokeConsent'],
};

export function createCustomerMetadataStore({ tenantId }) {
  const provider = { contractVersion: '1.1.0', oauthState: { contractVersion: '1.1.0' } };
  for (const [group, methods] of Object.entries(groups)) {
    provider[group] = {};
    for (const method of methods) {
      provider[group][method] = async () => {
        if (group === 'oauthState' && method === 'isTokenRevoked') return false;
        if (['list', 'listForIdentity', 'members'].includes(method)) return [];
        if (method === 'authenticate') return null;
        if (method === 'membership' || method === 'find' || method === 'findByAudience' || method === 'getConsent') return null;
        if (method === 'revoke' || method === 'revokeConsent') return false;
        return null;
      };
    }
  }
  provider.oauthState.contractVersion = '1.2.0';
  provider.healthCheck = async context => context.tenantId === tenantId;
  return provider;
}

export function createSigningKeyProvider() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const exported = publicKey.export({ format: 'jwk' });
  const record = {
    kid: 'github-synthetic-ed25519',
    publicJwk: { kty: 'OKP', crv: 'Ed25519', x: exported.x, use: 'sig', alg: 'EdDSA', kid: 'github-synthetic-ed25519' },
  };
  return {
    contractVersion: '1.0.0',
    getActiveKey() { return record; },
    getPublicKeys() { return [record]; },
    async sign({ signingInput }) {
      return sign(null, Buffer.from(signingInput), privateKey).toString('base64url');
    },
    async healthCheck() { return true; },
  };
}

export function createAccountSecurityRateLimiter() {
  const limiter = async () => true;
  limiter.healthCheck = async () => true;
  return limiter;
}
