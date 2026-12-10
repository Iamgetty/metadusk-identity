import { createHash } from 'node:crypto';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { PinnedHttpsResolverTransport, type ResolverDnsLookup } from './pinned-https-resolver-transport.js';

const API_ORIGIN = 'https://api.withpersona.com';
const API_VERSION = '2026-09-29';
const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 256 * 1024;

export interface PersonaWorkflowRunClientOptions {
  apiKey: string;
  environment: 'sandbox';
  lookup?: ResolverDnsLookup;
  timeoutMs?: number;
}

export interface PersonaWorkflowRunFile { readonly filename: string; readonly data: string; }

export interface PersonaWorkflowRunInput {
  workflowId: string;
  /** Exact published Workflow Version selected by the operator. */
  workflowVersionId: string;
  /** Opaque, encrypted Metadusk correlation state; never a customer identifier. */
  referenceId: string;
  /** Exact API-trigger input key configured in the published Persona workflow schema. */
  correlationField: string;
  fields: Readonly<Record<string, string | PersonaWorkflowRunFile>>;
}

export interface PersonaWorkflowRunAccepted {
  workflowRunId: string;
  status: 'in_progress';
}

export interface PersonaWorkflowRunStatus {
  status: 'processing' | 'completed';
  outcome?: 'not_verified';
}

interface WorkflowRunTransport {
  getWithHeaders?(url: URL, signal: AbortSignal, extraHeaders: Readonly<Record<string, string>>): Promise<Response>;
  postWithHeaders(url: URL, body: Uint8Array, signal: AbortSignal,
    extraHeaders: Readonly<Record<string, string>>): Promise<Response>;
}

function validateOptions(options: PersonaWorkflowRunClientOptions): void {
  if (!options || options.environment !== 'sandbox' ||
      typeof options.apiKey !== 'string' || options.apiKey.length < 24 ||
      options.apiKey.length > 4096 ||
      !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(options.apiKey) ||
      (options.timeoutMs !== undefined &&
        (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 500 || options.timeoutMs > 4000))) {
    throw new TypeError('Persona Workflow Run client configuration is invalid.');
  }
}

function validateInput(input: PersonaWorkflowRunInput): void {
  if (!input || typeof input.workflowId !== 'string' ||
      !/^wfl_[A-Za-z0-9]+$/.test(input.workflowId) ||
      typeof input.workflowVersionId !== 'string' || !/^wfv_[A-Za-z0-9]+$/.test(input.workflowVersionId) ||
      typeof input.referenceId !== 'string' ||
      !/^[A-Za-z0-9_-]{40,2048}$/.test(input.referenceId) ||
      typeof input.correlationField !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(input.correlationField) ||
      !input.fields || typeof input.fields !== 'object' || Array.isArray(input.fields)) {
    throw new TypeError('Persona Workflow Run input is invalid.');
  }
  if (Object.prototype.hasOwnProperty.call(input.fields, input.correlationField)) {
    throw new TypeError('Persona Workflow Run input is invalid.');
  }
  const entries = Object.entries(input.fields);
  if (entries.length < 1 || entries.length > 32 || entries.some(([key, value]) => {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(key)) return true;
    if (typeof value === 'string') return value.length < 1 || value.length > 2048 || /[\x00-\x1f\x7f]/.test(value);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
    const file = value as unknown as Record<string, unknown>;
    if (Object.keys(file).length !== 2 || typeof file.filename !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(file.filename) ||
        typeof file.data !== 'string' ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.data)) return true;
    const decoded = Buffer.from(file.data, 'base64');
    const valid = decoded.length > 0 && decoded.length <= MAX_FILE_BYTES && decoded.toString('base64') === file.data;
    decoded.fill(0);
    return !valid;
  })) {
    throw new TypeError('Persona Workflow Run input is invalid.');
  }
}

