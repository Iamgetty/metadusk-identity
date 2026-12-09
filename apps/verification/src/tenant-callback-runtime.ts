import { constants as fsConstants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import {
  resolveTenantCallbackTarget,
  type TenantCallbackRegistry,
  type TenantCallbackRegistration,
} from './tenant-callback-configuration.js';

const MAX_CONFIG_BYTES = 64 * 1024;

function readProtectedJsonFile(path: string, label: string): unknown {
  if (!isAbsolute(path) || path.length > 4096 || path.includes(String.fromCharCode(0))) {
    throw new Error(label + ' must be an absolute path.');
  }
  let descriptor: number | undefined;
  let bytes: Buffer | undefined;
  try {
    descriptor = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const metadata = fstatSync(descriptor);
    const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
    if (!metadata.isFile() || metadata.size < 2 || metadata.size > MAX_CONFIG_BYTES ||
        ![0o400, 0o600].includes(metadata.mode & 0o777) ||
        (uid !== undefined && metadata.uid !== uid)) {
      throw new Error(label + ' file permissions or metadata are invalid.');
    }
    bytes = readFileSync(descriptor);
    if (bytes.length < 2 || bytes.length > MAX_CONFIG_BYTES) throw new Error(label + ' file size is invalid.');
    try { return JSON.parse(bytes.toString('utf8')) as unknown; }
    catch { throw new Error(label + ' file must contain valid JSON.'); }
  } finally {
    bytes?.fill(0);
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function readTenantRegistry(value: unknown): TenantCallbackRegistry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Tenant callback registry is invalid.');
  }
  const registry = value as Record<string, unknown>;
  const ids = Object.keys(registry);
  if (ids.length < 1 || ids.length > 256) {
    throw new Error('Tenant callback registry must contain 1 to 256 tenants.');
  }
  const normalized: Record<string, TenantCallbackRegistration> = Object.create(null) as Record<string, TenantCallbackRegistration>;
  for (const tenantId of ids) {
    const target = resolveTenantCallbackTarget(registry as TenantCallbackRegistry, tenantId);
    normalized[tenantId] = Object.freeze({
      callbackUrl: target.callbackUrl,
      callbackSecret: target.callbackSecret,
      allowedHosts: target.allowedHosts,
    });
  }
  return Object.freeze(normalized);
}

function readCallbackOrigin(value: string | undefined): { baseUrl: string; allowedHosts: readonly string[] } {
  if (!value || value.length > 2048 || value.trim() !== value) {
    throw new Error('METADUSK_CALLBACK_BASE_URL is required.');
  }
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('METADUSK_CALLBACK_BASE_URL is invalid.'); }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('METADUSK_CALLBACK_BASE_URL must be an HTTPS origin without a path, query or fragment.');
  }
  return { baseUrl: url.origin, allowedHosts: Object.freeze([url.hostname.toLowerCase()]) };
}

export interface TenantCallbackRuntime {
  readonly tenantCallbackRegistry: TenantCallbackRegistry;
  readonly mtsCallbackBaseUrl: string;
  readonly allowedMtsCallbackHosts: readonly string[];
}

/**
 * Provider-neutral, operator-controlled callback configuration shared by
 * asynchronous verification providers. It has no dependency on provider
 * credentials and performs no network access or persistent writes.
 */
export function loadTenantCallbackRuntimeFromEnv(
  env: NodeJS.ProcessEnv,
): TenantCallbackRuntime | undefined {
  const tenantPath = env.METADUSK_TENANT_CALLBACKS_FILE;
  const callbackOrigin = env.METADUSK_CALLBACK_BASE_URL;
  if (tenantPath === undefined && callbackOrigin === undefined) return undefined;
  if (tenantPath === undefined || callbackOrigin === undefined) {
    throw new Error('Tenant callback runtime requires tenant registrations and MTS callback origin together.');
  }
  const tenantCallbackRegistry = readTenantRegistry(readProtectedJsonFile(tenantPath, 'Tenant callback registry'));
  const callback = readCallbackOrigin(callbackOrigin);
  return Object.freeze({
    tenantCallbackRegistry,
    mtsCallbackBaseUrl: callback.baseUrl,
    allowedMtsCallbackHosts: callback.allowedHosts,
  });
}
