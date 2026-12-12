import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest, type RequestOptions } from 'node:https';
import { Readable } from 'node:stream';
import type { CustomerSourceResolverTransport } from './customer-source-resolver.js';

export type ResolverDnsLookup = (hostname: string) => Promise<readonly { address: string; family: number }[]>;

/** Preserve the complete allowlisted request target for both HTTP methods. */
export function buildResolverRequestTarget(url: URL): string {
  return url.pathname + url.search;
}

function ipv4IsPublic(address: string): boolean {
  if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(address)) return false;
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && c <= 2) || (b === 31 && c === 196) || (b === 52 && c === 193) || (b === 88 && c === 99) || (b === 175 && c === 48))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)) return false;
  return true;
}

function expandIpv6(address: string): number[] | undefined {
  const value = address.toLowerCase().split('%')[0]!;
  if (!/^[0-9a-f:]+$/.test(value) || value.includes('.') || value.split('::').length > 2) return undefined;
  const halves = value.split('::');
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const parse = (part: string): number | undefined =>
    /^[0-9a-f]{1,4}$/.test(part) ? Number.parseInt(part, 16) : undefined;
  const leftWords = left.map(parse);
  const rightWords = right.map(parse);
  if (leftWords.some(word => word === undefined) || rightWords.some(word => word === undefined)) return undefined;
  const zeros = halves.length === 2 ? 8 - leftWords.length - rightWords.length : 0;
  if ((halves.length === 1 && leftWords.length !== 8) || (halves.length === 2 && zeros < 1)) return undefined;
  return [...leftWords as number[], ...Array(zeros).fill(0), ...rightWords as number[]];
}

function ipv6IsPublic(address: string): boolean {
  const words = expandIpv6(address);
  if (!words || words.length !== 8) return false;
  const first = words[0]!;
  // Only global unicast 2000::/3 is eligible. Reject the IANA special-purpose
  // 2001::/23 block, 6to4, and the 3fff::/20 documentation prefix conservatively.
  if (first < 0x2000 || first > 0x3fff ||
      (first === 0x2001 && (words[1]! <= 0x01ff || words[1] === 0x0db8)) ||
      first === 0x2002 || first === 0x3fff) return false;
  // IPv4-mapped IPv6 is denied rather than reclassifying embedded addresses.
  if (words.slice(0, 5).every(word => word === 0) && words[5] === 0xffff) return false;
  return true;
}

export function isPublicResolverAddress(address: string, family: number): boolean {
  return family === 4 ? ipv4IsPublic(address) : family === 6 ? ipv6IsPublic(address) : false;
}

const defaultLookup: ResolverDnsLookup = async hostname => {
  const results = await dnsLookup(hostname, { all: true, verbatim: true });
  return results.map(({ address, family }) => ({ address, family }));
};

function abortError(): Error {
  const error = new Error('Resolver connection was aborted.');
  error.name = 'AbortError';
  return error;
}

async function lookupWithAbort(
  lookup: ResolverDnsLookup,
  hostname: string,
  signal: AbortSignal,
): Promise<readonly { address: string; family: number }[]> {
  if (signal.aborted) throw abortError();
  return await new Promise((resolve, reject) => {
    const abort = () => reject(abortError());
    signal.addEventListener('abort', abort, { once: true });
    lookup(hostname).then(
      value => { signal.removeEventListener('abort', abort); resolve(value); },
      error => { signal.removeEventListener('abort', abort); reject(error); },
    );
  });
}

/**
 * HTTPS transport for customer source resolvers. The complete URL (origin and
 * path) must be provisioned in the allowlist. Every DNS answer is checked and
 * the selected public address is pinned through the TLS connection's lookup
 * callback; TLS still verifies the original hostname.
 */
function createPinnedLookup(
  expectedHostname: string,
  selected: { address: string; family: number },
): NonNullable<RequestOptions['lookup']> {
  return ((hostname: string, options: unknown,
    callback: (error: NodeJS.ErrnoException | null, address: string, family: number) => void) => {
    const wantsAll = typeof options === 'object' && options !== null &&
      'all' in options && (options as { all?: unknown }).all === true;
    const complete = callback as unknown as (...args: unknown[]) => void;
    if (hostname.toLowerCase() !== expectedHostname.toLowerCase()) {
      const error = new Error('Unexpected resolver hostname') as NodeJS.ErrnoException;
      error.code = 'ENOTFOUND';
      if (wantsAll) complete(error, []);
      else callback(error, '', 0);
      return;
    }
    // Node 20+ may request all lookup results and then expects the array form
    // of the callback. Returning the scalar overload in that case yields
    // "Invalid IP address: undefined" before TLS can connect.
    if (wantsAll) complete(null, [{ address: selected.address, family: selected.family }]);
    else callback(null, selected.address, selected.family);
  }) as NonNullable<RequestOptions['lookup']>;
}

export class PinnedHttpsResolverTransport implements CustomerSourceResolverTransport {
  readonly #allowedEndpoints: ReadonlySet<string>;
  readonly #lookup: ResolverDnsLookup;

