import { randomUUID } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import type { SmileIdConfiguration } from './smile-id-auth.js';
import { createSmileIdSignature, smileIdApiOrigin } from './smile-id-auth.js';
import { createMtsCallbackStateToken, createMtsProviderCallbackUrl } from './provider-callback-relay.js';
import { resolveTenantCallbackTarget, type TenantCallbackRegistry } from './tenant-callback-configuration.js';

const MAX_ARCHIVE_BYTES = 12 * 1024 * 1024;
const ALLOWED_UPLOAD_HOSTS = new Set([
  'smile-uploads-test.s3.us-west-2.amazonaws.com',
  'smile-uploads.s3.us-west-2.amazonaws.com',
]);

export interface SmileIdWebApiJobInput {
  /** Smile ID job type as enabled for this partner account. */
  jobType: number;
  /** MTS-owned HTTPS callback endpoint. Never point upstream callbacks at a customer endpoint. */
  mtsCallbackUrl: string;
  /** Exact hostnames controlled and allowlisted by MTS operations. */
  allowedMtsCallbackHosts: readonly string[];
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

const MAX_PROVIDER_RESPONSE_BYTES = 64 * 1024;

async function readBoundedJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  const declaredLength = response.headers.get('content-length');
  if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType) ||
      (declaredLength !== null &&
        (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_PROVIDER_RESPONSE_BYTES)) ||
      !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new SmileIdWebApiError();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PROVIDER_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new SmileIdWebApiError();
      }
      chunks.push(value);
    }
    const payload = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size);
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
    } finally {
      payload.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    reader.releaseLock();
  }
}

/**
 * Starts an internal upstream verification job and returns its short-lived upload URL.
 * The callback destination must be an MTS-owned endpoint; customer callback URLs
 * must never be supplied here. No job state is persisted.
 */