async function readAcceptedResponse(response: Response): Promise<PersonaWorkflowRunAccepted> {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (response.status < 200 || response.status >= 300 ||
      !contentType || (contentType !== 'application/json' && !contentType.endsWith('+json')) ||
      !response.body) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Workflow Run request failed.');
  }
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_RESPONSE_BYTES) {
    try { await response.body.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Workflow Run request failed.');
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
        throw new Error('Persona Workflow Run request failed.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; chunk.fill(0); }
    try {
      const root = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
      if (!root || typeof root !== 'object' || Array.isArray(root) || !('data' in root)) throw new Error('invalid');
      const data = (root as { data?: unknown }).data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid');
      const resource = data as Record<string, unknown>;
      const attributes = resource.attributes;
      if (resource.type !== 'workflow-run' || typeof resource.id !== 'string' ||
          !/^wfr_[A-Za-z0-9]+$/.test(resource.id) ||
          !attributes || typeof attributes !== 'object' || Array.isArray(attributes) ||
          (attributes as Record<string, unknown>).status !== 'in_progress') throw new Error('invalid');
      return Object.freeze({ workflowRunId: resource.id, status: 'in_progress' });
    } catch {
      throw new Error('Persona Workflow Run request failed.');
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}

async function readBoundedBody(response: Response, maximumBytes: number): Promise<Uint8Array> {
  if (!response.body) throw new Error('Persona Workflow Run request failed.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maximumBytes) {
        part.value.fill(0);
        try { await reader.cancel(); } catch { /* best effort */ }
        throw new Error('Persona Workflow Run request failed.');
      }
      chunks.push(part.value);
    }
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; chunk.fill(0); }
    return result;
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}
/**
 * Server-only API-triggered Workflow Run client. Uses a fixed Persona origin,
 * pinned HTTPS transport, bounded payloads, no redirects or automatic retries.
 * It deliberately has no Transaction or Transaction Type ID input.
 */
export function createPersonaWorkflowRunClient(options: PersonaWorkflowRunClientOptions) {
  validateOptions(options);
  // The pinned transport allowlists complete URLs, not origins. Build it only
  // after validating the workflow ID so the exact trigger path is allowlisted.
  return Object.freeze({
    async retrieve(workflowRunId: string, parentSignal?: AbortSignal): Promise<PersonaWorkflowRunStatus> {
      if (typeof workflowRunId !== 'string' || !/^wfr_[A-Za-z0-9]+$/.test(workflowRunId) || parentSignal?.aborted) {
        throw new Error('Persona Workflow Run request failed.');
      }
      const endpoint = new URL('/api/v1/workflow-runs/' + encodeURIComponent(workflowRunId), API_ORIGIN);
      const transport = new PinnedHttpsResolverTransport(
        [endpoint.toString()], options.lookup ? { lookup: options.lookup } : {},
      );
      return createPersonaWorkflowRunClientWithTransport(options, transport).retrieve(workflowRunId, parentSignal);
    },
    async trigger(input: PersonaWorkflowRunInput, parentSignal?: AbortSignal): Promise<PersonaWorkflowRunAccepted> {
      validateInput(input);
      const endpoint = new URL('/api/v1/workflows/' + encodeURIComponent(input.workflowId) + '/trigger', API_ORIGIN);
      const transport = new PinnedHttpsResolverTransport(
        [endpoint.toString()], options.lookup ? { lookup: options.lookup } : {},
      );
      return createPersonaWorkflowRunClientWithTransport(options, transport).trigger(input, parentSignal);
    },
  });
}

/** @internal Test seam; never exposed through the package entrypoint. */
export function createPersonaWorkflowRunClientWithTransport(
  options: PersonaWorkflowRunClientOptions,
  transport: WorkflowRunTransport,
) {
  validateOptions(options);
  const timeoutMs = options.timeoutMs ?? 3500;
  return Object.freeze({
    async retrieve(workflowRunId: string, parentSignal?: AbortSignal): Promise<PersonaWorkflowRunStatus> {
      if (typeof workflowRunId !== 'string' || !/^wfr_[A-Za-z0-9]+$/.test(workflowRunId) || parentSignal?.aborted) {
        throw new Error('Persona Workflow Run request failed.');
      }
      const controller = new AbortController();
      const abort = () => controller.abort();
      parentSignal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, timeoutMs);
      const endpoint = new URL('/api/v1/workflow-runs/' + encodeURIComponent(workflowRunId), API_ORIGIN);
      try {
        if (!transport.getWithHeaders) throw new Error('Persona Workflow Run retrieval is unavailable.');
        const response = await transport.getWithHeaders(endpoint, controller.signal, {
          authorization: 'Bearer ' + options.apiKey,
          accept: 'application/vnd.api+json',
          'persona-version': API_VERSION,
          'key-inflection': 'kebab',
        });
        const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
        if (response.status < 200 || response.status >= 300 ||
            !contentType || (contentType !== 'application/json' && !contentType.endsWith('+json')) || !response.body) {
          try { await response.body?.cancel(); } catch { /* best effort */ }
          throw new Error('Persona Workflow Run request failed.');
        }
        const length = response.headers.get('content-length');
        if (length && /^\d+$/.test(length) && Number(length) > MAX_RESPONSE_BYTES) {
          try { await response.body.cancel(); } catch { /* best effort */ }
          throw new Error('Persona Workflow Run request failed.');
        }
        const bytes = await readBoundedBody(response, MAX_RESPONSE_BYTES);
        try {
          if (bytes.byteLength > MAX_RESPONSE_BYTES) throw new Error('invalid');
          const root = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
          const data = root && typeof root === 'object' && !Array.isArray(root) && 'data' in root
            ? (root as { data?: unknown }).data : undefined;
          if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid');
          const resource = data as Record<string, unknown>;
          if (resource.id !== workflowRunId || resource.type !== 'workflow-run') throw new Error('invalid');
          const attrs = resource.attributes && typeof resource.attributes === 'object' && !Array.isArray(resource.attributes)
            ? resource.attributes as Record<string, unknown> : {};
          // The documented Workflow Run resource exposes lifecycle status, not a verification decision.
          // Accept only the two lifecycle values currently covered by the provider contract.
          // Unknown or missing values are provider-contract errors, never terminal completion.
          if (attrs.status === 'in_progress') return Object.freeze({ status: 'processing' as const });
          if (attrs.status === 'completed') {
            return Object.freeze({ status: 'completed' as const, outcome: 'not_verified' as const });
          }
          throw new Error('invalid workflow lifecycle status');
        } finally { bytes.fill(0); }
      } catch {
        throw new Error('Persona Workflow Run request failed.');
      } finally {
        clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abort);
      }
    },
    async trigger(input: PersonaWorkflowRunInput, parentSignal?: AbortSignal): Promise<PersonaWorkflowRunAccepted> {
      validateInput(input);
      if (parentSignal?.aborted) throw new Error('Persona Workflow Run request failed.');
      const controller = new AbortController();
      const abort = () => controller.abort();
      parentSignal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, timeoutMs);
      const endpoint = new URL('/api/v1/workflows/' + encodeURIComponent(input.workflowId) + '/trigger', API_ORIGIN);
      const idempotencyKey = 'mts-wfr-' + createHash('sha256')
        .update('metadusk-persona-workflow-run-v1\\0')
        .update(input.workflowId).update('\\0').update(input.referenceId).digest('hex');
      const payload = { data: { attributes: { fields: { ...input.fields, [input.correlationField]: input.referenceId } } } };
      const body = new TextEncoder().encode(JSON.stringify(payload));
      try {
        if (body.byteLength > MAX_REQUEST_BYTES) throw new Error('Persona Workflow Run request failed.');
        const response = await transport.postWithHeaders(endpoint, body, controller.signal, {
          authorization: 'Bearer ' + options.apiKey,
          accept: 'application/json',
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
          'persona-version': API_VERSION,
        });
        return await readAcceptedResponse(response);
      } catch {
        throw new Error('Persona Workflow Run request failed.');
      } finally {
        clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abort);
        body.fill(0);
        clearSensitiveMemory(payload);
      }
    },
  });
}
