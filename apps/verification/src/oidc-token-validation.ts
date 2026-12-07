import { createPublicKey, verify as verifySignature } from 'node:crypto';
import { isIP } from 'node:net';
import { clearSensitiveMemory } from './sensitive-memory.js';

export interface OidcIssuerConfiguration { issuer: string; audience: string; jwksUri: string }
export interface ValidatedOidcIdentity {
  issuer: string; subject: string; audience: string; issuedAt: number; expiresAt: number;
  tenantId?: string; productIds?: readonly string[]; scopes?: readonly string[];
}
interface JwtHeader { alg: string; kid: string; typ?: string; crit?: unknown; b64?: unknown }
interface JwtClaims { iss: string; sub: string; aud: string | string[]; exp: number; iat: number; nbf?: number; azp?: string; nonce?: string; auth_time?: number; tenant_id?: string; products?: string[]; scopes?: string[] }
interface RsaPublicJwk { kty: 'RSA'; kid?: string; use?: string; alg?: string; n?: string; e?: string }
interface Ed25519PublicJwk { kty: 'OKP'; crv?: string; kid?: string; use?: string; alg?: string; x?: string }
type PublicJwk = RsaPublicJwk | Ed25519PublicJwk;
interface JwkSet { keys: PublicJwk[] }
export interface OidcTokenValidationOptions { nonce?: string; maxAuthenticationAgeSeconds?: number }
export interface OidcTokenValidatorOptions {
  issuers: readonly OidcIssuerConfiguration[]; fetcher?: typeof fetch; now?: () => number;
  jwksCacheTtlMs?: number; clockSkewSeconds?: number; maxTokenLifetimeSeconds?: number;
}
export class OidcTokenValidationError extends Error {
  constructor() { super('The supplied identity token is invalid or not authorized.'); this.name = 'OidcTokenValidationError'; }
}

/** Identity-provider/JWKS availability failures are operational errors, not bad credentials. */
export class OidcTokenInfrastructureError extends Error {
  constructor() { super('The identity provider could not be reached or returned unavailable key data.'); this.name = 'OidcTokenInfrastructureError'; }
}
const TOKEN_MAX_LENGTH = 16_384;
const JWKS_MAX_BYTES = 256 * 1024;
const JWKS_MAX_KID_LENGTH = 128;
const JWKS_MAX_MODULUS_LENGTH = 2_048;
const JWKS_MAX_EXPONENT_LENGTH = 16;
const MIN_RSA_MODULUS_BITS = 2_048;
const MAX_CONFIGURED_ISSUERS = 64;
const MAX_JWKS_CACHE_TTL_MS = 3_600_000;
const UNKNOWN_KID_REFRESH_COOLDOWN_MS = 30_000;
function decode(segment: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(segment) || segment.length % 4 === 1) throw new OidcTokenValidationError();
  const decoded = Buffer.from(segment, 'base64url');
  if (decoded.toString('base64url') !== segment) throw new OidcTokenValidationError();
  return decoded;
}
function parse<T>(segment: string): T {
  let bytes: Buffer;
  try { bytes = decode(segment); }
  catch { throw new OidcTokenValidationError(); }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
  } catch {
    throw new OidcTokenValidationError();
  } finally {
    bytes.fill(0);
  }
}
function secureUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash && !url.search &&
      hostname.length > 0 && isIP(hostname) === 0 && hostname !== 'localhost' &&
      !hostname.endsWith('.localhost') && !hostname.endsWith('.local') && !hostname.endsWith('.internal');
  } catch { return false; }
}
function hasAudience(value: string | string[], expected: string): boolean {
  return typeof value === 'string' ? value === expected :
    Array.isArray(value) && value.length > 0 && value.length <= 16 &&
    value.every((entry) => typeof entry === 'string' && entry.length > 0 && entry.length <= 256) &&
    new Set(value).size === value.length && value.includes(expected);
}

