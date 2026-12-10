import { PinnedHttpsResolverTransport, type ResolverDnsLookup } from './pinned-https-resolver-transport.js';

const API_ORIGIN = 'https://api.withpersona.com';
const API_VERSION = '2026-09-29';
const MAX_RESPONSE_BYTES = 256 * 1024;
const STATUSES = new Set(['created','pending','completed','failed','expired','needs_review','approved','declined']);

export interface PersonaInquiryPollClientOptions {
  apiKey: string;
  environment: 'sandbox';
  lookup?: ResolverDnsLookup;
  timeoutMs?: number;
}
export interface PersonaInquiryDecision {
  found: boolean;
  status: 'processing' | 'completed';
  outcome?: 'verified' | 'not_verified';
}
interface InquiryPollTransport {
  getWithHeaders(url: URL, signal: AbortSignal, headers: Readonly<Record<string,string>>): Promise<Response>;
}

function validateOptions(options: PersonaInquiryPollClientOptions): void {
  if (!options || options.environment !== 'sandbox' ||
      typeof options.apiKey !== 'string' || options.apiKey.length < 24 ||
      options.apiKey.length > 4096 || !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(options.apiKey) ||
      (options.timeoutMs !== undefined &&
        (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 500 || options.timeoutMs > 4000))) {
    throw new TypeError('Persona Inquiry poll client configuration is invalid.');
  }
}
function mapStatus(status: string): PersonaInquiryDecision {
  if (status === 'approved') return Object.freeze({ found: true, status: 'completed', outcome: 'verified' });
  if (status === 'created' || status === 'pending' || status === 'needs_review') {
    return Object.freeze({ found: true, status: 'processing' });
  }
  if (status === 'completed' || status === 'declined' || status === 'failed' || status === 'expired') {
    return Object.freeze({ found: true, status: 'completed', outcome: 'not_verified' });
  }
  throw new Error('Persona Inquiry poll request failed.');
}
async function readDecision(response: Response, referenceId: string, templateId: string): Promise<PersonaInquiryDecision> {
  const contentType = response.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase();
  if (response.status < 200 || response.status >= 300 ||
      !contentType || (contentType !== 'application/json' && !contentType.endsWith('+json')) || !response.body) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Inquiry poll request failed.');
  }
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_RESPONSE_BYTES) {
    try { await response.body.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Inquiry poll request failed.');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        part.value.fill(0);
        try { await reader.cancel(); } catch { /* best effort */ }
        throw new Error('Persona Inquiry poll request failed.');
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; chunk.fill(0); }
    try {
      const root = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown;
      if (!root || typeof root !== 'object' || Array.isArray(root)) throw new Error('invalid');
      const value = root as Record<string,unknown>;
      const data = value.data;
      const links = value.links;
      if (!Array.isArray(data) || data.length > 1 ||
          !links || typeof links !== 'object' || Array.isArray(links) ||
          !('next' in links) || (links as Record<string,unknown>).next !== null) {
        // More than one match or an additional page is ambiguous: never choose newest.
        throw new Error('ambiguous');
      }
      if (data.length === 0) return Object.freeze({ found: false, status: 'processing' });
      const item = data[0];
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('invalid');
      const resource = item as Record<string,unknown>;
      const attrs = resource.attributes;
      const rels = resource.relationships;
      if (resource.type !== 'inquiry' || typeof resource.id !== 'string' ||
          !/^inq_[A-Za-z0-9]+$/.test(resource.id) ||
          !attrs || typeof attrs !== 'object' || Array.isArray(attrs) ||
          !rels || typeof rels !== 'object' || Array.isArray(rels)) throw new Error('invalid');
      const attributes = attrs as Record<string,unknown>;
      if (attributes['reference-id'] !== referenceId || typeof attributes.status !== 'string' || !STATUSES.has(attributes.status)) {
        throw new Error('invalid');
      }
      const template = (rels as Record<string,unknown>)['inquiry-template'];
      if (!template || typeof template !== 'object' || Array.isArray(template) ||
          !('data' in template)) throw new Error('invalid');
      const templateData = (template as Record<string,unknown>).data;
      if (!templateData || typeof templateData !== 'object' || Array.isArray(templateData) ||
          (templateData as Record<string,unknown>).type !== 'inquiry-template' ||
          (templateData as Record<string,unknown>).id !== templateId) throw new Error('invalid');
      return mapStatus(attributes.status);
    } catch {
      throw new Error('Persona Inquiry poll request failed.');
    } finally { bytes.fill(0); }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}

/** Read-only sandbox polling by the unique per-attempt Account Reference ID. */
export function createPersonaInquiryPollClient(options: PersonaInquiryPollClientOptions) {
  validateOptions(options);
  return Object.freeze({
    async poll(referenceId: string, templateId: string, parentSignal?: AbortSignal): Promise<PersonaInquiryDecision> {
      if (typeof referenceId !== 'string' || !/^[A-Za-z0-9_-]{40,128}$/.test(referenceId) ||
          typeof templateId !== 'string' || !/^itmpl_[A-Za-z0-9]+$/.test(templateId) ||
          parentSignal?.aborted) throw new Error('Persona Inquiry poll request failed.');
      const endpoint = new URL('/api/v1/inquiries', API_ORIGIN);
      endpoint.searchParams.set('filter[reference-id]', referenceId);
      // The transport allowlists complete URLs. Bind this request to the exact
      // reference-filtered URL so no other query or resource can be reached.
      const transport = new PinnedHttpsResolverTransport(
        [endpoint.toString()], options.lookup ? { lookup: options.lookup } : {},
      );
      return createPersonaInquiryPollClientWithTransport(options, transport).poll(referenceId, templateId, parentSignal);
    },
  });
}
/** @internal Test seam; never exported from the package entrypoint. */
export function createPersonaInquiryPollClientWithTransport(
  options: PersonaInquiryPollClientOptions, transport: InquiryPollTransport,
) {
  validateOptions(options);
  return Object.freeze({
    async poll(referenceId: string, templateId: string, parentSignal?: AbortSignal): Promise<PersonaInquiryDecision> {
      if (typeof referenceId !== 'string' || !/^[A-Za-z0-9_-]{40,128}$/.test(referenceId) ||
          typeof templateId !== 'string' || !/^itmpl_[A-Za-z0-9]+$/.test(templateId) ||
          parentSignal?.aborted) throw new Error('Persona Inquiry poll request failed.');
      const endpoint = new URL('/api/v1/inquiries', API_ORIGIN);
      // Persona supports List Inquiries filtering by the Account Reference ID.
      endpoint.searchParams.set('filter[reference-id]', referenceId);
      const controller = new AbortController();
      const abort = () => controller.abort();
      parentSignal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, options.timeoutMs ?? 3500);
      try {
        const response = await transport.getWithHeaders(endpoint, controller.signal, {
          authorization: 'Bearer ' + options.apiKey,
          accept: 'application/vnd.api+json',
          'persona-version': API_VERSION,
          'key-inflection': 'kebab',
        });
        return await readDecision(response, referenceId, templateId);
      } catch {
        throw new Error('Persona Inquiry poll request failed.');
      } finally {
        clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abort);
      }
    },
  });
}
