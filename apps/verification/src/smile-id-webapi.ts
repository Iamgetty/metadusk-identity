import { randomUUID } from 'node:crypto';
import type { SmileIdConfiguration } from './smile-id-auth.js';
import { createSmileIdSignature, smileIdApiOrigin } from './smile-id-auth.js';

const MAX_ARCHIVE_BYTES = 12 * 1024 * 1024;
const ALLOWED_UPLOAD_HOSTS = new Set([
  'smile-uploads-test.s3.us-west-2.amazonaws.com',
  'smile-uploads.s3.us-west-2.amazonaws.com',
]);

export interface SmileIdWebApiJobInput {
  /** Smile ID job type as enabled for this partner account. */
  jobType: number;
  /** Customer-owned HTTPS callback endpoint. MTS does not retain callback results. */
  callbackUrl: string;
  /** Stable opaque customer correlation key; never place identity data here. */
  correlationId: string;
  /** Optional opaque user reference. */
  userReference?: string;
}

export interface SmileIdPreparedJob {
  provider: 'smile-id';
  jobId: string;
  userId: string;
  smileJobId: string;
  uploadUrl: string;
  expiresAt?: string;
}

export class SmileIdWebApiError extends Error {
  constructor() {
    super('Smile ID could not prepare or accept the verification upload.');
    this.name = 'SmileIdWebApiError';
  }
}

function boundedText(value: string, max: number): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value.trim() === value && !/[\\u0000-\\u001f\\u007f]/.test(value);
}

function trustedUploadUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ALLOWED_UPLOAD_HOSTS.has(url.hostname) &&
      !url.username && !url.password && !url.hash;
  } catch {
    return false;
  }
}

/**
 * Starts a Smile ID Web API job and returns its short-lived signed upload URL.
 * Job-type availability is controlled by Smile ID partner activation; callers
 * must only pass job types enabled for their account. No job state is persisted.
 */
export async function prepareSmileIdWebApiJob(
  configuration: SmileIdConfiguration,
  input: SmileIdWebApiJobInput,
  options: { fetcher?: typeof fetch; signal?: AbortSignal; now?: () => Date } = {},
): Promise<SmileIdPreparedJob> {
  if (!Number.isSafeInteger(input.jobType) || input.jobType < 1 || input.jobType > 99 ||
      !boundedText(input.callbackUrl, 2048) ||
      !boundedText(input.correlationId, 128) ||
      (input.userReference !== undefined && !boundedText(input.userReference, 128))) {
    throw new SmileIdWebApiError();
  }

  let callback: URL;
  try { callback = new URL(input.callbackUrl); } catch { throw new SmileIdWebApiError(); }
  if (callback.protocol !== 'https:' || callback.username || callback.password ||
      callback.hash || callback.hostname === 'localhost' ||
      callback.hostname.endsWith('.localhost') || callback.hostname === '127.0.0.1' ||
      callback.hostname === '::1') throw new SmileIdWebApiError();

  const now = options.now ?? (() => new Date());
  const timestamp = now().toISOString();
  const signature = createSmileIdSignature(configuration, timestamp);
  const jobId: string = randomUUID();
  const userId: string = input.userReference ?? randomUUID();
  const payload = {
    source_sdk: 'rest_api',
    source_sdk_version: '1.0.0',
    smile_client_id: configuration.partnerId,
    signature: signature.signature,
    timestamp: signature.timestamp,
    partner_params: {
      job_type: input.jobType,
      job_id: jobId,
      user_id: userId,
      customer_correlation_id: input.correlationId,
    },
    callback_url: callback.toString(),
  };

  try {
    const response = await (options.fetcher ?? fetch)(
      `${smileIdApiOrigin(configuration.environment)}/v1/upload`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: options.signal
          ? AbortSignal.any([options.signal, AbortSignal.timeout(20_000)])
          : AbortSignal.timeout(20_000),
        redirect: 'error',
        cache: 'no-store',
      },
    );
    if (!response.ok) throw new SmileIdWebApiError();
    const result: unknown = await response.json();
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new SmileIdWebApiError();
    const data = result as Record<string, unknown>;
    if (!trustedUploadUrl(data.upload_url) ||
        typeof data.smile_job_id !== 'string' ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(data.smile_job_id) ||
        (data.code !== undefined && data.code !== '2202')) throw new SmileIdWebApiError();
    return {
      provider: 'smile-id',
      jobId,
      userId,
      smileJobId: data.smile_job_id,
      uploadUrl: data.upload_url,
    };
  } catch {
    throw new SmileIdWebApiError();
  } finally {
    // Request payload includes only opaque references and is not retained.
    payload.partner_params.customer_correlation_id = '';
    payload.partner_params.job_id = '';
    payload.partner_params.user_id = '';
  }
}

/**
 * Uploads a caller-built Smile ID ZIP archive to the provider's presigned URL.
 * The archive must be assembled in memory by the caller and cleared by it after
 * this call. Redirects are disabled to prevent signed-URL credential leakage.
 */
export async function uploadSmileIdJobArchive(
  uploadUrl: string,
  archive: Uint8Array,
  options: { fetcher?: typeof fetch; signal?: AbortSignal } = {},
): Promise<void> {
  if (!trustedUploadUrl(uploadUrl) || !(archive instanceof Uint8Array) ||
      archive.byteLength < 22 || archive.byteLength > MAX_ARCHIVE_BYTES ||
      archive[0] !== 0x50 || archive[1] !== 0x4b) {
    throw new SmileIdWebApiError();
  }
  try {
    const response = await (options.fetcher ?? fetch)(uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': 'application/zip' },
      body: archive as BodyInit,
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) throw new SmileIdWebApiError();
  } catch {
    throw new SmileIdWebApiError();
  }
}