/** Explicit OIDC issuer/audience/JWKS allowlist; no discovery or implicit trust. */
export class OidcTokenValidator {
  private readonly configurations = new Map<string, OidcIssuerConfiguration>();
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cacheTtlMs: number;
  private readonly skew: number;
  private readonly maxTokenLifetimeSeconds: number;
  private readonly jwksKeyMap = new Map<string, { expiresAt: number; keys: JwkSet['keys'] }>();
  private readonly refreshes = new Map<string, Promise<{ expiresAt: number; keys: JwkSet['keys'] }>>();
  private readonly lastKidMissRefreshAt = new Map<string, number>();
  private readonly issuerGenerations = new Map<string, number>();

  constructor(options: OidcTokenValidatorOptions) {
    if (!Array.isArray(options.issuers) || options.issuers.length === 0 || options.issuers.length > MAX_CONFIGURED_ISSUERS)
      throw new Error('At least one explicit OIDC issuer configuration is required.');
    for (const item of options.issuers) {
      if (typeof item.issuer !== 'string' || typeof item.audience !== 'string' || typeof item.jwksUri !== 'string' ||
          !item.issuer || !item.audience || item.issuer.length > 512 || item.audience.length > 256 || item.jwksUri.length > 2_048 ||
          item.issuer.trim() !== item.issuer || item.audience.trim() !== item.audience || item.jwksUri.trim() !== item.jwksUri ||
          /[\u0000-\u0020\u007f]/.test(item.audience) || !secureUrl(item.issuer) || !secureUrl(item.jwksUri) || this.configurations.has(item.issuer))
        throw new Error('OIDC issuer configuration is invalid.');
      this.configurations.set(item.issuer, { ...item });
    }
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? Date.now;
    this.jwksKeyMapTtlMs = options.jwksCacheTtlMs ?? 300_000;
    this.skew = options.clockSkewSeconds ?? 60;
    this.maxTokenLifetimeSeconds = options.maxTokenLifetimeSeconds ?? 3_600;
    if (!Number.isInteger(this.jwksKeyMapTtlMs) || this.jwksKeyMapTtlMs < 1_000 || this.jwksKeyMapTtlMs > MAX_JWKS_CACHE_TTL_MS ||
        !Number.isInteger(this.skew) || this.skew < 0 || this.skew > 300 ||
        !Number.isInteger(this.maxTokenLifetimeSeconds) || this.maxTokenLifetimeSeconds < 60 || this.maxTokenLifetimeSeconds > 86_400)
      throw new Error('OIDC validator cache, clock-skew or token-lifetime configuration is invalid.');
  }

  /**
   * Immediately invalidate this process's cached signing keys for an allowlisted
   * issuer. Fleet-wide emergency revocation still requires restarting every
   * verifier process because this service deliberately has no shared state.
   */
  invalidateIssuer(issuer: string): boolean {
    if (!this.configurations.has(issuer)) return false;
    this.issuerGenerations.set(issuer, (this.issuerGenerations.get(issuer) ?? 0) + 1);
    this.jwksKeyMap.delete(issuer);
    this.lastKidMissRefreshAt.delete(issuer);
    this.refreshes.delete(issuer);
    return true;
  }

  async validate(token: string, validationOptions: OidcTokenValidationOptions = {}): Promise<ValidatedOidcIdentity> {
    if (validationOptions.nonce !== undefined && (typeof validationOptions.nonce !== 'string' || validationOptions.nonce.length < 16 || validationOptions.nonce.length > 512 || /[\\u0000-\\u001f\\u007f]/.test(validationOptions.nonce))) throw new OidcTokenValidationError();
    if (validationOptions.maxAuthenticationAgeSeconds !== undefined && (!Number.isInteger(validationOptions.maxAuthenticationAgeSeconds) || validationOptions.maxAuthenticationAgeSeconds < 1 || validationOptions.maxAuthenticationAgeSeconds > 86_400)) throw new OidcTokenValidationError();
    try { return await this.validateToken(token, validationOptions); }
    catch (error) {
      if (error instanceof OidcTokenInfrastructureError) throw error;
      throw new OidcTokenValidationError();
    }
  }

