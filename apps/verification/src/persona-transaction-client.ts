import { createHash } from 'node:crypto';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { PinnedHttpsResolverTransport, type ResolverDnsLookup } from './pinned-https-resolver-transport.js';

const PERSONA_TRANSACTIONS_ENDPOINT = 'https://api.withpersona.com/api/v1/transactions';
const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 256 * 1024;

export interface PersonaTransactionClientOptions {
  /** Secret material is loaded by the protected runtime configuration only. */
  apiKey: string;
  environment: 'sandbox';
  lookup?: ResolverDnsLookup;
  timeoutMs?: number;
}

interface PersonaTransactionTransport {
  postWithHeaders(
    url: URL,
    body: Uint8Array,
    signal: AbortSignal,
    extraHeaders: Readonly<Record<string, string>>,
  ): Promise<Response>;
}

export interface PersonaTransactionInput {
  transactionTypeId: string;
  referenceId: string;
  fields: Record<string, string>;
  /** Stable across retries of the same logical MTS verification attempt. */
  idempotencyKey?: string;
}

function validateOptions(options: PersonaTransactionClientOptions): void {
  if (!options || options.environment !== 'sandbox' ||
      typeof options.apiKey !== 'string' || options.apiKey.length < 24 ||
      options.apiKey.length > 4096 || !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(options.apiKey) ||
      (options.timeoutMs !== undefined &&
        (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 500 || options.timeoutMs > 4000))) {
    throw new TypeError('Persona sandbox client configuration is invalid.');
  }
}

function validateInput(input: PersonaTransactionInput): void {
  if (!input || typeof input.transactionTypeId !== 'string' ||
      !/^[A-Za-z0-9_-]{3,128}$/.test(input.transactionTypeId) ||
      typeof input.referenceId !== 'string' || input.referenceId.length < 40 ||
      input.referenceId.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(input.referenceId) ||
      !input.fields || typeof input.fields !== 'object' || Array.isArray(input.fields)) {
    throw new TypeError('Persona transaction input is invalid.');
  }
  if (input.idempotencyKey !== undefined &&
      (typeof input.idempotencyKey !== 'string' || !/^mts-[a-f0-9]{64}$/.test(input.idempotencyKey))) {
    throw new TypeError('Persona transaction input is invalid.');
  }
  const entries = Object.entries(input.fields);
  if (entries.length < 1 || entries.length > 32 ||
      entries.some(([key, value]) =>
        !/^[a-z][a-z0-9_]{0,63}$/.test(key) ||
        typeof value !== 'string' || value.length < 1 || value.length > 2048 ||
        /[\u0000-\u001f\u007f]/.test(value))) {
    throw new TypeError('Persona transaction input is invalid.');
  }
}

async function consumeBoundedResponse(response: Response): Promise<void> {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (!contentType || (contentType !== 'application/json' && !contentType.endsWith('+json')) ||
      !response.body) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw new Error('Persona transaction request failed.');
  }
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_RESPONSE_BYTES) {
    try { await response.body.cancel(); } catch { /* best effort */ }
    throw new Error('Persona transaction request failed.');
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
        throw new Error('Persona transaction request failed.');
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
      const decoded = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
      if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded) ||
          !('data' in decoded) || !decoded.data || typeof decoded.data !== 'object' ||
          Array.isArray(decoded.data)) {
        throw new Error('Persona transaction request failed.');
      }
      const resource = decoded.data as Record<string, unknown>;
      const attributes = resource.attributes;
      if (resource.type !== 'transaction' ||
          typeof resource.id !== 'string' || resource.id.length < 1 || resource.id.length > 256 ||
          !attributes || typeof attributes !== 'object' || Array.isArray(attributes) ||
          !('status' in attributes) || typeof (attributes as Record<string, unknown>).status !== 'string' ||
          ((attributes as Record<string, unknown>).status as string).length < 1 ||
          ((attributes as Record<string, unknown>).status as string).length > 128) {
        throw new Error('Persona transaction request failed.');
      }
    } catch {
      throw new Error('Persona transaction request failed.');
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}

/**
 * Server-only API client for Persona Database Verification Transactions.
 * Fixed sandbox origin, DNS/IP-pinned TLS, one POST, no redirects/retries,
 * bounded bodies, generic errors and no provider response data returned.
 */
export function createPersonaTransactionClient(options: PersonaTransactionClientOptions) {
  validateOptions(options);
  const transport = new PinnedHttpsResolverTransport(
    [PERSONA_TRANSACTIONS_ENDPOINT],
    options.lookup ? { lookup: options.lookup } : {},
  );
  return createPersonaTransactionClientWithTransport(options, transport);
}

/**
 * @internal Test composition seam. Not exported from the package entrypoint and
 * never populated from environment, tenant, request, or customer configuration.
 */
export function createPersonaTransactionClientWithTransport(
  options: PersonaTransactionClientOptions,
  transport: PersonaTransactionTransport,
) {
  validateOptions(options);
  const timeoutMs = options.timeoutMs ?? 3500;

  return Object.freeze({
    async submit(input: PersonaTransactionInput, parentSignal?: AbortSignal): Promise<void> {
      validateInput(input);
      if (parentSignal?.aborted) throw new Error('Persona transaction request failed.');
      const controller = new AbortController();
      const abort = () => controller.abort();
      parentSignal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, timeoutMs);
      // The adapter supplies a key derived from the stable MTS verification
      // correlation. The fallback is stable for callers that replay identical
      // transaction input directly.
      const idempotencyKey = input.idempotencyKey ?? 'mts-' + createHash('sha256')
        .update('metadusk-persona-transaction-v1\\0')
        .update(input.transactionTypeId).update('\\0').update(input.referenceId).digest('hex');
      const payload = {
        data: {
          attributes: {
            'transaction-type-id': input.transactionTypeId,
            'reference-id': input.referenceId,
            fields: { ...input.fields },
          },
        },
      };
      const body = new TextEncoder().encode(JSON.stringify(payload));
      try {
        if (body.byteLength > MAX_REQUEST_BYTES) throw new Error('Persona transaction request failed.');
        const response = await transport.postWithHeaders(
          new URL(PERSONA_TRANSACTIONS_ENDPOINT),
          body,
          controller.signal,
          {
            authorization: 'Bearer ' + options.apiKey,
            'idempotency-key': idempotencyKey,
            'persona-version': '2026-09-29',
            'key-inflection': 'kebab',
          },
        );
        if (response.status < 200 || response.status >= 300) {
          try { await response.body?.cancel(); } catch { /* best effort */ }
          throw new Error('Persona transaction request failed.');
        }
        await consumeBoundedResponse(response);
      } catch {
        throw new Error('Persona transaction request failed.');
      } finally {
        clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abort);
        body.fill(0);
        clearSensitiveMemory(payload);
      }
    },
  });
}
