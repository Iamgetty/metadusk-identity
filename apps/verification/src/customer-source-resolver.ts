import { randomUUID, sign, verify, type KeyObject } from 'node:crypto';
import type { CreateVerificationRequest } from './contracts.js';
import { clearSensitiveMemory } from './sensitive-memory.js';

const RESOLVER_TIMEOUT_MS = 5_000;
const MAX_RESOLVER_RESPONSE_BYTES = 16 * 1024;
const CHALLENGE_TTL_MS = 30_000;
const ID_TYPE = /^[A-Z][A-Z0-9_-]{0,63}$/;
const COUNTRY = /^[A-Z]{2}$/;
const OPAQUE_REF = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/;

export interface BasicKycSourceAttributes {
  countryCode: string;
  idType: string;
  idNumber: string;
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  gender?: string;
}

export interface CustomerSourceResolverTenant {
  tenantId: string;
  /** Provisioned out-of-band. Never accept this URL from a verification request. */
  endpoint: string;
  /** Ed25519 public key registered for this tenant and rotated out-of-band. */
  responseVerificationKey: KeyObject;
}

export interface CustomerSourceResolverTransport {
  /**
   * MUST enforce HTTPS, exact tenant-bound host/port/path allowlisting, DNS
   * resolution at connection time, rejection of every non-public resolved IP,
   * address pinning for the connection, TLS hostname verification, no redirects,
   * and no proxy/environment routing. There is intentionally no fetch default.
   */
  post(url: URL, body: Uint8Array, signal: AbortSignal): Promise<Response>;
}

export interface CustomerSourceResolverSigning {
  /** Ed25519 private key loaded from a protected runtime secret/file. */
  requestSigningKey: KeyObject;
}

interface ChallengePayload {
  version: 1;
  challengeId: string;
  tenantId: string;
  audience: string;
  subjectReference: string;
  productId: 'kyc';
  countryCode: string;
  requestedAttributes: readonly string[];
  consentCapturedAt: string;
  consentNoticeVersion: string;
  expiresAt: string;
}

interface ResolverResponsePayload {
  version: 1;
  challengeId: string;
  tenantId: string;
  subjectReference: string;
  productId: 'kyc';
  countryCode: string;
  consentNoticeVersion: string;
  expiresAt: string;
  attributes: BasicKycSourceAttributes;
}

export class CustomerSourceResolutionError extends Error {
  constructor() {
    super('Customer source data is unavailable or could not be validated.');
    this.name = 'CustomerSourceResolutionError';
  }
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validEndpoint(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new CustomerSourceResolutionError(); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search ||
      !url.hostname || url.hostname.endsWith('.') || url.port && url.port !== '443' ||
      /^\d+(?:\.\d+){3}$/.test(url.hostname) || url.hostname.startsWith('[') ||
      url.hostname === 'localhost' || !url.pathname.startsWith('/')) {
    throw new CustomerSourceResolutionError();
  }
  return url;
}

function canonicalJson(value: unknown): Buffer {
  return Buffer.from(JSON.stringify(value), 'utf8');
}

function validText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}

function readAttributes(value: unknown, countryCode: string): BasicKycSourceAttributes {
  if (!isRecord(value)) throw new CustomerSourceResolutionError();
  const allowed = ['countryCode', 'idType', 'idNumber', 'firstName', 'lastName', 'dateOfBirth', 'gender'];
  if (Object.keys(value).some(key => !allowed.includes(key)) ||
      value.countryCode !== countryCode ||
      !validText(value.idType, 64) || !ID_TYPE.test(value.idType) ||
      !validText(value.idNumber, 128) ||
      (value.firstName !== undefined && !validText(value.firstName, 128)) ||
      (value.lastName !== undefined && !validText(value.lastName, 128)) ||
      (value.dateOfBirth !== undefined && (!validText(value.dateOfBirth, 10) || !/^\d{4}-\d{2}-\d{2}$/.test(value.dateOfBirth))) ||
      (value.gender !== undefined && !['M', 'F', 'O'].includes(String(value.gender)))) {
    throw new CustomerSourceResolutionError();
  }
  return {
    countryCode,
    idType: value.idType,
    idNumber: value.idNumber,
    ...(value.firstName === undefined ? {} : { firstName: value.firstName as string }),
    ...(value.lastName === undefined ? {} : { lastName: value.lastName as string }),
    ...(value.dateOfBirth === undefined ? {} : { dateOfBirth: value.dateOfBirth as string }),
    ...(value.gender === undefined ? {} : { gender: value.gender as string }),
  };
}

