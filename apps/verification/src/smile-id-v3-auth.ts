import { smileIdApiOrigin, verifySmileIdSignature, type SmileIdConfiguration } from './smile-id-auth.js';

const MAX_RESPONSE_BYTES = 16 * 1024;
const MAX_TOKEN_LENGTH = 12 * 1024;
const ALLOWED_V3_PRODUCTS = new Set([
  'aml',
  'basic_kyc',
  'one_time_aml',
  'biometric_kyc',
  'address_verification',
  'document_verification',
  'enhanced_document_verification',
  'residency_document_verification',
  'enhanced_kyc',
  'phone_number_verification',
  'smart_selfie_authentication',
  'smart_selfie_registration',
  'smart_selfie_compare',
] as const);

export type SmileIdV3Product =
  | 'aml'
  | 'basic_kyc'
  | 'one_time_aml'
  | 'biometric_kyc'
  | 'address_verification'
  | 'document_verification'
  | 'enhanced_document_verification'
  | 'residency_document_verification'
  | 'enhanced_kyc'
  | 'phone_number_verification'
  | 'smart_selfie_authentication'
  | 'smart_selfie_registration'
  | 'smart_selfie_compare';

export interface SmileIdV3TokenClaims {
  /** Product scope for one subsequent verification request. */
  product?: SmileIdV3Product;
  /** Opaque customer-generated user reference; never a national identifier. */
  userId?: string;
}

export class SmileIdV3AuthenticationError extends Error {
  constructor() {
    super('Smile ID V3 authentication could not be completed.');
    this.name = 'SmileIdV3AuthenticationError';
  }
}

function validPartnerId(value: string): boolean {
  return /^[1-9][0-9]{0,17}$/.test(value);
}

/**
 * Mints a short-lived Smile ID V3 token using the documented V3 token
 * endpoint. The token is returned to the caller and is never cached,
 * persisted, logged, or shared with another verification request.
 *
 * This helper supports the explicitly selected sandbox or production environment.
 * It only mints authentication tokens and does not submit a verification job.
 */
export async function mintSmileIdV3Token(
  configuration: SmileIdConfiguration,
  options: { fetcher?: typeof fetch; signal?: AbortSignal; claims?: SmileIdV3TokenClaims } = {},
): Promise<string> {
  if ((configuration.environment !== 'sandbox' && configuration.environment !== 'production') ||
      !validPartnerId(configuration.partnerId) ||
      typeof configuration.apiKey !== 'string' ||
      configuration.apiKey.length < 1 ||
      configuration.apiKey.length > 512 ||
      configuration.apiKey.trim() !== configuration.apiKey ||
      /[\u0000-\u001f\u007f]/.test(configuration.apiKey)) {
    throw new SmileIdV3AuthenticationError();
  }

  const claims = options.claims;
  if (claims !== undefined) {
    if (!claims || typeof claims !== 'object' || Array.isArray(claims) ||
        Object.keys(claims).some(key => key !== 'product' && key !== 'userId') ||
        (claims.product !== undefined && !ALLOWED_V3_PRODUCTS.has(claims.product)) ||
        (claims.userId !== undefined &&
          (claims.product === undefined || typeof claims.userId !== 'string' ||
            claims.userId.length < 1 || claims.userId.length > 128 ||
            claims.userId.trim() !== claims.userId ||
            /[\u0000-\u001f\u007f]/.test(claims.userId)))) {
      throw new SmileIdV3AuthenticationError();
    }
  }

  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(10_000)])
    : AbortSignal.timeout(10_000);
  let body: FormData | undefined;

  try {
    if (claims?.product !== undefined) {
      body = new FormData();
      if (claims.userId !== undefined) body.append('user_id', claims.userId);
      body.append('product', claims.product);
    }
    const response = await (options.fetcher ?? fetch)(`${smileIdApiOrigin(configuration.environment)}/v3/token`, {
      method: 'POST',
      headers: {
        'smileid-partner-id': configuration.partnerId,
        'smileid-api-key': configuration.apiKey,
        accept: 'application/json',
      },
      signal,
      redirect: 'error',
      cache: 'no-store',
      ...(body === undefined ? {} : { body }),
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new SmileIdV3AuthenticationError();
    }

    const contentType = response.headers.get('content-type') ?? '';
    const contentLength = response.headers.get('content-length');
    if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType) ||
        (contentLength !== null &&
          (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_RESPONSE_BYTES)) ||
        !response.body) {
      await response.body?.cancel().catch(() => undefined);
      throw new SmileIdV3AuthenticationError();
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          value.fill(0);
          await reader.cancel().catch(() => undefined);
          throw new SmileIdV3AuthenticationError();
        }
        chunks.push(value);
      }
      if (total === 0) throw new SmileIdV3AuthenticationError();
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      try {
        const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new SmileIdV3AuthenticationError();
        }
        const token = (parsed as Record<string, unknown>).token;
        if (typeof token !== 'string' || token.length < 20 || token.length > MAX_TOKEN_LENGTH ||
            !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
          throw new SmileIdV3AuthenticationError();
        }
        return token;
      } finally {
        bytes.fill(0);
      }
    } finally {
      for (const chunk of chunks) chunk.fill(0);
      reader.releaseLock();
    }
  } catch {
    throw new SmileIdV3AuthenticationError();
  } finally {
    body?.delete('user_id');
    body?.delete('product');
  }
}

