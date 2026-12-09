import { createHash } from 'node:crypto';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { PinnedHttpsResolverTransport, type ResolverDnsLookup } from './pinned-https-resolver-transport.js';

const ENDPOINT = 'https://api.withpersona.com/api/v1/inquiries';
const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_RESPONSE_BYTES = 128 * 1024;
function isPersonaHostedFlowHost(hostname: string): boolean {\n  const host = hostname.toLowerCase();\n  return host === 'withpersona.com' || host.endsWith('.withpersona.com') || host === 'go.perso.na';\n}

export interface PersonaInquiryClientOptions {
  apiKey: string;
  environment: 'sandbox';
  lookup?: ResolverDnsLookup;
  timeoutMs?: number;
}

interface PersonaInquiryTransport {
  postWithHeaders(url: URL, body: Uint8Array, signal: AbortSignal,
    headers: Readonly<Record<string, string>>): Promise<Response>;
}

export interface PersonaInquiryInput {
  inquiryTemplateId: string;
  /** Opaque, encrypted Metadusk callback state. Never put raw user identifiers here. */
  referenceId: string;
}

export interface PersonaInquiryCreated {
  inquiryId: string;
  status: string;
  hostedFlowUrl: string;
}

function fail(): never { throw new Error('Persona inquiry request failed.'); }

function validateOptions(options: PersonaInquiryClientOptions): void {
  if (!options || options.environment !== 'sandbox' ||
      typeof options.apiKey !== 'string' || options.apiKey.length < 24 ||
      options.apiKey.length > 4096 || !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(options.apiKey) ||
      (options.timeoutMs !== undefined &&
        (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 500 || options.timeoutMs > 4000))) {
    throw new TypeError('Persona sandbox inquiry configuration is invalid.');
  }
}

function validateInput(input: PersonaInquiryInput): void {
  if (!input || typeof input.inquiryTemplateId !== 'string' ||
      !/^itmpl_[A-Za-z0-9]+$/.test(input.inquiryTemplateId) ||
      typeof input.referenceId !== 'string' || input.referenceId.length < 40 ||
      input.referenceId.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(input.referenceId)) {
    throw new TypeError('Persona inquiry input is invalid.');
  }
}

async function readCreatedInquiry(response: Response): Promise<PersonaInquiryCreated> {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (response.status !== 201 || !contentType ||
      (contentType !== 'application/json' && !contentType.endsWith('+json')) || !response.body) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    return fail();
  }
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_RESPONSE_BYTES) {
    try { await response.body.cancel(); } catch { /* best effort */ }
    return fail();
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
        try { await reader.cancel(); } catch { /* best effort */ }
        return fail();
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; chunk.fill(0); }
    try {
      const root = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
      if (!root || typeof root !== 'object' || Array.isArray(root)) return fail();
      const data = (root as Record<string, unknown>).data;
      const meta = (root as Record<string, unknown>).meta;
      if (!data || typeof data !== 'object' || Array.isArray(data) ||
          !meta || typeof meta !== 'object' || Array.isArray(meta)) return fail();
      const resource = data as Record<string, unknown>;
      const attributes = resource.attributes;
      const metadata = meta as Record<string, unknown>;
      if (resource.type !== 'inquiry' || typeof resource.id !== 'string' ||
          !/^inq_[A-Za-z0-9]+$/.test(resource.id) ||
          !attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return fail();
      const status = (attributes as Record<string, unknown>).status;
      const link = metadata['one-time-link'];
      if (typeof status !== 'string' || !['created', 'pending'].includes(status) ||
          typeof link !== 'string' || link.length > 2048) return fail();
      const hosted = new URL(link);
      if (hosted.protocol !== 'https:' || hosted.username || hosted.password ||
          hosted.port || !isPersonaHostedFlowHost(hosted.hostname) ||
          hosted.search.length > 1024 || hosted.hash) return fail();
      return Object.freeze({ inquiryId: resource.id, status, hostedFlowUrl: hosted.toString() });
    } catch {
      return fail();
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}

/**
 * Server-only Persona Dynamic Flow client. Creates a sandbox Inquiry from an
 * existing published Inquiry Template, returning only its opaque ID, initial
 * status and validated hosted-flow URL. No identity fields are prefilled.
 */
export function createPersonaInquiryClient(options: PersonaInquiryClientOptions) {
  validateOptions(options);
  const transport = new PinnedHttpsResolverTransport([ENDPOINT],
    options.lookup ? { lookup: options.lookup } : {});
  return createPersonaInquiryClientWithTransport(options, transport);
}

/** @internal Test seam; not exposed from the package entrypoint. */
export function createPersonaInquiryClientWithTransport(
  options: PersonaInquiryClientOptions,
  transport: PersonaInquiryTransport,
) {
  validateOptions(options);
  const timeoutMs = options.timeoutMs ?? 3500;
  return Object.freeze({
    async create(input: PersonaInquiryInput, parentSignal?: AbortSignal): Promise<PersonaInquiryCreated> {
      validateInput(input);
      if (parentSignal?.aborted) return fail();
      const controller = new AbortController();
      const abort = () => controller.abort();
      parentSignal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, timeoutMs);
      const idempotencyKey = 'mts-' + createHash('sha256')
        .update('metadusk-persona-inquiry-v1\0')
        .update(input.inquiryTemplateId).update('\0').update(input.referenceId).digest('hex');
      const payload = { data: { attributes: {
        'inquiry-template-id': input.inquiryTemplateId,
        'reference-id': input.referenceId,
      } } };
      const body = new TextEncoder().encode(JSON.stringify(payload));
      try {
        if (body.byteLength > MAX_REQUEST_BYTES) return fail();
        const response = await transport.postWithHeaders(new URL(ENDPOINT), body, controller.signal, {
          authorization: 'Bearer ' + options.apiKey,
          'idempotency-key': idempotencyKey,
          'persona-version': '2026-09-29',
          'key-inflection': 'kebab',
        });
        return await readCreatedInquiry(response);
      } catch {
        return fail();
      } finally {
        clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abort);
        body.fill(0);
        clearSensitiveMemory(payload);
      }
    },
  });
}