export async function prepareSmileIdWebApiJob(
  configuration: SmileIdConfiguration,
  input: SmileIdWebApiJobInput,
  options: { fetcher?: typeof fetch; signal?: AbortSignal; now?: () => Date } = {},
): Promise<SmileIdPreparedJob> {
  if ((input.jobType !== 2 && input.jobType !== 4) ||
      (input.jobType === 2 && input.userReference === undefined) ||
      !boundedText(input.mtsCallbackUrl, 2048) ||
      !Array.isArray(input.allowedMtsCallbackHosts) || input.allowedMtsCallbackHosts.length < 1 ||
      input.allowedMtsCallbackHosts.length > 20 ||
      input.allowedMtsCallbackHosts.some(host => typeof host !== 'string' ||
        !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) ||
      !boundedText(input.correlationId, 128) ||
      (input.userReference !== undefined && !boundedText(input.userReference, 128))) {
    throw new SmileIdWebApiError();
  }

  let callback: URL;
  try { callback = new URL(input.mtsCallbackUrl); } catch { throw new SmileIdWebApiError(); }
  if (callback.protocol !== 'https:' || callback.port !== '' || callback.username || callback.password ||
      callback.search || callback.hash || !input.allowedMtsCallbackHosts.includes(callback.hostname.toLowerCase())) {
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
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new SmileIdWebApiError();
    }
    const result: unknown = await readBoundedJson(response);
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
    await response.body?.cancel().catch(() => undefined);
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

const MAX_IMAGE_PIXELS = 16_000_000;
const MAX_DECODED_IMAGE_BYTES = 64 * 1024 * 1024;

function validPng(data: Buffer): boolean {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (data.length < 45 || !data.subarray(0, 8).equals(signature)) return false;
  let offset = 8, width = 0, height = 0, channels = 0, colorType = -1;
  let sawHeader = false, sawPalette = false, sawImageData = false, imageDataEnded = false, sawEnd = false;
  const imageParts: Buffer[] = [];
  try {
    while (offset + 12 <= data.length) {
      const length = data.readUInt32BE(offset);
      if (length > MAX_IMAGE_BYTES || offset + 12 + length > data.length) return false;
      const type = data.toString('ascii', offset + 4, offset + 8);
      if (!/^[A-Za-z]{4}$/.test(type) || type[2] !== type[2]!.toUpperCase()) return false;
      const chunkData = data.subarray(offset + 8, offset + 8 + length);
      if (data.readUInt32BE(offset + 8 + length) !== crc32(data.subarray(offset + 4, offset + 8 + length))) return false;
      if (!sawHeader && type !== 'IHDR') return false;
      if (type === 'IHDR') {
        if (sawHeader || length !== 13) return false;
        width = chunkData.readUInt32BE(0); height = chunkData.readUInt32BE(4);
        const depth = chunkData[8]!, color = chunkData[9]!;
        if (!width || !height || width > 8192 || height > 8192 || width * height > MAX_IMAGE_PIXELS ||
            depth !== 8 || ![0, 2, 3, 4, 6].includes(color) ||
            chunkData[10] !== 0 || chunkData[11] !== 0 || chunkData[12] !== 0) return false;
        channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[color]!;
        colorType = color;
        sawHeader = true;
      } else if (type === 'PLTE') {
        // PNG forbids palettes for grayscale images; indexed images require one.
        if (sawPalette || sawImageData || ![2, 3, 6].includes(colorType) ||
            length === 0 || length > 768 || length % 3 !== 0 ||
            (colorType === 3 && length / 3 > 256)) return false;
        sawPalette = true;
      } else if (type === 'IDAT') {
        if (imageDataEnded || !length) return false;
        sawImageData = true;
        imageParts.push(Buffer.from(chunkData));
      } else if (type === 'IEND') {
        if (length !== 0 || !sawImageData || offset + 12 !== data.length) return false;
        sawEnd = true; offset += 12; break;
      } else {
        if (sawImageData) imageDataEnded = true;
        if (type[0] === type[0]!.toUpperCase()) return false;
      }
      if (type !== 'IDAT' && sawImageData) imageDataEnded = true;
      offset += 12 + length;
    }
    if (!sawHeader || !sawImageData || !sawEnd || offset !== data.length) return false;
    if (colorType === 3 && !sawPalette) return false;
    const rowBytes = width * channels;
    const expectedBytes = (rowBytes + 1) * height;
    if (expectedBytes > MAX_DECODED_IMAGE_BYTES) return false;
    const decoded = inflateSync(Buffer.concat(imageParts), { maxOutputLength: expectedBytes });
    try {
      if (decoded.length !== expectedBytes) return false;
      for (let row = 0; row < height; row += 1) if (decoded[row * (rowBytes + 1)]! > 4) return false;
      return true;
    } finally { decoded.fill(0); }
  } catch { return false; }
  finally { for (const part of imageParts) part.fill(0); }
}

function validJpeg(data: Buffer): boolean {
  if (data.length < 16 || data[0] !== 0xff || data[1] !== 0xd8) return false;
  let offset = 2, sawFrame = false, sawScan = false, sawQuantization = false, sawHuffman = false;
  while (offset < data.length) {
    if (data[offset] !== 0xff) return false;
    while (offset < data.length && data[offset] === 0xff) offset += 1;
    if (offset >= data.length) return false;
    const marker = data[offset++]!;
    if (marker === 0xd9) return sawFrame && sawScan && sawQuantization && sawHuffman && offset === data.length;
    if (marker === 0xd8 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) return false;
    if (offset + 2 > data.length) return false;
    const length = data.readUInt16BE(offset);
    if (length < 2 || offset + length > data.length) return false;
    const start = offset + 2, end = offset + length;
    if (marker === 0xdb) sawQuantization = true;
    if (marker === 0xc4) sawHuffman = true;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (sawFrame || length < 8) return false;
      const precision = data[start]!, height = data.readUInt16BE(start + 1), width = data.readUInt16BE(start + 3);
      const components = data[start + 5]!;
      if (precision !== 8 || !width || !height || width > 8192 || height > 8192 ||
          width * height > MAX_IMAGE_PIXELS || ![1, 3, 4].includes(components) ||
          length !== 8 + components * 3) return false;
      sawFrame = true;
    }
    if (marker === 0xda) {
      if (!sawFrame || length < 6) return false;
      sawScan = true; offset = end;
      while (offset < data.length) {
        if (data[offset] !== 0xff) { offset += 1; continue; }
        let next = offset + 1;
        while (next < data.length && data[next] === 0xff) next += 1;
        if (next >= data.length) return false;
        const following = data[next]!;
        if (following === 0x00 || (following >= 0xd0 && following <= 0xd7)) { offset = next + 1; continue; }
        break;
      }
      continue;
    }
    offset = end;
  }
  return false;
}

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
  const jpeg = decoded[0] === 0xff && decoded[1] === 0xd8 && validJpeg(decoded);
  const png = decoded[0] === 0x89 && validPng(decoded);
  if (!jpeg && !png) {
    decoded.fill(0);
    throw new SmileIdWebApiError();
  }
  return decoded;
}

