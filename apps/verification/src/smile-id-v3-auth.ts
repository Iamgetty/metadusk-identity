import type { SmileIdConfiguration } from './smile-id-auth.js';

const SANDBOX_ORIGIN = 'https://testapi.smileidentity.com';
const MAX_RESPONSE_BYTES = 16 * 1024;
const MAX_TOKEN_LENGTH = 12 * 1024;

export class SmileIdV3AuthenticationError extends Error {
  constructor() {
    super('Smile ID V3 sandbox authentication could not be completed.');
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
 * This adapter is deliberately sandbox-only and does not submit a job.
 */
export async function mintSmileIdV3SandboxToken(
  configuration: SmileIdConfiguration,
  options: { fetcher?: typeof fetch; signal?: AbortSignal } = {},
): Promise<string> {
  if (configuration.environment !== 'sandbox' ||
      !validPartnerId(configuration.partnerId) ||
      typeof configuration.apiKey !== 'string' ||
      configuration.apiKey.length < 1 ||
      configuration.apiKey.length > 512 ||
      configuration.apiKey.trim() !== configuration.apiKey ||
      /[\u0000-\u001f\u007f]/.test(configuration.apiKey)) {
    throw new SmileIdV3AuthenticationError();
  }

  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(10_000)])
    : AbortSignal.timeout(10_000);

  try {
    const response = await (options.fetcher ?? fetch)(`${SANDBOX_ORIGIN}/v3/token`, {
      method: 'POST',
      headers: {
        'smileid-partner-id': configuration.partnerId,
        'smileid-api-key': configuration.apiKey,
        accept: 'application/json',
      },
      signal,
      redirect: 'error',
      cache: 'no-store',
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
  }
}

/**
 * Build headers for a documented Smile ID V3 resource request. This helper
 * does not make a request or retain the short-lived token.
 */
export function buildSmileIdV3RequestHeaders(
  configuration: SmileIdConfiguration,
  token: string,
): Readonly<Record<string, string>> {
  if (configuration.environment !== 'sandbox' ||
      !validPartnerId(configuration.partnerId) ||
      typeof token !== 'string' || token.length < 20 || token.length > MAX_TOKEN_LENGTH ||
      !/^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$/.test(token)) {
    throw new SmileIdV3AuthenticationError();
  }
  return Object.freeze({
    'SmileID-Partner-ID': configuration.partnerId,
    'SmileID-Token': token,
    accept: 'application/json',
  });
}
