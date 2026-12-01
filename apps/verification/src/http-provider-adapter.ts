import { clearSensitiveMemory } from './sensitive-memory.js';
import type {
  CreateVerificationRequest,
  VerificationCheckResult,
} from './contracts.js';
import {
  createProviderHttpTransport,
  type ProviderHttpTransportOptions,
} from './provider-http-transport.js';
import type {
  ProviderAdapter,
  ProviderCapabilities,
  ProviderVerificationContext,
} from './provider-adapter.js';

export interface HttpProviderAdapterOptions extends ProviderHttpTransportOptions {
  /** Stable internal key; must match the separately approved coverage registry entry. */
  key: string;
  capabilities: ProviderCapabilities;
  /** Fully parse and validate all evidence before any outbound request. */
  validateEvidence(request: CreateVerificationRequest, signal?: AbortSignal): Promise<void>;
  /** Encode only the minimum provider-required fields. Never log or retain the result. */
  encodeRequest(
    request: CreateVerificationRequest,
    context: ProviderVerificationContext,
    signal?: AbortSignal,
  ): Uint8Array | Promise<Uint8Array>;
  /** Supply short-lived provider authentication headers; never capture/log them. */
  getHeaders?(signal?: AbortSignal): Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>;
  contentType?: string;
  /** Map the provider payload to the fixed Metadusk result vocabulary. */
  mapResponse(
    payload: unknown,
    request: CreateVerificationRequest,
    context: ProviderVerificationContext,
  ): VerificationCheckResult;
}

/**
 * Compose the hardened fixed-destination transport with provider-specific
 * codecs. This factory does not register or approve an adapter; the caller
 * must still pass it through the existing country/product approval registry.
 */
export function createHttpProviderAdapter(options: HttpProviderAdapterOptions): ProviderAdapter {
  if (!/^[a-z][a-z0-9-]{1,63}$/.test(options.key) ||
      !options.capabilities ||
      !Array.isArray(options.capabilities.countryCodes) ||
      !Array.isArray(options.capabilities.verificationKinds) ||
      options.capabilities.countryCodes.length < 1 ||
      options.capabilities.verificationKinds.length < 1 ||
      typeof options.validateEvidence !== 'function' ||
      typeof options.encodeRequest !== 'function' ||
      typeof options.mapResponse !== 'function') {
    throw new TypeError('HTTP provider adapter configuration is invalid.');
  }

  const transport = createProviderHttpTransport(options);
  const contentType = options.contentType ?? 'application/json';

  return {
    key: options.key,
    capabilities: {
      countryCodes: [...options.capabilities.countryCodes],
      verificationKinds: [...options.capabilities.verificationKinds],
    },

    async validateEvidence(request, signal): Promise<void> {
      await options.validateEvidence(request, signal);
    },

    async verify(request, context, signal): Promise<VerificationCheckResult> {
      let requestBody: Uint8Array | undefined;
      let providerPayload: unknown;
      let providerHeaders: Readonly<Record<string, string>> | undefined;
      try {
        requestBody = await options.encodeRequest(request, context, signal);
        if (signal?.aborted) throw new Error('Provider operation cancelled.');
        if (!(requestBody instanceof Uint8Array)) {
          throw new TypeError('Provider request encoding failed.');
        }
        providerHeaders = await options.getHeaders?.(signal);
        if (signal?.aborted) throw new Error('Provider operation cancelled.');
        providerPayload = await transport.post({
          body: requestBody,
          contentType,
          ...(providerHeaders ? { headers: providerHeaders } : {}),
          ...(signal ? { signal } : {}),
        });
        return options.mapResponse(providerPayload, request, context);
      } finally {
        // Clear the adapter-owned encoded request and raw response graph after
        // mapping, including when the provider or mapper rejects.
        requestBody?.fill(0);
        clearSensitiveMemory(providerHeaders);
        clearProviderPayload(providerPayload);
      }
    },
  };
}

function clearProviderPayload(value: unknown): void {
  const seen = new WeakSet<object>();
  let visited = 0;
  const clear = (current: unknown, depth: number): void => {
    if (!current || typeof current !== 'object' || depth > 32 || visited >= 10_000 || seen.has(current)) return;
    seen.add(current);
    visited += 1;
    try {
      if (ArrayBuffer.isView(current)) {
        new Uint8Array(current.buffer, current.byteOffset, current.byteLength).fill(0);
        return;
      }
      if (current instanceof ArrayBuffer) {
        new Uint8Array(current).fill(0);
        return;
      }
      if (Array.isArray(current)) {
        for (let i = 0; i < current.length && visited < 10_000; i += 1) {
          const item = current[i];
          if (typeof item === 'string') current[i] = '';
          else clear(item, depth + 1);
        }
        current.length = 0;
        return;
      }
      for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(current))) {
        if (!('value' in descriptor)) continue;
        if (typeof descriptor.value === 'string') {
          if (descriptor.writable) Reflect.set(current, key, '');
        } else {
          clear(descriptor.value, depth + 1);
        }
      }
    } catch {
      // Frozen/proxied values cannot be reliably scrubbed in a managed runtime.
    }
  };
  clear(value, 0);
}
