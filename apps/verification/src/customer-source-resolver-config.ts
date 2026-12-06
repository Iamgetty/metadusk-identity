import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { constants as fsConstants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { CustomerSourceResolverTenant, CustomerSourceResolverSigning } from './customer-source-resolver.js';

const MAX_KEY_FILE_BYTES = 16 * 1024;
const MAX_RESOLVER_CONFIG_BYTES = 64 * 1024;

function readProtectedKeyFile(path: string): Buffer {
  if (!isAbsolute(path) || path.length > 4096 || path.includes(String.fromCharCode(0))) {
    throw new Error('Customer source resolver key file path is invalid.');
  }
  let fd: number | undefined;
  try {
    fd = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const metadata = fstatSync(fd);
    const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
    if (!metadata.isFile() || metadata.size < 64 || metadata.size > MAX_KEY_FILE_BYTES ||
        (metadata.mode & 0o077) !== 0 || (uid !== undefined && metadata.uid !== uid)) {
      throw new Error('Customer source resolver key file permissions or metadata are invalid.');
    }
    const bytes = readFileSync(fd);
    if (bytes.length < 64 || bytes.length > MAX_KEY_FILE_BYTES) {
      bytes.fill(0);
      throw new Error('Customer source resolver key file size is invalid.');
    }
    return bytes;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function parseKey(path: string, kind: 'private' | 'public'): KeyObject {
  const bytes = readProtectedKeyFile(path);
  try {
    const key = kind === 'private'
      ? createPrivateKey(bytes)
      : createPublicKey(bytes);
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('Customer source resolver keys must use Ed25519.');
    return key;
  } finally {
    bytes.fill(0);
  }
}

export interface CustomerSourceResolverRuntime {
  signing: CustomerSourceResolverSigning;
  tenants: ReadonlyMap<string, CustomerSourceResolverTenant>;
  allowedEndpoints: readonly string[];
}

/**
 * Loads only out-of-band tenant resolver registrations. No endpoint, key path,
 * or resolver identity is accepted from a customer verification request.
 */
export function loadCustomerSourceResolverRuntimeFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): CustomerSourceResolverRuntime | undefined {
  const raw = env.METADUSK_SOURCE_RESOLVERS_JSON;
  const signingPath = env.METADUSK_SOURCE_RESOLVER_SIGNING_KEY_FILE;
  if (raw === undefined && signingPath === undefined) return undefined;
  if (raw === undefined || signingPath === undefined || raw.length > MAX_RESOLVER_CONFIG_BYTES) {
    throw new Error('Customer source resolver configuration is incomplete or oversized.');
  }
  let parsed: unknown;
  try { parsed = JSON.parse(raw) as unknown; }
  catch { throw new Error('METADUSK_SOURCE_RESOLVERS_JSON must contain valid JSON.'); }
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 256) {
    throw new Error('METADUSK_SOURCE_RESOLVERS_JSON must contain 1 to 256 tenant resolver registrations.');
  }
  const signing = { requestSigningKey: parseKey(signingPath, 'private') };
  const tenants = new Map<string, CustomerSourceResolverTenant>();
  const endpoints: string[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('A customer source resolver registration is invalid.');
    }
    const value = item as Record<string, unknown>;
    if (Object.keys(value).length !== 3 ||
        Object.keys(value).some(key => !['tenantId', 'endpoint', 'responseVerificationKeyFile'].includes(key)) ||
        typeof value.tenantId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value.tenantId) ||
        typeof value.endpoint !== 'string' || value.endpoint.length > 2048 ||
        typeof value.responseVerificationKeyFile !== 'string' || tenants.has(value.tenantId)) {
      throw new Error('A customer source resolver registration is invalid.');
    }
    const endpoint = new URL(value.endpoint);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
        endpoint.search || endpoint.hash || !endpoint.hostname || endpoint.port && endpoint.port !== '443' ||
        endpoint.hostname.endsWith('.') || endpoint.hostname === 'localhost' ||
        /^\d+(?:\.\d+){3}$/.test(endpoint.hostname) || endpoint.hostname.startsWith('[')) {
      throw new Error('A customer source resolver endpoint is invalid.');
    }
    const responseVerificationKey = parseKey(value.responseVerificationKeyFile, 'public');
    tenants.set(value.tenantId, {
      tenantId: value.tenantId,
      endpoint: endpoint.toString(),
      responseVerificationKey,
    });
    endpoints.push(endpoint.toString());
  }
  return Object.freeze({
    signing,
    tenants,
    allowedEndpoints: Object.freeze(endpoints),
  });
}
