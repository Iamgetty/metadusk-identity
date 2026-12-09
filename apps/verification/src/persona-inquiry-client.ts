import { createHash } from 'node:crypto';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { PinnedHttpsResolverTransport, type ResolverDnsLookup } from './pinned-https-resolver-transport.js';

const PERSONA_INQUIRIES_ENDPOINT = 'https://api.withpersona.com/api/v1/inquiries';
const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 256 * 1024;

export interface PersonaInquiryClientOptions {
  apiKey: string;
  environment: 'sandbox';
  lookup?: ResolverDnsLookup;
  timeoutMs?: number;
}

interface PersonaInquiryTransport {
  postWithHeaders(url: URL, body: Uint8Array, signal: AbortSignal,
    extraHeaders: Readonly<Record<string, string>>): Promise<Response>;
}

export interface PersonaInquiryInput {
  inquiryTemplateId: string;
  referenceId: string;
  fields?: Record<string, string>;
}

export interface PersonaInquiryCreated {
  inquiryId: string;
  status: 'created' | 'pending' | 'completed' | 'failed' | 'expired' | 'approved' | 'declined' | 'needs_review';
}

const STATUSES = new Set(['created', 'pending', 'completed', 'failed', 'expired', 'approved', 'declined', 'needs_review']);

function validateOptions(options: PersonaInquiryClientOptions): void {
  if (!options || options.environment !== 'sandbox' ||
      typeof options.apiKey !== 'string' || options.apiKey.length < 24 ||
      options.apiKey.length > 4096 || !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(options.apiKey) ||
      (options.timeoutMs !== undefined &&
        (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 500 || options.timeoutMs > 4000))) {
    throw new TypeError('Persona sandbox client configuration is invalid.');
  }
}

function validateInput(input: PersonaInquiryInput): void {
  if (!input || typeof input.inquiryTemplateId !== 'string' ||
      !/^itmpl_[A-Za-z0-9]+$/.test(input.inquiryTemplateId) ||
      typeof input.referenceId !== 'string' || input.referenceId.length < 1 ||
      input.referenceId.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(input.referenceId)) {
    throw new TypeError('Persona inquiry input is invalid.');
  }
  const fields = input.fields ?? {};
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new TypeError('Persona inquiry input is invalid.');
  }
  const entries = Object.entries(fields);
  if (entries.length > 32 || entries.some(([key, value]) =>
    !/^[a-z][a-z0-9-]{0,63}$/.test(key) || typeof value !== 'string' ||
    value.length < 1 || value.length > 2048 || /[\u0000-\u001f\u007f]/.test(value))) {
    throw new TypeError('Persona inquiry input is invalid.');
  }
}

async function readCreatedInquiry(response: Response): Promise<PersonaInquiryCreated> {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (response.status < 200 || response.status >= 300 ||
      !contentType || (contentType !== 'application/json' && !contentType.endsWith('+json')) || !response.body) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw new Error('Persona inquiry request failed.');
  }
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_RESPONSE_BYTES) {
    try { await response.body.cancel(); } catch { /* best effort */ }
    throw new Error('Persona inquiry request failed.');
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
        throw new Error('Persona inquiry request failed.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; chunk.fill(0); }
    try {
      const root = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
      if (!root || typeof root !== 'object' || Array.isArray(root)) throw new Error('invalid');
      const data = (root as Record<string, unknown>).data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid');
      const resource = data as Record<string, unknown>;
      const attributes = resource.attributes;
      if (resource.type !== 'inquiry' || typeof resource.id !== 'string' ||
          !/^inq_[A-Za-z0-9]+$/.test(resource.id) ||
          !attributes || typeof attributes !== 'object' || Array.isArray(attributes)) throw new Error('invalid');
      const status = (attributes as Record<string, unknown>).status;
      if (typeof status !== 'string' || !STATUSES.has(status)) throw new Error('invalid');
      return Object.freeze({ inquiryId: resource.id, status: status as PersonaInquiryCreated['status'] });
    } catch {
      throw new Error('Persona inquiry request failed.');
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}

/** Server-only Persona API client. Creates an Inquiry without exposing Persona UI/session data. */
export function createPersonaInquiryClient(options: PersonaInquiryClientOptions) {
  validateOptions(options);
  const transport = new PinnedHttpsResolverTransport(
    [PERSONA_INQUIRIES_ENDPOINT], options.lookup ? { lookup: options.lookup } : {},
  );
  return createPersonaInquiryClientWithTransport(options, transport);
}

/** @internal Test seam; never exported from the public package entrypoint. */
export function createPersonaInquiryClientWithTransport(
  options: PersonaInquiryClientOptions, transport: PersonaInquiryTransport,
) {
  validateOptions(options);
  return Object.freeze({
    async create(input: PersonaInquiryInput, parentSignal?: AbortSignal): Promise<PersonaInquiryCreated> {
      validateInput(input);
      if (parentSignal?.aborted) throw new Error('Persona inquiry request failed.');
      const controller = new AbortController();
      const abort = () => controller.abort();
      parentSignal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, options.timeoutMs ?? 3500);
      const idempotencyKey = 'mts-' + createHash('sha256')
        .update('metadusk-persona-inquiry-v1\\0').update(input.inquiryTemplateId)
        .update('\\0').update(input.referenceId).digest('hex');
      const payload = { data: { attributes: {
        'inquiry-template-id': input.inquiryTemplateId,
        'reference-id': input.referenceId,
        ...(input.fields ? { fields: { ...input.fields } } : {}),
      } } };
      const body = new TextEncoder().encode(JSON.stringify(payload));
      try {
        if (body.byteLength > MAX_REQUEST_BYTES) throw new Error('Persona inquiry request failed.');
        const response = await transport.postWithHeaders(new URL(PERSONA_INQUIRIES_ENDPOINT), body, controller.signal, {
          authorization: 'Bearer ' + options.apiKey,
          'idempotency-key': idempotencyKey,
          'persona-version': '2026-09-29',
          'key-inflection': 'kebab',
        });
        return await readCreatedInquiry(response);
      } catch {
        throw new Error('Persona inquiry request failed.');
      } finally {
        clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abort);
        body.fill(0);
        clearSensitiveMemory(payload);
      }
    },
  });
}
