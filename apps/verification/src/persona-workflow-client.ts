import { createHash } from 'node:crypto';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { PinnedHttpsResolverTransport, type ResolverDnsLookup } from './pinned-https-resolver-transport.js';

const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 256 * 1024;
const API_VERSION = '2026-09-29';

export interface PersonaWorkflowClientOptions {
  apiKey: string;
  workflowId: string;
  environment: 'sandbox';
  lookup?: ResolverDnsLookup;
  timeoutMs?: number;
}

export interface PersonaWorkflowFile { readonly filename: string; readonly data: string; }
export type PersonaWorkflowField = string | number | boolean | PersonaWorkflowFile;
export interface PersonaWorkflowInput {
  /** Stable, opaque MTS correlation value; used only to derive idempotency. */
  referenceId: string;
  /** Exact keys configured in the Persona Workflow API trigger schema. */
  fields: Readonly<Record<string, PersonaWorkflowField>>;
}
export interface PersonaWorkflowRunCreated {
  workflowRunId: string;
  status: string;
}
interface PersonaWorkflowTransport {
  postWithHeaders(url: URL, body: Uint8Array, signal: AbortSignal,
    extraHeaders: Readonly<Record<string, string>>): Promise<Response>;
}

function validateOptions(options: PersonaWorkflowClientOptions): void {
  if (!options || options.environment !== 'sandbox' ||
      typeof options.apiKey !== 'string' || options.apiKey.length < 24 ||
      options.apiKey.length > 4096 || !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(options.apiKey) ||
      typeof options.workflowId !== 'string' || !/^wfl_[A-Za-z0-9]+$/.test(options.workflowId) ||
      (options.timeoutMs !== undefined &&
        (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 500 || options.timeoutMs > 5000))) {
    throw new TypeError('Persona sandbox Workflow configuration is invalid.');
  }
}
function validateInput(input: PersonaWorkflowInput): void {
  if (!input || typeof input.referenceId !== 'string' || input.referenceId.length < 1 ||
      input.referenceId.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(input.referenceId) ||
      !input.fields || typeof input.fields !== 'object' || Array.isArray(input.fields)) {
    throw new TypeError('Persona Workflow input is invalid.');
  }
  const entries = Object.entries(input.fields);
  if (entries.length < 1 || entries.length > 64 || entries.some(([key, value]) => {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(key)) return true;
    if (typeof value === 'string') return value.length > 2048 || /[\\u0000-\\u001f\\u007f]/.test(value);
    if (typeof value === 'number') return !Number.isFinite(value);
    if (typeof value === 'boolean') return false;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
    const file = value as Record<string, unknown>;
    if (Object.keys(file).length !== 2 || typeof file.filename !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(file.filename) ||
        typeof file.data !== 'string' ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.data)) return true;
    const decoded = Buffer.from(file.data, 'base64');
    const valid = decoded.length > 0 && decoded.length <= MAX_FILE_BYTES && decoded.toString('base64') === file.data;
    decoded.fill(0);
    return !valid;
  })) {
    throw new TypeError('Persona Workflow input is invalid.');
  }
}
async function readCreatedWorkflowRun(response: Response): Promise<PersonaWorkflowRunCreated> {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (response.status < 200 || response.status >= 300 ||
      !contentType || (contentType !== 'application/json' && !contentType.endsWith('+json')) || !response.body) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Workflow request failed.');
  }
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_RESPONSE_BYTES) {
    try { await response.body.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Workflow request failed.');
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
        throw new Error('Persona Workflow request failed.');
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
      if (resource.type !== 'workflow-run' || typeof resource.id !== 'string' ||
          !/^wfr_[A-Za-z0-9]+$/.test(resource.id) ||
          !attributes || typeof attributes !== 'object' || Array.isArray(attributes)) throw new Error('invalid');
      const status = (attributes as Record<string, unknown>).status;
      if (typeof status !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(status)) throw new Error('invalid');
      return Object.freeze({ workflowRunId: resource.id, status });
    } catch { throw new Error('Persona Workflow request failed.'); }
    finally { bytes.fill(0); }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}

/** Server-only API-triggered Workflow client; supports Persona file values for custom-UI evidence. */
export function createPersonaWorkflowClient(options: PersonaWorkflowClientOptions) {
  validateOptions(options);
  const endpoint = new URL(`https://api.withpersona.com/api/v1/workflows/${options.workflowId}/trigger`);
  const transport = new PinnedHttpsResolverTransport(
    [endpoint.toString()], options.lookup ? { lookup: options.lookup } : {},
  );
  return createPersonaWorkflowClientWithTransport(options, transport);
}

/** @internal Test seam; never exported from the public package entrypoint. */
export function createPersonaWorkflowClientWithTransport(
  options: PersonaWorkflowClientOptions, transport: PersonaWorkflowTransport,
) {
  validateOptions(options);
  return Object.freeze({
    async trigger(input: PersonaWorkflowInput, parentSignal?: AbortSignal): Promise<PersonaWorkflowRunCreated> {
      validateInput(input);
      if (parentSignal?.aborted) throw new Error('Persona Workflow request failed.');
      const controller = new AbortController();
      const abort = () => controller.abort();
      parentSignal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, options.timeoutMs ?? 4000);
      const idempotencyKey = 'mts-' + createHash('sha256')
        .update('metadusk-persona-workflow-v1\\0').update(options.workflowId)
        .update('\\0').update(input.referenceId).digest('hex');
      const payload = { data: { attributes: { fields: { ...input.fields } } } };
      const body = new TextEncoder().encode(JSON.stringify(payload));
      try {
        if (body.byteLength > MAX_REQUEST_BYTES) throw new Error('Persona Workflow request failed.');
        const response = await transport.postWithHeaders(
          new URL(`https://api.withpersona.com/api/v1/workflows/${options.workflowId}/trigger`),
          body, controller.signal, {
            authorization: 'Bearer ' + options.apiKey,
            'idempotency-key': idempotencyKey,
            'persona-version': API_VERSION,
            'key-inflection': 'kebab',
          },
        );
        return await readCreatedWorkflowRun(response);
      } catch { throw new Error('Persona Workflow request failed.'); }
      finally {
        clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abort);
        body.fill(0);
        clearSensitiveMemory(payload);
      }
    },
  });
}
