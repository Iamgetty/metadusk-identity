/**
 * Trusted, process-injected callback registrations. This module deliberately
 * has no HTTP/request parsing and never accepts callback destinations from a
 * verification request body.
 */
const TRUSTED_TARGET = Symbol('mts-trusted-callback-target');
const TENANT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$/;

export interface TenantCallbackRegistration {
  /** Fixed destination configured by the MTS operator for this tenant. */
  callbackUrl: string;
  /** Per-tenant HMAC secret provisioned through a protected configuration source. */
  callbackSecret: string;
  /** Exact DNS hostnames approved for this tenant's callback destination. */
  allowedHosts: readonly string[];
}

export type TenantCallbackRegistry = Readonly<Record<string, TenantCallbackRegistration>>;

export interface ResolvedTenantCallbackTarget {
  readonly tenantId: string;
  readonly callbackUrl: string;
  readonly callbackSecret: string;
  readonly allowedHosts: readonly string[];
  readonly [TRUSTED_TARGET]: true;
}

function validSecret(value: unknown): value is string {
  return typeof value === 'string' && Buffer.byteLength(value, 'utf8') >= 32 &&
    Buffer.byteLength(value, 'utf8') <= 256 && !/[\\u0000-\\u001f\\u007f]/.test(value);
}

function normalizeRegistration(value: unknown): TenantCallbackRegistration {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Tenant callback registration is invalid.');
  }
  const candidate = value as Record<string, unknown>;
  if (Object.keys(candidate).some(key => !['callbackUrl', 'callbackSecret', 'allowedHosts'].includes(key)) ||
      typeof candidate.callbackUrl !== 'string' || candidate.callbackUrl.length > 2048 ||
      !validSecret(candidate.callbackSecret) || !Array.isArray(candidate.allowedHosts) ||
      candidate.allowedHosts.length < 1 || candidate.allowedHosts.length > 20 ||
      candidate.allowedHosts.some(host => typeof host !== 'string' || host !== host.toLowerCase() || !HOSTNAME.test(host)) ||
      new Set(candidate.allowedHosts).size !== candidate.allowedHosts.length) {
    throw new TypeError('Tenant callback registration is invalid.');
  }

  let url: URL;
  try { url = new URL(candidate.callbackUrl); } catch { throw new TypeError('Tenant callback registration is invalid.'); }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password ||
      url.search || url.hash || !candidate.allowedHosts.includes(url.hostname.toLowerCase())) {
    throw new TypeError('Tenant callback registration is invalid.');
  }
  return Object.freeze({
    callbackUrl: url.toString(),
    callbackSecret: candidate.callbackSecret,
    allowedHosts: Object.freeze([...candidate.allowedHosts] as string[]),
  });
}

/**
 * Resolves a callback only from operator-controlled tenant configuration.
 * The customer request contributes no URL, secret or allowlist values.
 */
export function resolveTenantCallbackTarget(
  registry: TenantCallbackRegistry,
  tenantId: string,
): ResolvedTenantCallbackTarget {
  if (!registry || typeof registry !== 'object' || Array.isArray(registry) ||
      !TENANT_ID.test(tenantId) || !Object.hasOwn(registry, tenantId)) {
    throw new TypeError('Tenant callback destination is not configured.');
  }
  const registration = normalizeRegistration(registry[tenantId]);
  return Object.freeze({
    tenantId,
    callbackUrl: registration.callbackUrl,
    callbackSecret: registration.callbackSecret,
    allowedHosts: registration.allowedHosts,
    [TRUSTED_TARGET]: true as const,
  });
}

/** Runtime guard for the internal async-job boundary. */
export function assertResolvedTenantCallbackTarget(
  value: unknown,
): asserts value is ResolvedTenantCallbackTarget {
  if (!value || typeof value !== 'object' ||
      (value as ResolvedTenantCallbackTarget)[TRUSTED_TARGET] !== true) {
    throw new TypeError('A trusted tenant callback target is required.');
  }
}
