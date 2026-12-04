import { createHash, randomBytes } from 'node:crypto';

const fail = (message, code) => Object.assign(new Error(message), { code });
const digest = value => createHash('sha256').update(value, 'utf8').digest('hex');
const scopePattern = /^[a-z][a-z0-9:_-]{0,79}$/;

function validAudience(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === 'https:' && !url.username && !url.password &&
    !url.search && !url.hash && url.pathname === '/' && url.href === value;
}

/** In-memory development adapter. Never use as the production trust store. */
export class InMemoryFederationRegistry {
  #resources = new Map();

  async create({ ownerIdentityId, name, audience, clientIds, scopes }) {
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) {
      throw fail('Resource-server name must contain 2 to 100 characters.', 'INVALID_RESOURCE_NAME');
    }
    if (!validAudience(audience)) throw fail('Resource audience must be a canonical HTTPS origin.', 'INVALID_RESOURCE_AUDIENCE');
    if (typeof ownerIdentityId !== 'string' || !ownerIdentityId) throw fail('An owner identity is required.', 'INVALID_RESOURCE_OWNER');
    if (!Array.isArray(clientIds) || clientIds.length < 1 || clientIds.length > 20 ||
        new Set(clientIds).size !== clientIds.length || clientIds.some(v => typeof v !== 'string' || !/^mdi_app_[a-f0-9]{32}$/.test(v))) {
      throw fail('One to 20 unique application client IDs are required.', 'INVALID_RESOURCE_CLIENTS');
    }
    if (!Array.isArray(scopes) || scopes.length < 1 || scopes.length > 50 ||
        new Set(scopes).size !== scopes.length || scopes.some(v => typeof v !== 'string' || !scopePattern.test(v))) {
      throw fail('One to 50 unique, valid resource scopes are required.', 'INVALID_RESOURCE_SCOPES');
    }
    if ([...this.#resources.values()].some(v => v.audience === audience && v.status === 'active')) {
      throw fail('An active resource server already owns this audience.', 'RESOURCE_AUDIENCE_EXISTS');
    }
    const now = new Date().toISOString();
    const resource = { id: 'mdi_res_' + randomBytes(16).toString('hex'), ownerIdentityId,
      name: name.trim(), audience, clientIds: [...clientIds], scopes: [...scopes],
      status: 'active', createdAt: now, updatedAt: now };
    this.#resources.set(resource.id, resource);
    return structuredClone(resource);
  }