/** Fully decodes and validates every image without retaining the decoded buffers. */
export function validateSmileIdEvidenceImages(images: readonly SmileIdEvidenceImage[]): void {
  if (!Array.isArray(images) || images.length < 1 || images.length > MAX_IMAGE_COUNT) {
    throw new SmileIdWebApiError();
  }
  const decoded: Buffer[] = [];
  try {
    for (const item of images) {
      if (!item || (item.imageTypeId !== 0 && item.imageTypeId !== 2)) throw new SmileIdWebApiError();
      decoded.push(decodeEvidenceImage(item.imageBase64));
    }
  } catch (error) {
    if (error instanceof SmileIdWebApiError) throw error;
    throw new SmileIdWebApiError();
  } finally {
    for (const image of decoded) image.fill(0);
  }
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
 * Complete the non-persistent internal upload handoff. Upstream callbacks must target
 * an MTS-owned receiver; this function returns internal adapter references only.
 * The ZIP buffer is zeroed on both success and failure after the PUT settles.
 */
export interface SmileIdCustomerCallbackJobInput {
  jobType: number;
  mtsCallbackBaseUrl: string;
  allowedMtsCallbackHosts: readonly string[];
  /** Tenant identity copied from the validated authorization context. */
  tenantId: string;
  /** Registry injected by trusted runtime composition, never parsed from request input. */
  tenantCallbackRegistry: TenantCallbackRegistry;
  correlationId: string;
  callbackExpiresAt: number;
  userReference?: string;
}

/**
 * Creates an encrypted callback state and submits an upstream job whose callback
 * points only to MTS. Customer destination and signing secret remain encrypted
 * inside the short-lived state token; this function returns internal refs only.
 */
export async function submitSmileIdWebApiJobWithCustomerCallback(
  configuration: SmileIdConfiguration,
  callbackStateKey: Uint8Array,
  input: SmileIdCustomerCallbackJobInput,
  images: readonly SmileIdEvidenceImage[],
  options: { fetcher?: typeof fetch; signal?: AbortSignal; now?: () => Date } = {},
): Promise<SmileIdPreparedJob> {
  if (typeof input.tenantId !== 'string' || input.tenantId.length < 1 || input.tenantId.length > 128 ||
      typeof input.correlationId !== 'string' || input.correlationId.length < 1 || input.correlationId.length > 128 ||
      /[\u0000-\u001f\u007f]/.test(input.correlationId)) {
    throw new SmileIdWebApiError();
  }
  const tenantCallback = (() => {
    try { return resolveTenantCallbackTarget(input.tenantCallbackRegistry, input.tenantId); }
    catch { throw new SmileIdWebApiError(); }
  })();
  const now = options.now?.().getTime() ?? Date.now();
  const stateToken = createMtsCallbackStateToken(callbackStateKey, {
    callbackUrl: tenantCallback.callbackUrl,
    callbackSecret: tenantCallback.callbackSecret,
    correlationId: input.correlationId,
    allowedCustomerCallbackHosts: tenantCallback.allowedHosts,
    expiresAt: input.callbackExpiresAt,
  }, now);
  const mtsCallbackUrl = createMtsProviderCallbackUrl(
    input.mtsCallbackBaseUrl,
    stateToken,
    input.allowedMtsCallbackHosts,
  );
  return submitSmileIdWebApiJob(configuration, {
    jobType: input.jobType,
    mtsCallbackUrl,
    allowedMtsCallbackHosts: input.allowedMtsCallbackHosts,
    correlationId: input.correlationId,
    ...(input.userReference === undefined ? {} : { userReference: input.userReference }),
  }, images, options);
}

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