function assertNoDuplicateJsonKeys(source: string): void {
  let index = 0;
  const whitespace = () => { while (/[\\s]/.test(source[index] ?? '')) index += 1; };
  const stringToken = (): string => {
    const start = index;
    if (source[index] !== '"') throw new Error('Invalid JSON string.');
    index += 1;
    while (index < source.length) {
      const char = source[index++]!;
      if (char === '"') return JSON.parse(source.slice(start, index)) as string;
      if (char === '\\\\') index += 1;
    }
    throw new Error('Unterminated JSON string.');
  };
  const value = (): void => {
    whitespace();
    if (source[index] === '{') {
      index += 1;
      whitespace();
      const keys = new Set<string>();
      if (source[index] === '}') { index += 1; return; }
      while (index < source.length) {
        whitespace();
        const key = stringToken();
        if (keys.has(key)) throw new Error('Duplicate JSON object key.');
        keys.add(key);
        whitespace();
        if (source[index++] !== ':') throw new Error('Invalid JSON object.');
        value();
        whitespace();
        const separator = source[index++];
        if (separator === '}') return;
        if (separator !== ',') throw new Error('Invalid JSON object.');
      }
      throw new Error('Unterminated JSON object.');
    }
    if (source[index] === '[') {
      index += 1;
      whitespace();
      if (source[index] === ']') { index += 1; return; }
      while (index < source.length) {
        value();
        whitespace();
        const separator = source[index++];
        if (separator === ']') return;
        if (separator !== ',') throw new Error('Invalid JSON array.');
      }
      throw new Error('Unterminated JSON array.');
    }
    if (source[index] === '"') { stringToken(); return; }
    const start = index;
    while (index < source.length && !/[\\s,\\]}]/.test(source[index]!)) index += 1;
    if (start === index) throw new Error('Invalid JSON value.');
  };
  value();
  whitespace();
  if (index !== source.length) throw new Error('Trailing JSON data.');
}

async function readBoundedJson(response: Response): Promise<unknown> {
  const type = response.headers.get('content-type') ?? '';
  const length = response.headers.get('content-length');
  if (!/^application\/json(?:\s*;|$)/i.test(type) ||
      (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_RESOLVER_RESPONSE_BYTES)) ||
      !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new CustomerSourceResolutionError();
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESOLVER_RESPONSE_BYTES) {
        value.fill(0);
        await reader.cancel().catch(() => undefined);
        throw new CustomerSourceResolutionError();
      }
      chunks.push(value);
    }
    if (!total) throw new CustomerSourceResolutionError();
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);\n      const parsed = JSON.parse(text) as unknown;\n      assertNoDuplicateJsonKeys(text);\n      return parsed;
    } catch { throw new CustomerSourceResolutionError(); }
    finally { bytes.fill(0); }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    reader.releaseLock();
  }
}

/**
 * Resolves only the attributes required by Smile ID Basic KYC. The customer
 * resolver is the authority for tenant ownership, live consent and atomic
 * challenge consumption. MTS remains stateless and keeps no replay ledger.
 *
 * The transport is mandatory: a plain fetch implementation is not SSRF-safe
 * because it cannot guarantee DNS pinning and address validation.
 */
