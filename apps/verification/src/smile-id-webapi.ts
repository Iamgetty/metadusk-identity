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
  /** Exact hostnames approved by the customer during integration configuration. */
  allowedCallbackHosts: readonly string[];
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
    value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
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
  if ((input.jobType !== 2 && input.jobType !== 4) ||
      (input.jobType === 2 && input.userReference === undefined) ||
      !boundedText(input.callbackUrl, 2048) ||
      !Array.isArray(input.allowedCallbackHosts) || input.allowedCallbackHosts.length < 1 ||
      input.allowedCallbackHosts.length > 20 ||
      input.allowedCallbackHosts.some(host => typeof host !== 'string' ||
        !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) ||
      !boundedText(input.correlationId, 128) ||
      (input.userReference !== undefined && !boundedText(input.userReference, 128))) {
    throw new SmileIdWebApiError();
  }

  let callback: URL;
  try { callback = new URL(input.callbackUrl); } catch { throw new SmileIdWebApiError(); }
  if (callback.protocol !== 'https:' || callback.port !== '' || callback.username || callback.password ||
      callback.search || callback.hash || !input.allowedCallbackHosts.includes(callback.hostname.toLowerCase())) {
    throw new SmileIdWebApiError();
  }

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


export interface SmileIdEvidenceImage {
  /** Smile ID image type identifier configured for the selected product. */
  imageTypeId: 0 | 2;
  /** Canonical base64-encoded JPEG or PNG image. */
  imageBase64: string;
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_COUNT = 8;

function decodeEvidenceImage(value: string): Buffer {
  if (typeof value !== 'string' || value.length < 4 ||
      value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 || value.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new SmileIdWebApiError();
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length < 8 || decoded.length > MAX_IMAGE_BYTES ||
      decoded.toString('base64') !== value) {
    decoded.fill(0);
    throw new SmileIdWebApiError();
  }
  const jpeg = decoded[0] === 0xff && decoded[1] === 0xd8 && decoded[2] === 0xff;
  const png = decoded.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!jpeg && !png) {
    decoded.fill(0);
    throw new SmileIdWebApiError();
  }
  return decoded;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStoredFiles(files: readonly { name: string; data: Buffer }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const checksum = crc32(file.data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    localParts.push(local, file.data);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(file.data.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    offset += local.length + file.data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  const archive = Buffer.concat([...localParts, centralDirectory, end]);
  if (archive.length > MAX_ARCHIVE_BYTES) {
    archive.fill(0);
    throw new SmileIdWebApiError();
  }
  return archive;
}

/**
 * Build Smile ID's documented root-level info.json ZIP package. Image files
 * are stored as fixed, generated filenames; caller-owned base64 and returned
 * archive buffers must be cleared by the caller when no longer needed.
 */
export function buildSmileIdEvidenceArchive(images: readonly SmileIdEvidenceImage[]): Uint8Array {
  if (!Array.isArray(images) || images.length < 1 || images.length > MAX_IMAGE_COUNT) {
    throw new SmileIdWebApiError();
  }
  const decoded: Buffer[] = [];
  let totalImageBytes = 0;
  try {
    const metadataImages = images.map((item, index) => {
      if (!item || (item.imageTypeId !== 0 && item.imageTypeId !== 2)) {
        throw new SmileIdWebApiError();
      }
      const data = decodeEvidenceImage(item.imageBase64);
      totalImageBytes += data.length;
      if (totalImageBytes > MAX_ARCHIVE_BYTES - 1024) {
        data.fill(0);
        throw new SmileIdWebApiError();
      }
      decoded.push(data);
      const extension = data[0] === 0xff ? 'jpg' : 'png';
      return {
        image_type_id: item.imageTypeId,
        image: '',
        file_name: 'image-' + index + '.' + extension,
      };
    });
    const info = Buffer.from(JSON.stringify({
      package_information: { apiVersion: { buildNumber: 0, majorVersion: 2, minorVersion: 0 } },
      images: metadataImages,
    }), 'utf8');
    const files = [
      { name: 'info.json', data: info },
      ...decoded.map((data, index) => ({
        name: 'image-' + index + '.' + (data[0] === 0xff ? 'jpg' : 'png'),
        data,
      })),
    ];
    try {
      return zipStoredFiles(files);
    } finally {
      info.fill(0);
    }
  } catch (error) {
    if (error instanceof SmileIdWebApiError) throw error;
    throw new SmileIdWebApiError();
  } finally {
    for (const image of decoded) image.fill(0);
  }
}


/**
 * Complete the non-persistent Smile ID upload handoff. The customer callback
 * remains customer-owned; this function returns only opaque provider/job refs.
 * The ZIP buffer is zeroed on both success and failure after the PUT settles.
 */
export async function submitSmileIdWebApiJob(
  configuration: SmileIdConfiguration,
  input: SmileIdWebApiJobInput,
  images: readonly SmileIdEvidenceImage[],
  options: { fetcher?: typeof fetch; signal?: AbortSignal; now?: () => Date } = {},
): Promise<SmileIdPreparedJob> {
  const prepared = await prepareSmileIdWebApiJob(configuration, input, options);
  const archive = buildSmileIdEvidenceArchive(images);
  try {
    await uploadSmileIdJobArchive(prepared.uploadUrl, archive, options);
    return prepared;
  } finally {
    archive.fill(0);
  }
}
