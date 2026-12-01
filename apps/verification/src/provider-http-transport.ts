/**
 * Minimal outbound HTTP transport for future, separately approved provider adapters.
 *
 * This module does not select, authorize, or activate a provider. Each adapter
 * must supply an exact HTTPS endpoint and exact hostname allowlist. It performs
 * one POST, never retries, never follows redirects, bounds request/response
 * bytes, and returns only parsed JSON for immediate adapter-side normalization.
 */
export class ProviderTransportError extends Error {
  constructor() {
    super('The verification provider transport could not complete this request.');
    this.name = 'ProviderTransportError';
  }
}

export interface ProviderHttpTransportOptions {
  /** Fixed provider endpoint from reviewed server-side configuration; never user input. */
  endpoint: string;
  /** Exact lowercase hostnames approved for this adapter. Wildcards are not supported. */
  allowedHosts: readonly string[];
  /** Test seam. Production defaults to the platform fetch implementation. */
  fetcher?: typeof fetch;
  maxRequestBytes?: number;
  maxResponseBytes?: number;
}

export interface ProviderHttpPostOptions {
  body: Uint8Array;
  contentType: string;
  /** Provider-specific authentication headers; never log or expose these values. */
  headers?: Readonly<Record<string, string>>;
  signal?: AbortSignal;
}

export interface ProviderHttpTransport {
  post(options: ProviderHttpPostOptions): Promise<unknown>;
}

const DEFAULT_MAX_REQUEST_BYTES = 14 * 1024 * 1024;
const DEFAULT_MAX_RESPONSE_BYTES = 1 * 1024 * 1024;
const MAX_CONFIGURED_BYTES = 32 * 1024 * 1024;
const FORBIDDEN_HEADERS = new Set([
  'host', 'content-length', 'connection', 'transfer-encoding',
  'cookie', 'set-cookie', 'proxy-authorization', 'proxy-connection',
]);

function clearHeaders(headers: Headers): void {
  for (const name of Array.from(headers.keys())) {
    try { headers.set(name, ''); } catch { /* best-effort header cleanup */ }
  }
}

function validateByteLimit(value: number | undefined, fallback: number): number {
  const limit = value ?? fallback;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_CONFIGURED_BYTES) {
    throw new TypeError('Provider transport byte limits are invalid.');
  }
  return limit;
}

function resolveEndpoint(endpoint: string, allowedHosts: readonly string[]): URL {
  if (typeof endpoint !== 'string' || endpoint.length > 2048 || !Array.isArray(allowedHosts) ||
      allowedHosts.length < 1 || allowedHosts.length > 32) {
    throw new TypeError('Provider transport endpoint configuration is invalid.');
  }
  let url: URL;
  try { url = new URL(endpoint); }
  catch { throw new TypeError('Provider transport endpoint configuration is invalid.'); }

  const hosts = new Set<string>();
  for (const host of allowedHosts) {
    if (typeof host !== 'string' || host.length < 1 || host.length > 253 ||
        host !== host.toLowerCase() || host.startsWith('*.') ||
        !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/.test(host)) {
      throw new TypeError('Provider transport host allowlist is invalid.');
    }
    hosts.add(host);
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search ||
      url.port && url.port !== '443' || !hosts.has(url.hostname.toLowerCase()) ||
      url.hostname.endsWith('.') || url.pathname.length > 1024 ||
      url.pathname.split('/').some(segment => segment === '.' || segment === '..')) {
    throw new TypeError('Provider transport endpoint is not permitted.');
  }
  return url;
}

function validateHeaders(headers: Readonly<Record<string, string>> | undefined): Headers {
  const result = new Headers({ accept: 'application/json' });
  if (!headers) return result;
  const entries = Object.entries(headers);
  try {
    if (entries.length > 24) throw new TypeError('Provider transport headers are invalid.');
    for (const [name, value] of entries) {
      const normalized = name.toLowerCase();
      if (!/^[!#$%&'*+.^_`|~0-9a-z-]{1,64}$/i.test(name) ||
          FORBIDDEN_HEADERS.has(normalized) || normalized === 'accept' ||
          normalized === 'content-type' || typeof value !== 'string' ||
          value.length > 8192 || /[\r\n\u0000]/.test(value)) {
        throw new TypeError('Provider transport headers are invalid.');
      }
      result.set(name, value);
    }
    return result;
  } catch (error) {
    clearHeaders(result);
    throw error;
  }
}

async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (!contentType || !(contentType === 'application/json' || contentType.endsWith('+json'))) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw new ProviderTransportError();
  }
  const declaredLength = response.headers.get('content-length');
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxBytes) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw new ProviderTransportError();
  }
  if (!response.body) throw new ProviderTransportError();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new ProviderTransportError();
      total += value.byteLength;
      if (total > maxBytes) {
        value.fill(0);
        try { await reader.cancel(); } catch { /* best effort */ }
        throw new ProviderTransportError();
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
      chunk.fill(0);
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return JSON.parse(text) as unknown;
    } catch {
      throw new ProviderTransportError();
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}

/**
 * Build a fixed-endpoint transport for an adapter. No endpoint, method, or
 * redirect target can be selected by the verification request.
 */
export function createProviderHttpTransport(
  options: ProviderHttpTransportOptions,
): ProviderHttpTransport {
  const endpoint = resolveEndpoint(options.endpoint, options.allowedHosts);
  const maxRequestBytes = validateByteLimit(options.maxRequestBytes, DEFAULT_MAX_REQUEST_BYTES);
  const maxResponseBytes = validateByteLimit(options.maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES);
  const fetcher = options.fetcher ?? fetch;

  return {
    async post(request): Promise<unknown> {
      if (!request || !(request.body instanceof Uint8Array) ||
          request.body.byteLength < 1 || request.body.byteLength > maxRequestBytes ||
          typeof request.contentType !== 'string' || request.contentType.length > 128 ||
          !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:\s*;\s*[a-z0-9!#$&^_.+-]+=[a-z0-9!#$&^_.+-]+)*$/i.test(request.contentType) ||
          request.signal?.aborted) {
        throw new ProviderTransportError();
      }

      const headers = validateHeaders(request.headers);
      headers.set('content-type', request.contentType);
      let response: Response;
      // A standalone ArrayBuffer satisfies the Node fetch BodyInit contract and
      // gives this transport a writable copy to scrub once the request settles.
      const requestBody = new ArrayBuffer(request.body.byteLength);
      new Uint8Array(requestBody).set(request.body);
      try {
        response = await fetcher(endpoint, {
          method: 'POST',
          headers,
          body: requestBody,
          redirect: 'manual',
          cache: 'no-store',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          ...(request.signal ? { signal: request.signal } : {}),
        });
      } catch {
        throw new ProviderTransportError();
      } finally {
        new Uint8Array(requestBody).fill(0);
        clearHeaders(headers);
      }

      // Redirects are rejected, never followed to an unreviewed destination.
      if (!response.ok) {
        try { await response.body?.cancel(); } catch { /* best effort */ }
        throw new ProviderTransportError();
      }
      try {
        return await readBoundedJson(response, maxResponseBytes);
      } catch (error) {
        if (error instanceof ProviderTransportError) throw error;
        throw new ProviderTransportError();
      }
    },
  };
}
