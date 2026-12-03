import { createHmac, timingSafeEqual } from 'node:crypto';
import { constants as fsConstants, fstatSync, openSync, closeSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

export type SmileIdEnvironment = 'sandbox' | 'production';

export interface SmileIdConfiguration {
  partnerId: string;
  apiKey: string;
  environment: SmileIdEnvironment;
}

const API_ORIGINS: Readonly<Record<SmileIdEnvironment, string>> = Object.freeze({
  sandbox: 'https://testapi.smileidentity.com',
  production: 'https://api.smileidentity.com',
});

function requiredSecret(value: string | undefined, name: string, maxLength: number): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > maxLength ||
      value.trim() !== value || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`${name} is missing or invalid.`);
  }
  return value;
}

/**
 * Read server-side Smile ID credentials. Sandbox is the safe default; production
 * requires an explicit environment selection. Never expose this object in API
 * responses, logs, traces, SDK payloads or public capability metadata.
 */
const MAX_CREDENTIAL_FILE_BYTES = 4096;

function readCredentialFile(path: string): { partnerId: string; apiKey: string } {
  if (!isAbsolute(path) || path.length > 4096 || path.includes(String.fromCharCode(0))) {
    throw new Error('SMILE_ID_CREDENTIALS_FILE must be an absolute path.');
  }
  let descriptor: number | undefined;
  let bytes: Buffer | undefined;
  try {
    descriptor = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const metadata = fstatSync(descriptor);
    const processUid = typeof process.getuid === 'function' ? process.getuid() : undefined;
    if (!metadata.isFile() || metadata.size < 2 || metadata.size > MAX_CREDENTIAL_FILE_BYTES ||
        (metadata.mode & 0o077) !== 0 ||
        (processUid !== undefined && metadata.uid !== processUid)) {
      throw new Error('Smile ID credential file permissions or metadata are invalid.');
    }
    bytes = readFileSync(descriptor);
    if (bytes.length < 2 || bytes.length > MAX_CREDENTIAL_FILE_BYTES) {
      throw new Error('Smile ID credential file size is invalid.');
    }
    let parsed: unknown;
    try { parsed = JSON.parse(bytes.toString('utf8')) as unknown; }
    catch { throw new Error('Smile ID credential file is not valid JSON.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Smile ID credential file schema is invalid.');
    }
    const record = parsed as Record<string, unknown>;
    if (Object.keys(record).length !== 2 ||
        Object.keys(record).some(key => key !== 'partner_id' && key !== 'api_key') ||
        typeof record.partner_id !== 'string' || typeof record.api_key !== 'string') {
      throw new Error('Smile ID credential file schema is invalid.');
    }
    return { partnerId: record.partner_id, apiKey: record.api_key };
  } finally {
    bytes?.fill(0);
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

export function loadSmileIdConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): SmileIdConfiguration | undefined {
  const filePath = env.SMILE_ID_CREDENTIALS_FILE;
  const environment = env.SMILE_ID_ENVIRONMENT ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'production') {
    throw new Error('SMILE_ID_ENVIRONMENT must be sandbox or production.');
  }

  let partnerId = env.SMILE_ID_PARTNER_ID;
  let apiKey = env.SMILE_ID_API_KEY;
  if (filePath !== undefined) {
    if (partnerId !== undefined || apiKey !== undefined) {
      throw new Error('Use either SMILE_ID_CREDENTIALS_FILE or credential environment variables, not both.');
    }
    const fileCredentials = readCredentialFile(filePath);
    partnerId = fileCredentials.partnerId;
    apiKey = fileCredentials.apiKey;
  }

  if (partnerId === undefined && apiKey === undefined) return undefined;
  if (partnerId === undefined || apiKey === undefined) {
    throw new Error('SMILE_ID_PARTNER_ID and SMILE_ID_API_KEY must be configured together.');
  }

  return Object.freeze({
    partnerId: requiredSecret(partnerId, 'SMILE_ID_PARTNER_ID', 128),
    apiKey: requiredSecret(apiKey, 'SMILE_ID_API_KEY', 512),
    environment,
  });
}

export function smileIdApiOrigin(environment: SmileIdEnvironment): string {
  return API_ORIGINS[environment];
}

/**
 * Smile ID's official server-side signature uses HMAC-SHA256 over the timestamp,
 * partner ID and the literal request purpose `sid_request`, keyed by the API key.
 * The exact timestamp returned here must be sent unchanged with the signature.
 */
export function createSmileIdSignature(
  configuration: Pick<SmileIdConfiguration, 'partnerId' | 'apiKey'>,
  timestamp: string | number = new Date().toISOString(),
): { signature: string; timestamp: string } {
  const isoTimestamp = typeof timestamp === 'number'
    ? new Date(timestamp).toISOString()
    : timestamp;
  if (typeof isoTimestamp !== 'string' || isoTimestamp.length < 1 || isoTimestamp.length > 64 ||
      !Number.isFinite(Date.parse(isoTimestamp))) {
    throw new Error('A valid Smile ID signature timestamp is required.');
  }
  const signature = createHmac('sha256', configuration.apiKey)
    .update(isoTimestamp, 'utf8')
    .update(configuration.partnerId, 'utf8')
    .update('sid_request', 'utf8')
    .digest('base64');
  return { signature, timestamp: isoTimestamp };
}

/** Constant-time comparison for a provider callback/response signature. */
export function verifySmileIdSignature(
  configuration: Pick<SmileIdConfiguration, 'partnerId' | 'apiKey'>,
  timestamp: string | number,
  receivedSignature: string,
): boolean {
  if (typeof receivedSignature !== 'string' || receivedSignature.length > 256 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(receivedSignature)) return false;
  let expected: string;
  try {
    expected = createSmileIdSignature(configuration, timestamp).signature;
  } catch {
    return false;
  }
  const left = Buffer.from(expected, 'base64');
  const right = Buffer.from(receivedSignature, 'base64');
  // timingSafeEqual throws for unequal lengths; reject those before comparing.
  if (left.length !== right.length || right.toString('base64') !== receivedSignature) return false;
  return timingSafeEqual(left, right);
}