  async list(ownerIdentityId) {
    return [...this.#resources.values()].filter(v => v.ownerIdentityId === ownerIdentityId).map(v => structuredClone(v));
  }

  async find(id) {
    const v = this.#resources.get(id);
    return v ? structuredClone(v) : null;
  }

  async findByAudience(audience) {
    const v = [...this.#resources.values()].find(x => x.audience === audience && x.status === 'active');
    return v ? structuredClone(v) : null;
  }

  async revoke(id, ownerIdentityId) {
    const v = this.#resources.get(id);
    if (!v || v.ownerIdentityId !== ownerIdentityId) return false;
    v.status = 'revoked';
    v.updatedAt = new Date().toISOString();
    return true;
  }
}

/** RFC 8693-style product token exchange; resource grants are explicit and owner-bound. */
export class ProductFederationService {
  #revoked = new Map();

  constructor({ registry, applications, identities, oidcServer, signingKeys, issuer, revocationStore,
    now = () => Math.floor(Date.now() / 1000), ttlSeconds = 300 }) {
    if (!registry || !applications || !identities || !oidcServer || !signingKeys) {
      throw new TypeError('Federation dependencies are required.');
    }
    const url = new URL(issuer);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new TypeError('Federation issuer must use HTTPS.');
    if (!Number.isInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 900) throw new TypeError('Federated token lifetime must be 60 to 900 seconds.');
    this.registry = registry; this.apps = applications; this.identities = identities;
    this.oidc = oidcServer; this.keys = signingKeys; this.issuer = url.href.replace(/\/$/, '');
    this.now = now; this.ttl = ttlSeconds; this.revocationStore = revocationStore;
  }

  async createResource(input) {
    if (!validAudience(input?.audience)) throw fail('Resource audience must be a canonical HTTPS origin.', 'INVALID_RESOURCE_AUDIENCE');
    const owner = await this.identities.getById(input.ownerIdentityId);
    if (!owner || owner.status !== 'active') throw fail('An active owner identity is required.', 'INVALID_RESOURCE_OWNER');
    const ids = input.clientIds;
    for (const id of ids ?? []) {
      const app = await this.apps.find(id);
      if (!app || app.status !== 'active' || app.type !== 'confidential' || app.ownerIdentityId !== input.ownerIdentityId) {
        throw fail('Every allowed client must be an active application owned by this identity.', 'INVALID_RESOURCE_CLIENTS');
      }
    }
    return this.registry.create(input);
  }

  async exchange({ clientId, clientSecret, subjectToken, subjectTokenType = 'urn:ietf:params:oauth:token-type:access_token', requestedTokenType = 'urn:ietf:params:oauth:token-type:access_token', audience, scope = '' }) {
    if (subjectTokenType !== 'urn:ietf:params:oauth:token-type:access_token' || requestedTokenType !== 'urn:ietf:params:oauth:token-type:access_token') throw fail('Only access-token subject and requested token types are supported.', 'INVALID_TOKEN_TYPE');
    this.#prune();
    const client = await this.apps.authenticate(clientId, clientSecret);
    if (!client) throw fail('Confidential client authentication failed.', 'INVALID_CLIENT');
    const resource = await this.registry.findByAudience(audience);
    if (!resource || resource.status !== 'active') throw fail('The target resource server is not trusted.', 'INVALID_TARGET');
    if (!resource.clientIds.includes(clientId)) throw fail('The client is not trusted by the target resource server.', 'UNAUTHORIZED_CLIENT');
    const subject = await this.oidc.validateAccessToken(subjectToken);
    if (!subject || !subject.scope.split(' ').includes('openid')) throw fail('A valid, active OpenID subject token is required.', 'INVALID_SUBJECT_TOKEN');
    const identity = await this.identities.getById(subject.sub);
    if (!identity || identity.status !== 'active') throw fail('The subject identity is not active.', 'INVALID_SUBJECT_TOKEN');
    const requested = typeof scope === 'string' && scope.trim() ? scope.trim().split(/\s+/) : resource.scopes;
    if (!requested.length || new Set(requested).size !== requested.length ||
        requested.some(s => !scopePattern.test(s) || !resource.scopes.includes(s))) {
      throw fail('Requested scopes exceed the resource-server grant.', 'INVALID_SCOPE');
    }
    const iat = this.now(), exp = iat + this.ttl, jti = randomBytes(24).toString('base64url');
    const claims = { iss: this.issuer, sub: identity.id, aud: resource.audience, iat, exp, jti,
      client_id: clientId, resource_id: resource.id, scope: requested.join(' '), token_use: 'federated_access',
      act: { sub: clientId }, may_act: { sub: clientId } };
    return { access_token: await this.keys.signClaims(claims), issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      token_type: 'Bearer', expires_in: this.ttl, scope: claims.scope };
  }

  #verify(token, { audience, scope, requireAudience = true } = {}) {
    this.#prune();
    if (typeof token !== 'string' || token.length > 16384) return null;
    const claims = this.keys.verifyToken(token), now = this.now();
    if ((requireAudience && (typeof audience !== 'string' || !validAudience(audience))) ||
        !claims || !validAudience(claims.aud) || claims.iss !== this.issuer || claims.token_use !== 'federated_access' ||
        typeof claims.sub !== 'string' || typeof claims.client_id !== 'string' || typeof claims.resource_id !== 'string' ||
        typeof claims.jti !== 'string' || !Number.isInteger(claims.iat) ||
        !Number.isInteger(claims.exp) || claims.iat > now + 30 || claims.exp <= now ||
        claims.exp - claims.iat > this.ttl || (audience && claims.aud !== audience)) return null;
    const revokedUntil = this.#revoked.get(claims.jti);
    if (revokedUntil && revokedUntil > now) return null;
    const granted = typeof claims.scope === 'string' ? claims.scope.split(' ') : [];
    if (scope && !granted.includes(scope)) return null;
    return claims;
  }

  async validate(token, { audience, scope } = {}) {
    const claims = this.#verify(token, { audience, scope });
    if (!claims || (this.revocationStore && await this.revocationStore.isTokenRevoked(claims.jti))) return null;
    const [resource, identity, app] = await Promise.all([this.registry.findByAudience(claims.aud), this.identities.getById(claims.sub), this.apps.find(claims.client_id)]);
    if (!resource || resource.id !== claims.resource_id || resource.status !== 'active' || !resource.clientIds.includes(claims.client_id) || !identity || identity.status !== 'active' || !app || app.status !== 'active') return null;
    return claims;
  }

  revoke(token, clientId) {
    if (this.revocationStore) throw new Error('Use revokeAsync() when a durable revocation store is configured.');
    const claims = this.#verify(token, { requireAudience: false });
    if (!claims || claims.client_id !== clientId) return false;
    this.#revoked.set(claims.jti, claims.exp);
    return true;
  }

  async revokeAsync(token, clientId) {
    if (!this.revocationStore) return this.revoke(token, clientId);
    const claims = this.#verify(token, { requireAudience: false });
    if (!claims || claims.client_id !== clientId) return false;
    await this.revocationStore.revokeToken(claims.jti, clientId, 'federated_access', claims.exp);
    return true;
  }

  #prune() {
    const now = this.now();
    for (const [jti, expiry] of this.#revoked) if (expiry <= now) this.#revoked.delete(jti);
  }

  metadata() {
    return { issuer: this.issuer, token_endpoint: this.issuer + '/oauth2/token',
      jwks_uri: this.issuer + '/oauth2/jwks',
      grant_types_supported: ['urn:ietf:params:oauth:grant-type:token-exchange'],
      token_endpoint_auth_methods_supported: ['client_secret_basic'],
      subject_token_types_supported: ['urn:ietf:params:oauth:token-type:access_token'],
      requested_token_types_supported: ['urn:ietf:params:oauth:token-type:access_token'] };
  }
}