/**
 * Backwards-compatible sandbox-only entry point. Production callers must use
 * mintSmileIdV3Token so the environment choice is explicit at the call site.
 */
export async function mintSmileIdV3SandboxToken(
  configuration: SmileIdConfiguration,
  options: { fetcher?: typeof fetch; signal?: AbortSignal; claims?: SmileIdV3TokenClaims } = {},
): Promise<string> {
  if (configuration.environment !== 'sandbox') throw new SmileIdV3AuthenticationError();
  return mintSmileIdV3Token(configuration, options);
}

/**
 * Build headers for a documented Smile ID V3 resource request. This helper
 * does not make a request or retain the short-lived token.
 */
export function buildSmileIdV3RequestHeaders(
  configuration: SmileIdConfiguration,
  token: string,
  options: { includePartnerIdHeader: boolean },
): Readonly<Record<string, string>> {
  if ((configuration.environment !== 'sandbox' && configuration.environment !== 'production') ||
      !validPartnerId(configuration.partnerId) ||
      typeof token !== 'string' || token.length < 20 || token.length > MAX_TOKEN_LENGTH ||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) ||
      !options || typeof options.includePartnerIdHeader !== 'boolean') {
    throw new SmileIdV3AuthenticationError();
  }
  return Object.freeze({
    ...(options.includePartnerIdHeader ? { 'SmileID-Partner-ID': configuration.partnerId } : {}),
    'SmileID-Token': token,
    accept: 'application/json',
  });
}


/**
 * Verify the Smile ID V3 Response-Signature header on a synchronous response
 * or provider callback. The timestamp is signed exactly as received; never
 * parse and re-serialize it before verification.
 */
export function verifySmileIdV3ResponseSignature(
  configuration: SmileIdConfiguration,
  responseTimestamp: string,
  responseSignature: string,
): boolean {
  if ((configuration.environment !== 'sandbox' && configuration.environment !== 'production') ||
      !validPartnerId(configuration.partnerId) ||
      typeof configuration.apiKey !== 'string' ||
      configuration.apiKey.length < 1 || configuration.apiKey.length > 512 ||
      configuration.apiKey.trim() !== configuration.apiKey ||
      /[\u0000-\u001f\u007f]/.test(configuration.apiKey) ||
      typeof responseTimestamp !== 'string' ||
      responseTimestamp.length < 1 || responseTimestamp.length > 64 ||
      responseTimestamp.trim() !== responseTimestamp ||
      /[\u0000-\u001f\u007f]/.test(responseTimestamp) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(responseTimestamp) ||
      typeof responseSignature !== 'string' ||
      !/^[A-Za-z0-9+/]{43}=$/.test(responseSignature)) {
    return false;
  }
  return verifySmileIdSignature(configuration, responseTimestamp, responseSignature);
}
