import { PinnedHttpsResolverTransport, type ResolverDnsLookup } from './pinned-https-resolver-transport.js';

const API_ORIGIN = 'https://api.withpersona.com';
const API_VERSION = '2026-09-29';
const MAX_RESPONSE_BYTES = 256 * 1024;

export interface PersonaWorkflowVersionClientOptions {
  apiKey: string;
  environment: 'sandbox';
  lookup?: ResolverDnsLookup;
  timeoutMs?: number;
}

export interface PersonaWorkflowVersion {
  id: string;
  status: 'draft' | 'published';
  triggerType: string;
  live: boolean;
  inputs: readonly { name: string; type: string; required: boolean }[];
  outputs: readonly { name: string }[];
}

interface WorkflowVersionTransport {
  getWithHeaders(url: URL, signal: AbortSignal,
    headers: Readonly<Record<string, string>>): Promise<Response>;
}

function validateOptions(options: PersonaWorkflowVersionClientOptions): void {
  if (!options || options.environment !== 'sandbox' ||
      typeof options.apiKey !== 'string' || options.apiKey.length < 24 ||
      options.apiKey.length > 4096 || !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(options.apiKey) ||
      (options.timeoutMs !== undefined &&
        (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 500 || options.timeoutMs > 4000))) {
    throw new TypeError('Persona Workflow Version client configuration is invalid.');
  }
}

function parseVersions(value: unknown, workflowId: string): readonly PersonaWorkflowVersion[] {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('data' in value)) {
    throw new Error('invalid');
  }
  const root = value as { data?: unknown; links?: unknown };
  const data = root.data;
  if (!Array.isArray(data) || data.length > 100 ||
      (root.links !== undefined && (!root.links || typeof root.links !== 'object' ||
        Array.isArray(root.links) || !('next' in root.links) ||
        ((root.links as Record<string, unknown>).next !== null &&
         (root.links as Record<string, unknown>).next !== undefined))) {
    // Do not silently return a partial schema inventory. Cursor pagination
    // must be handled explicitly before a multi-page workflow can be trusted.
    throw new Error('invalid');
  }
  const versions = data.map((raw): PersonaWorkflowVersion => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid');
    const resource = raw as Record<string, unknown>;
    const attributes = resource.attributes;
    const relationships = resource.relationships;
    if (resource.type !== 'workflow-version' || typeof resource.id !== 'string' ||
        !/^wfv_[A-Za-z0-9]+$/.test(resource.id) ||
        !attributes || typeof attributes !== 'object' || Array.isArray(attributes) ||
        !relationships || typeof relationships !== 'object' || Array.isArray(relationships)) throw new Error('invalid');
    const attrs = attributes as Record<string, unknown>;
    const rels = relationships as Record<string, unknown>;
    const workflow = rels.workflow;
    if (!workflow || typeof workflow !== 'object' || Array.isArray(workflow) ||
        !('data' in workflow) || !(workflow as {data?: unknown}).data ||
        typeof (workflow as {data: Record<string, unknown>}).data !== 'object' ||
        ((workflow as {data: Record<string, unknown>}).data).id !== workflowId ||
        ((workflow as {data: Record<string, unknown>}).data).type !== 'workflow') throw new Error('invalid');
    if ((attrs.status !== 'draft' && attrs.status !== 'published') ||
        typeof attrs['trigger-type'] !== 'string' || attrs['trigger-type'].length < 1 ||
        typeof attrs.live !== 'boolean' || !Array.isArray(attrs.inputs) || attrs.inputs.length > 128 ||
        !Array.isArray(attrs.outputs) || attrs.outputs.length > 128) throw new Error('invalid');
    const inputNames = new Set<string>();
    const inputs = attrs.inputs.map((item: unknown) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('invalid');
      const field = item as Record<string, unknown>;
      if (typeof field.name !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(field.name) ||
          inputNames.has(field.name) || typeof field.type !== 'string' || field.type.length < 1 ||
          field.type.length > 64 || typeof field.required !== 'boolean') throw new Error('invalid');
      inputNames.add(field.name);
      return Object.freeze({ name: field.name, type: field.type, required: field.required });
    });
    const outputNames = new Set<string>();
    const outputs = attrs.outputs.map((item: unknown) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('invalid');
      const field = item as Record<string, unknown>;
      if (typeof field.name !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(field.name) ||
          outputNames.has(field.name)) throw new Error('invalid');
      outputNames.add(field.name);
      return Object.freeze({ name: field.name });
    });
    return Object.freeze({
      id: resource.id,
      status: attrs.status,
      triggerType: attrs['trigger-type'],
      live: attrs.live,
      inputs: Object.freeze(inputs),
      outputs: Object.freeze(outputs),
    });
  });
  return Object.freeze(versions);
}

async function readVersions(response: Response, workflowId: string): Promise<readonly PersonaWorkflowVersion[]> {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (response.status < 200 || response.status >= 300 ||
      !contentType || (contentType !== 'application/json' && !contentType.endsWith('+json')) || !response.body) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Workflow Version request failed.');
  }
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_RESPONSE_BYTES) {
    try { await response.body.cancel(); } catch { /* best effort */ }
    throw new Error('Persona Workflow Version request failed.');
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
        throw new Error('Persona Workflow Version request failed.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; chunk.fill(0); }
    try {
      return parseVersions(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown, workflowId);
    } catch {
      throw new Error('Persona Workflow Version request failed.');
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    try { reader.releaseLock(); } catch { /* best effort */ }
  }
}

/** Read-only, sandbox-only inspection of published and draft Workflow Versions. */
export function createPersonaWorkflowVersionClient(options: PersonaWorkflowVersionClientOptions) {
  validateOptions(options);
  return Object.freeze({
    async list(workflowId: string, parentSignal?: AbortSignal): Promise<readonly PersonaWorkflowVersion[]> {
      if (typeof workflowId !== 'string' || !/^wfl_[A-Za-z0-9]+$/.test(workflowId) || parentSignal?.aborted) {
        throw new Error('Persona Workflow Version request failed.');
      }
      const endpoint = new URL('/api/v1/workflow-versions', API_ORIGIN);
      endpoint.searchParams.set('filter[workflow-id]', workflowId);
      const transport = new PinnedHttpsResolverTransport(
        [endpoint.toString()], options.lookup ? { lookup: options.lookup } : {},
      );
      return createPersonaWorkflowVersionClientWithTransport(options, transport).list(workflowId, parentSignal);
    },
  });
}

/** @internal Test seam; never exposed through the public package entrypoint. */
export function createPersonaWorkflowVersionClientWithTransport(
  options: PersonaWorkflowVersionClientOptions,
  transport: WorkflowVersionTransport,
) {
  validateOptions(options);
  return Object.freeze({
    async list(workflowId: string, parentSignal?: AbortSignal): Promise<readonly PersonaWorkflowVersion[]> {
      if (typeof workflowId !== 'string' || !/^wfl_[A-Za-z0-9]+$/.test(workflowId) || parentSignal?.aborted) {
        throw new Error('Persona Workflow Version request failed.');
      }
      const endpoint = new URL('/api/v1/workflow-versions', API_ORIGIN);
      endpoint.searchParams.set('filter[workflow-id]', workflowId);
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
        return await readVersions(response, workflowId);
      } catch {
        throw new Error('Persona Workflow Version request failed.');
      } finally {
        clearTimeout(timeout);
        parentSignal?.removeEventListener('abort', abort);
      }
    },
  });
}