  private async validateToken(token: string, validationOptions: OidcTokenValidationOptions): Promise<ValidatedOidcIdentity> {
    if (typeof token !== 'string' || token.length < 32 || token.length > TOKEN_MAX_LENGTH) throw new OidcTokenValidationError();
    const parts = token.split('.');
    if (parts.length !== 3) throw new OidcTokenValidationError();
    const header = parse<JwtHeader>(parts[0]!);
    let claims: JwtClaims;
    try { claims = parse<JwtClaims>(parts[1]!); }
    catch (error) { clearSensitiveMemory(header); throw error; }
    try {
    // Critical JOSE extensions and detached/unencoded payloads are unsupported;
    // rejecting them avoids accepting a token under semantics we do not implement.
    if (!['RS256', 'EdDSA'].includes(header.alg) || typeof header.kid !== 'string' || !header.kid || header.kid.length > JWKS_MAX_KID_LENGTH || /[\u0000-\u001f\u007f]/.test(header.kid) ||
        (header.typ !== undefined && header.typ !== 'JWT') ||
        Object.hasOwn(header, 'crit') || Object.hasOwn(header, 'b64') ||
        typeof claims.iss !== 'string') throw new OidcTokenValidationError();
    const config = this.configurations.get(claims.iss);
    if (!config || !hasAudience(claims.aud, config.audience) ||
        (claims.azp !== undefined && claims.azp !== config.audience) ||
        (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== config.audience) ||
        typeof claims.sub !== 'string' || claims.sub.length < 1 || claims.sub.length > 255 ||
        /[\u0000-\u001f\u007f]/.test(claims.sub) || !Number.isSafeInteger(claims.exp) ||
        !Number.isSafeInteger(claims.iat) || (claims.nbf !== undefined && !Number.isSafeInteger(claims.nbf))) throw new OidcTokenValidationError();
    const now = Math.floor(this.now() / 1000);
    if (claims.exp <= now - this.skew || claims.iat > now + this.skew ||
        (claims.nbf !== undefined && claims.nbf > now + this.skew) || claims.exp <= claims.iat || claims.exp - claims.iat > this.maxTokenLifetimeSeconds) throw new OidcTokenValidationError();
    if (validationOptions.nonce !== undefined && claims.nonce !== validationOptions.nonce) throw new OidcTokenValidationError();
    if (validationOptions.maxAuthenticationAgeSeconds !== undefined) {
      if (!Number.isSafeInteger(claims.auth_time) || claims.auth_time! > now + this.skew ||
          now - claims.auth_time! > validationOptions.maxAuthenticationAgeSeconds + this.skew) {
        throw new OidcTokenValidationError();
      }
    }
    const jwk = await this.signingKey(config, header.kid);
    if ((jwk.use !== undefined && jwk.use !== 'sig') ||
        (jwk.alg !== undefined && jwk.alg !== header.alg)) throw new OidcTokenValidationError();

    // DII currently publishes Ed25519/EdDSA keys. Keep RSA support for
    // existing customer issuers, but bind each JOSE algorithm to one exact
    // public-key type and never permit algorithm/key-type substitution.
    let key: ReturnType<typeof createPublicKey>;
    let signatureAlgorithm: string | null;
    if (header.alg === 'RS256' && jwk.kty === 'RSA') {
      if (typeof jwk.n !== 'string' || typeof jwk.e !== 'string')
        throw new OidcTokenValidationError();
      key = createPublicKey({ key: jwk as unknown as import('node:crypto').JsonWebKeyInput["key"], format: 'jwk' });
      if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < MIN_RSA_MODULUS_BITS)
        throw new OidcTokenValidationError();
      signatureAlgorithm = 'RSA-SHA256';
    } else if (header.alg === 'EdDSA' && jwk.kty === 'OKP' && jwk.crv === 'Ed25519' &&
        typeof jwk.x === 'string' && /^[A-Za-z0-9_-]{43}$/.test(jwk.x)) {
      key = createPublicKey({ key: jwk as unknown as import('node:crypto').JsonWebKeyInput["key"], format: 'jwk' });
      if (key.asymmetricKeyType !== 'ed25519') throw new OidcTokenValidationError();
      signatureAlgorithm = null;
    } else {
      throw new OidcTokenValidationError();
    }
    const signature = decode(parts[2]!);
    const signingInput = Buffer.from(parts.slice(0, 2).join('.'), 'ascii');
    let signatureValid = false;
    try {
      if (signatureAlgorithm === null) {
        signatureValid = signature.length === 64 && verifySignature(null, signingInput, key, signature);
      } else {
        signatureValid = verifySignature(signatureAlgorithm, signingInput, key, signature);
      }
    } finally { signingInput.fill(0); signature.fill(0); }
    if (!signatureValid) throw new OidcTokenValidationError();
    const tenantId = claims.tenant_id;
    const productIds = claims.products;
    const scopes = claims.scopes;
    if ((tenantId !== undefined && (typeof tenantId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(tenantId))) ||
        (productIds !== undefined && (!Array.isArray(productIds) || productIds.length > 64 ||
          !productIds.every((value) => typeof value === 'string' && /^[a-z][a-z0-9-]{1,63}$/.test(value)) ||
          new Set(productIds).size !== productIds.length)) ||
        (scopes !== undefined && (!Array.isArray(scopes) || scopes.length > 64 ||
          !scopes.every((value) => typeof value === 'string' && /^[a-z][a-z0-9:_-]{1,63}$/.test(value)) ||
          new Set(scopes).size !== scopes.length))) throw new OidcTokenValidationError();
    return {
      issuer: claims.iss, subject: claims.sub, audience: config.audience,
      issuedAt: claims.iat, expiresAt: claims.exp,
      ...(tenantId === undefined ? {} : { tenantId }),
      ...(productIds === undefined ? {} : { productIds: [...productIds] }),
      ...(scopes === undefined ? {} : { scopes: [...scopes] }),
    };
    } finally {
      clearSensitiveMemory(header);
      clearSensitiveMemory(claims);
    }
  }

  private async signingKey(config: OidcIssuerConfiguration, kid: string): Promise<JwkSet['keys'][number]> {
    let cached = this.jwksKeyMap.get(config.issuer);
    if (!cached || cached.expiresAt <= this.now()) cached = await this.refresh(config);
    let matches = cached.keys.filter((entry) => entry.kid === kid);
    if (matches.length === 0) {
      // Unknown kid values are attacker-controlled. Refresh at most once per
      // cooldown window so random kid floods cannot turn into outbound JWKS
      // request floods. A legitimate key rotation is picked up within 30s.
      const current = this.now();
      const lastRefresh = this.lastKidMissRefreshAt.get(config.issuer) ?? current;
      if (current - lastRefresh >= UNKNOWN_KID_REFRESH_COOLDOWN_MS) {
        this.lastKidMissRefreshAt.set(config.issuer, current);
        cached = await this.refresh(config);
        matches = cached.keys.filter((entry) => entry.kid === kid);
      }
    }
    // A duplicated kid makes key selection ambiguous and must fail closed.
    if (matches.length !== 1) throw new OidcTokenValidationError();
    return matches[0]!;
  }

  /** Coalesce concurrent JWKS refreshes per allowlisted issuer to prevent request bursts. */
  private async refresh(config: OidcIssuerConfiguration): Promise<{ expiresAt: number; keys: JwkSet['keys'] }> {
    const pending = this.refreshes.get(config.issuer);
    if (pending) return pending;
    const operation = this.fetchAndCache(config);
    this.refreshes.set(config.issuer, operation);
    try { return await operation; }
    finally { if (this.refreshes.get(config.issuer) === operation) this.refreshes.delete(config.issuer); }
  }

  private async fetchAndCache(config: OidcIssuerConfiguration): Promise<{ expiresAt: number; keys: JwkSet['keys'] }> {
    const generation = this.issuerGenerations.get(config.issuer) ?? 0;
    let response: Response;
    try {
      response = await this.fetcher(config.jwksUri, {
        method: 'GET', headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5_000),
      });
    } catch {
      throw new OidcTokenInfrastructureError();
    }
    if (!response.ok) {
      // Error bodies are never consumed; cancel them rather than leaving an
      // untrusted provider stream alive until the runtime eventually reaps it.
      await response.body?.cancel().catch(() => undefined);
      throw new OidcTokenInfrastructureError();
    }
    const declaredLength = response.headers.get('content-length');
    if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > JWKS_MAX_BYTES)) {
      await response.body?.cancel().catch(() => undefined);
      throw new OidcTokenInfrastructureError();
    }

    let document: JwkSet;
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    try {
      if (!response.body) throw new Error('JWKS response body is missing.');
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > JWKS_MAX_BYTES) {
          value.fill(0);
          await reader.cancel();
          throw new Error('JWKS response exceeds the permitted size.');
        }
        chunks.push(Buffer.from(value));
        value.fill(0);
      }
      const payload = Buffer.concat(chunks, totalBytes);
      try { document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)) as JwkSet; }
      finally { payload.fill(0); }
    } catch {
      throw new OidcTokenInfrastructureError();
    } finally {
      for (const chunk of chunks) chunk.fill(0);
    }

    try {
    if (!document || !Array.isArray(document.keys) || document.keys.length < 1 || document.keys.length > 100)
        throw new OidcTokenInfrastructureError();
      const privateParameters = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth'];
      if (document.keys.some((key) => key && privateParameters.some((name) => Object.hasOwn(key, name))))
        throw new OidcTokenInfrastructureError();
      // Copy only the public RSA and Ed25519 fields we consume. Never retain
      // arbitrary JWKS extensions, certificate chains or private parameters.
      const keys: JwkSet['keys'] = [];
      for (const key of document.keys) {
        if (!key || typeof key.kid !== 'string' || key.kid.length === 0 ||
            key.kid.length > JWKS_MAX_KID_LENGTH ||
            (key.use !== undefined && key.use !== 'sig')) continue;
        if (key.kty === 'RSA' && (key.alg === undefined || key.alg === 'RS256') &&
            typeof key.n === 'string' && key.n.length > 0 && key.n.length <= JWKS_MAX_MODULUS_LENGTH &&
            typeof key.e === 'string' && key.e.length > 0 && key.e.length <= JWKS_MAX_EXPONENT_LENGTH) {
          keys.push({
            kty: 'RSA', kid: key.kid, n: key.n, e: key.e,
            ...(key.use === undefined ? {} : { use: key.use }),
            ...(key.alg === undefined ? {} : { alg: key.alg }),
          });
          continue;
        }
        if (key.kty === 'OKP' && key.crv === 'Ed25519' &&
            (key.alg === undefined || key.alg === 'EdDSA') &&
            typeof key.x === 'string' && /^[A-Za-z0-9_-]{43}$/.test(key.x)) {
          keys.push({
            kty: 'OKP', crv: 'Ed25519', kid: key.kid, x: key.x,
            ...(key.use === undefined ? {} : { use: key.use }),
            ...(key.alg === undefined ? {} : { alg: key.alg }),
          });
        }
      }
      if (keys.length === 0) throw new OidcTokenInfrastructureError();
      const refreshedAt = this.now();
      const result = { expiresAt: refreshedAt + this.jwksKeyMapTtlMs, keys };
      // A response that began before an emergency invalidation must never restore
      // a compromised/stale key set after the invalidation has completed.
      if ((this.issuerGenerations.get(config.issuer) ?? 0) !== generation)
        throw new OidcTokenInfrastructureError();
      this.lastKidMissRefreshAt.set(config.issuer, refreshedAt);
      this.jwksKeyMap.set(config.issuer, result);
      return result;
    } finally {
      clearSensitiveMemory(document);
    }
  }
}
