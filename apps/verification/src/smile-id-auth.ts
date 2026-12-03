import { createHmac } from 'node:crypto';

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
export function loadSmileIdConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): SmileIdConfiguration | undefined {
  const partnerId = env.SMILE_ID_PARTNER_ID;
  const apiKey = env.SMILE_ID_API_KEY;
  const environment = env.SMILE_ID_ENVIRONMENT ?? 'sandbox';

  if (partnerId === undefined && apiKey === undefined) return undefined;
  if (partnerId === undefined || apiKey === undefined) {
    throw new Error('SMILE_ID_PARTNER_ID and SMILE_ID_API_KEY must be configured together.');
  }
  if (environment !== 'sandbox' && environment !== 'production') {
    throw new Error('SMILE_ID_ENVIRONMENT must be sandbox or production.');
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
 * Smile ID's server-side signature uses HMAC-SHA256 over the timestamp followed
 * by the partner ID, keyed by the API key. The exact timestamp returned here
 * must be sent unchanged with the signature.
 */
export function createSmileIdSignature(
  configuration: Pick<SmileIdConfiguration, 'partnerId' | 'apiKey'>,
  timestamp = new Date().toISOString(),
): { signature: string; timestamp: string } {
  if (typeof timestamp !== 'string' || timestamp.length < 1 || timestamp.length > 64 ||
      !Number.isFinite(Date.parse(timestamp))) {
    throw new Error('A valid Smile ID signature timestamp is required.');
  }
  const signature = createHmac('sha256', configuration.apiKey)
    .update(timestamp, 'utf8')
    .update(configuration.partnerId, 'utf8')
    .digest('base64');
  return { signature, timestamp };
}

/** Constant-time comparison for a provider callback/response signature. */
export function verifySmileIdSignature(
  configuration: Pick<SmileIdConfiguration, 'partnerId' | 'apiKey'>,
  timestamp: string,
  receivedSignature: string,
): boolean {
  if (typeof receivedSignature !== 'string' || receivedSignature.length > 256) return false;
  const expected = createSmileIdSignature(configuration, timestamp).signature;
  const left = Buffer.from(expected, 'utf8');
  const right = Buffer.from(receivedSignature, 'utf8');
  // timingSafeEqual throws for unequal lengths; reject those before comparing.
  if (left.length !== right.length) return false;
  return (awaitlessTimingSafeEqual(left, right));
}

function awaitlessTimingSafeEqual(left: Buffer, right: Buffer): boolean {
  // Imported lazily is unnecessary; node:crypto is already the trusted primitive.
  const { timingSafeEqual } = require('node:crypto') as typeof import('node:crypto');
  return timingSafeEqual(left, right);
}
