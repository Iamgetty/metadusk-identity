import { smileIdApiOrigin, type SmileIdConfiguration } from './smile-id-auth.js';
import { buildSmileIdV3RequestHeaders } from './smile-id-v3-auth.js';

const MAX_RESPONSE_BYTES = 16 * 1024;

export interface SmileIdV3IdStatus {
  lastChecked: string;
  lastHourSuccessRate: string;
  lastKnownStatus: 'online' | 'interruption' | 'offline';
  lastCheckSuccessRate: string;
  lastCheckStatus?: 'success' | 'failure';
}

export class SmileIdV3ServiceError extends Error {
  constructor(readonly statusCode: number) {
    super('Smile ID V3 service status could not be retrieved.');
    this.name = 'SmileIdV3ServiceError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{1,3}%$/.test(value)) return false;
  const number = Number(value.slice(0, -1));
  return number >= 0 && number <= 100;
}

async function readBoundedJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  const contentLength = response.headers.get('content-length');
  if (!response.ok ||
      !/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType) ||
      (contentLength !== null &&
        (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_RESPONSE_BYTES)) ||
      !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new SmileIdV3ServiceError(response.status);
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
        await reader.cancel().catch(() => undefined);
        throw new SmileIdV3ServiceError(response.status);
      }
      chunks.push(value);
    }
    if (total === 0) throw new SmileIdV3ServiceError(response.status);
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
    } catch {
      throw new SmileIdV3ServiceError(response.status);
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    reader.releaseLock();
  }
}

/**
 * Reads Smile ID's authenticated ID-authority availability status. This is
 * operational status only: it does not prove partner product entitlement or
 * activate an MTS country/ID-type route.
 */
export async function getSmileIdV3IdStatus(
  configuration: SmileIdConfiguration,
  token: string,
  countryCode: string,
  idType: string,
  options: { fetcher?: typeof fetch; signal?: AbortSignal } = {},
): Promise<SmileIdV3IdStatus> {
  if ((configuration.environment !== 'sandbox' && configuration.environment !== 'production') ||
      !/^[A-Z]{2}$/.test(countryCode) ||
      !/^[A-Z][A-Z0-9_-]{0,63}$/.test(idType)) {
    throw new SmileIdV3ServiceError(400);
  }

  const url = new URL('/v3/services/id_status', smileIdApiOrigin(configuration.environment));
  url.searchParams.set('country', countryCode);
  url.searchParams.set('id_type', idType);
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(10_000)])
    : AbortSignal.timeout(10_000);

  try {
    const response = await (options.fetcher ?? fetch)(url, {
      method: 'GET',
      headers: buildSmileIdV3RequestHeaders(configuration, token, { includePartnerIdHeader: false }),
      signal,
      redirect: 'error',
      cache: 'no-store',
    });
    const payload = await readBoundedJson(response);
    if (!isRecord(payload) ||
        typeof payload.last_checked !== 'string' ||
        !Number.isFinite(Date.parse(payload.last_checked)) ||
        !isRate(payload.last_hour_success_rate) ||
        !['online', 'interruption', 'offline'].includes(payload.last_known_status as string) ||
        !isRate(payload.last_check_success_rate) ||
        (payload.last_check_status !== undefined &&
          payload.last_check_status !== 'success' && payload.last_check_status !== 'failure')) {
      throw new SmileIdV3ServiceError(response.status);
    }
    return Object.freeze({
      lastChecked: payload.last_checked,
      lastHourSuccessRate: payload.last_hour_success_rate,
      lastKnownStatus: payload.last_known_status as SmileIdV3IdStatus['lastKnownStatus'],
      lastCheckSuccessRate: payload.last_check_success_rate,
      ...(payload.last_check_status === undefined
        ? {}
        : { lastCheckStatus: payload.last_check_status as 'success' | 'failure' }),
    });
  } catch (error) {
    if (error instanceof SmileIdV3ServiceError) throw error;
    throw new SmileIdV3ServiceError(0);
  }
}
