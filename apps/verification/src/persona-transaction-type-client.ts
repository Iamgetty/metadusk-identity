import { PinnedHttpsResolverTransport, type ResolverDnsLookup } from './pinned-https-resolver-transport.js';
import type { PersonaTransactionTypeSchema } from './persona-transaction-type-schema.js';

const ENDPOINT = 'https://api.withpersona.com/api/v1/transaction-types/';
const MAX_RESPONSE_BYTES = 256 * 1024;

interface PersonaSchemaTransport {
  getWithHeaders(url: URL, signal: AbortSignal, headers: Readonly<Record<string, string>>): Promise<Response>;
}

export interface PersonaTransactionTypeClientOptions {
  apiKey: string;
  environment: 'sandbox';
  lookup?: ResolverDnsLookup;
  timeoutMs?: number;
}

function validateOptions(options: PersonaTransactionTypeClientOptions): void {
  if (!options || options.environment !== 'sandbox' ||
      typeof options.apiKey !== 'string' || options.apiKey.length < 24 ||
      options.apiKey.length > 4096 || !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(options.apiKey) ||
      (options.timeoutMs !== undefined &&
        (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 500 || options.timeoutMs > 4000))) {
    throw new TypeError('Persona sandbox schema client configuration is invalid.');
  }
}

async function parseBoundedSchemaResponse(response: Response, expectedId: string): Promise<PersonaTransactionTypeSchema> {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (response.status < 200 || response.status >= 300 ||
      !contentType || (contentType !== 'application/json' && !contentType.endsWith('+json')) || !response.body) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Transaction Type schema request failed.');
  }
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_RESPONSE_BYTES) {
    try { await response.body.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Transaction Type schema request failed.');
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
        throw new Error('Persona Transaction Type schema request failed.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; chunk.fill(0); }
    try {
      const root = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
      if (!root || typeof root !== 'object' || Array.isArray(root) || !('data' in root)) {
        throw new Error('invalid');
      }
      const data = (root as { data?: unknown }).data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid');
      const resource = data as Record<string, unknown>;
      if (resource.type !== 'transaction-type' || resource.id !== expectedId ||
          !resource.attributes || typeof resource.attributes !== 'object' || Array.isArray(resource.attributes)) {
        throw new Error('invalid');
      }
      const fieldSchemas = (resource.attributes as Record<string, unknown>)['field-schemas'];
      // Persona's documented Transaction Type response uses an array of
      // field-schema objects; each item carries its own key.
      if (!Array.isArray(fieldSchemas) || fieldSchemas.length < 1 || fieldSchemas.length > 256) {
        throw new Error('invalid');
      }
      const seenKeys = new Set<string>();
      const fields = fieldSchemas.map((raw: unknown) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid');
        const entry = raw as Record<string, unknown>;
        const config = entry.config;
        if (typeof entry.key !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(entry.key) ||
            seenKeys.has(entry.key) || typeof entry.type !== 'string' || entry.type.length < 1 ||
            entry.type.length > 64 || !config || typeof config !== 'object' || Array.isArray(config)) {
          throw new Error('invalid');
        }
        const required = (config as Record<string, unknown>).required;
        if (typeof required !== 'boolean') throw new Error('invalid');
        seenKeys.add(entry.key);
        return { key: entry.key, type: entry.type.toLowerCase(), required };
      });
      return { id: expectedId, fields };
    } catch {
      throw new Error('Persona Transaction Type schema request failed.');
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}

/** Read-only, sandbox-only client for Persona's documented Transaction Type retrieval endpoint. */
export function createPersonaTransactionTypeClient(options: PersonaTransactionTypeClientOptions) {
  validateOptions(options);
  return Object.freeze({
    async retrieve(transactionTypeId: string, parentSignal?: AbortSignal): Promise<PersonaTransactionTypeSchema> {
      if (typeof transactionTypeId !== 'string' || !/^[A-Za-z0-9_-]{3,128}$/.test(transactionTypeId)) {
        throw new Error('Persona Transaction Type schema request failed.');
      }
      const url = new URL(ENDPOINT + encodeURIComponent(transactionTypeId));
      const transport = new PinnedHttpsResolverTransport(
        [url.toString()], options.lookup ? { lookup: options.lookup } : {},
      );
      return createPersonaTransactionTypeClientWithTransport(options, transport).retrieve(transactionTypeId, parentSignal);
    },
  });
}

/** @internal Test seam; never exposed through the public package entrypoint. */
export function createPersonaTransactionTypeClientWithTransport(
  options: PersonaTransactionTypeClientOptions,
  transport: PersonaSchemaTransport,
) {
  validateOptions(options);
  const timeoutMs = options.timeoutMs ?? 3500;
  return Object.freeze({
    async retrieve(transactionTypeId: string, parentSignal?: AbortSignal): Promise<PersonaTransactionTypeSchema> {
      if (typeof transactionTypeId !== 'string' || !/^[A-Za-z0-9_-]{3,128}$/.test(transactionTypeId) ||
          parentSignal?.aborted) {
        throw new Error('Persona Transaction Type schema request failed.');
      }
      const controller = new AbortController();
      const abort = () => controller.abort();
      parentSignal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, timeoutMs);
      try {
        const url = new URL(ENDPOINT + encodeURIComponent(transactionTypeId));
        const response = await transport.getWithHeaders(url, controller.signal, {
          authorization: 'Bearer ' + options.apiKey,
          accept: 'application/vnd.api+json',
          'persona-version': '2026-09-29',
          'key-inflection': 'kebab',
        });
        return await parseBoundedSchemaResponse(response, transactionTypeId);
      } catch {
        throw new Error('Persona Transaction Type schema request failed.');
      } finally {
        clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abort);
      }
    },
  });
}