export async function resolveCustomerBasicKycSource(
  request: CreateVerificationRequest,
  tenant: CustomerSourceResolverTenant,
  signing: CustomerSourceResolverSigning,
  transport: CustomerSourceResolverTransport,
  options: { audience: string; now?: () => Date; signal?: AbortSignal },
): Promise<BasicKycSourceAttributes> {
  const now = options.now ?? (() => new Date());
  const createdAt = now();
  if (request.kind !== 'government_id' || request.subject.type !== 'individual' ||
      !OPAQUE_REF.test(request.subject.reference) || !COUNTRY.test(request.countryCode) ||
      !request.consent.captured || !validText(request.consent.noticeVersion, 128) ||
      !Number.isFinite(Date.parse(request.consent.capturedAt)) ||
      Date.parse(request.consent.capturedAt) > createdAt.getTime() ||
      !validText(tenant.tenantId, 128) || !validText(options.audience, 256) ||
      !tenant.responseVerificationKey || !signing.requestSigningKey ||
      typeof transport?.post !== 'function') {
    throw new CustomerSourceResolutionError();
  }

  const endpoint = validEndpoint(tenant.endpoint);
  const expiresAt = new Date(createdAt.getTime() + CHALLENGE_TTL_MS).toISOString();
  const payload: ChallengePayload = {
    version: 1,
    challengeId: randomUUID(),
    tenantId: tenant.tenantId,
    audience: options.audience,
    subjectReference: request.subject.reference,
    productId: 'kyc',
    countryCode: request.countryCode,
    requestedAttributes: ['countryCode', 'idType', 'idNumber'],
    consentCapturedAt: request.consent.capturedAt,
    consentNoticeVersion: request.consent.noticeVersion,
    expiresAt,
  };
  const envelope = {
    payload,
    signature: sign(null, canonicalJson(payload), signing.requestSigningKey).toString('base64url'),
  };
  const body = canonicalJson(envelope);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RESOLVER_TIMEOUT_MS);
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  let responsePayload: ResolverResponsePayload | undefined;
  let attributes: BasicKycSourceAttributes | undefined;
  try {
    if (options.signal?.aborted) throw new CustomerSourceResolutionError();
    const response = await transport.post(endpoint, body, controller.signal);
    if (!response.ok || response.status !== 200 || response.redirected || response.url && response.url !== endpoint.toString()) {
      await response.body?.cancel().catch(() => undefined);
      throw new CustomerSourceResolutionError();
    }
    const parsed = await readBoundedJson(response);
    if (!isRecord(parsed) || !exactKeys(parsed, ['payload', 'signature']) ||
        !isRecord(parsed.payload) || typeof parsed.signature !== 'string' ||
        !/^[A-Za-z0-9_-]{80,128}$/.test(parsed.signature)) {
      throw new CustomerSourceResolutionError();
    }
    const p = parsed.payload;
    if (!exactKeys(p, ['version', 'challengeId', 'tenantId', 'subjectReference', 'productId', 'countryCode', 'consentNoticeVersion', 'expiresAt', 'attributes']) ||
        p.version !== 1 || p.challengeId !== payload.challengeId ||
        p.tenantId !== tenant.tenantId || p.subjectReference !== request.subject.reference ||
        p.productId !== 'kyc' || p.countryCode !== request.countryCode ||
        p.consentNoticeVersion !== request.consent.noticeVersion || p.expiresAt !== expiresAt ||
        Date.parse(String(p.expiresAt)) <= now().getTime()) {
      throw new CustomerSourceResolutionError();
    }
    responsePayload = p as unknown as ResolverResponsePayload;
    const signature = Buffer.from(parsed.signature, 'base64url');
    if (signature.toString('base64url') !== parsed.signature ||
        !verify(null, canonicalJson(responsePayload), tenant.responseVerificationKey, signature)) {
      signature.fill(0);
      throw new CustomerSourceResolutionError();
    }
    signature.fill(0);
    attributes = readAttributes(responsePayload.attributes, request.countryCode);
    return attributes;
  } catch {
    throw new CustomerSourceResolutionError();
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
    body.fill(0);
    clearSensitiveMemory(responsePayload);
    // The caller owns the returned attributes until the provider call completes.
    // It must clear the object in its own finally block.
  }
}