  constructor(
    allowedEndpoints: readonly string[],
    options: { lookup?: ResolverDnsLookup } = {},
  ) {
    if (!Array.isArray(allowedEndpoints) || allowedEndpoints.length < 1 || allowedEndpoints.length > 128) {
      throw new Error('Customer resolver endpoint allowlist is invalid.');
    }
    const normalized = new Set<string>();
    for (const value of allowedEndpoints) {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
          !url.hostname || url.port && url.port !== '443' ||
          /^\d+(?:\.\d+){3}$/.test(url.hostname) || url.hostname.startsWith('[') ||
          url.hostname === 'localhost' || url.hostname.endsWith('.')) {
        throw new Error('Customer resolver endpoint allowlist is invalid.');
      }
      normalized.add(url.toString());
    }
    this.#allowedEndpoints = normalized;
    this.#lookup = options.lookup ?? defaultLookup;
  }

  async post(url: URL, body: Uint8Array, signal: AbortSignal): Promise<Response> {
    return this.postWithHeaders(url, body, signal, {});
  }

  async postWithHeaders(
    url: URL,
    body: Uint8Array,
    signal: AbortSignal,
    extraHeaders: Readonly<Record<string, string>>,
  ): Promise<Response> {
    if (!extraHeaders || Object.entries(extraHeaders).length > 16 ||
        Object.entries(extraHeaders).some(([name, value]) =>
          !/^[!#$%&'*+.^_`|~0-9a-z-]{1,64}$/i.test(name) ||
          typeof value !== 'string' || value.length > 8192 || /[\r\n\u0000]/.test(value) ||
          ['host','content-length','connection','transfer-encoding','cookie','set-cookie'].includes(name.toLowerCase()))) {
      throw new Error('Resolver request headers are invalid.');
    }
    const exactUrl = url.toString();
    if (!this.#allowedEndpoints.has(exactUrl) || url.protocol !== 'https:' || signal.aborted) {
      throw abortError();
    }
    const addresses = await lookupWithAbort(this.#lookup, url.hostname, signal);
    if (!addresses.length || addresses.length > 32 ||
        addresses.some(item => !isPublicResolverAddress(item.address, item.family))) {
      throw new Error('Customer resolver destination is not permitted.');
    }
    const selected = addresses[0]!;
    const pinnedLookup = createPinnedLookup(url.hostname, selected);

    return await new Promise<Response>((resolve, reject) => {
      const options: RequestOptions = {
        protocol: 'https:',
        hostname: url.hostname,
        port: 443,
        path: buildResolverRequestTarget(url),
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          'content-length': String(body.byteLength),
          connection: 'close',
          ...extraHeaders,
        },
        agent: false,
        servername: url.hostname,
        lookup: pinnedLookup,
        maxHeaderSize: 8 * 1024,
      };
      const req = httpsRequest(options, incoming => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (value === undefined) continue;
          headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
        }
        const status = incoming.statusCode ?? 502;
        const stream = [204, 205, 304].includes(status)
          ? null
          : Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
        resolve(new Response(stream, {
          status: status === 101 ? 502 : status,
          ...(incoming.statusMessage === undefined ? {} : { statusText: incoming.statusMessage }),
          headers,
        }));
      });
      const abort = () => req.destroy(abortError());
      signal.addEventListener('abort', abort, { once: true });
      req.once('error', error => {
        signal.removeEventListener('abort', abort);
        reject(error);
      });
      req.once('close', () => signal.removeEventListener('abort', abort));
      if (signal.aborted) { abort(); reject(abortError()); return; }
      req.setTimeout(5_000, () => req.destroy(new Error('Customer resolver timed out.')));
      req.end(body);
    });
  }

  async getWithHeaders(
    url: URL,
    signal: AbortSignal,
    extraHeaders: Readonly<Record<string, string>>,
  ): Promise<Response> {
    if (!extraHeaders || Object.entries(extraHeaders).length > 16 ||
        Object.entries(extraHeaders).some(([name, value]) =>
          !/^[!#$%&'*+.^_`|~0-9a-z-]{1,64}$/i.test(name) ||
          typeof value !== 'string' || value.length > 8192 || /[\r\n\u0000]/.test(value) ||
          ['host','content-length','connection','transfer-encoding','cookie','set-cookie'].includes(name.toLowerCase()))) {
      throw new Error('Resolver request headers are invalid.');
    }
    const exactUrl = url.toString();
    if (!this.#allowedEndpoints.has(exactUrl) || url.protocol !== 'https:' || signal.aborted) {
      throw abortError();
    }
    const addresses = await lookupWithAbort(this.#lookup, url.hostname, signal);
    if (!addresses.length || addresses.length > 32 ||
        addresses.some(item => !isPublicResolverAddress(item.address, item.family))) {
      throw new Error('Customer resolver destination is not permitted.');
    }
    const selected = addresses[0]!;
    const pinnedLookup = createPinnedLookup(url.hostname, selected);
    return await new Promise<Response>((resolve, reject) => {
      const req = httpsRequest({
        protocol: 'https:', hostname: url.hostname, port: 443, path: buildResolverRequestTarget(url),
        method: 'GET', headers: { accept: 'application/json', connection: 'close', ...extraHeaders },
        agent: false, servername: url.hostname, lookup: pinnedLookup, maxHeaderSize: 8 * 1024,
      }, incoming => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
        }
        const status = incoming.statusCode ?? 502;
        const stream = [204, 205, 304].includes(status) ? null : Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
        resolve(new Response(stream, { status: status === 101 ? 502 : status, headers }));
      });
      const abort = () => req.destroy(abortError());
      signal.addEventListener('abort', abort, { once: true });
      req.once('error', error => { signal.removeEventListener('abort', abort); reject(error); });
      req.once('close', () => signal.removeEventListener('abort', abort));
      if (signal.aborted) { abort(); reject(abortError()); return; }
      req.setTimeout(5_000, () => req.destroy(new Error('Customer resolver timed out.')));
      req.end();
    });
  }

}
