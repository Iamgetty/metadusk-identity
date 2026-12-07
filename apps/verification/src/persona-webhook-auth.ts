import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;
const MAX_SIGNATURE_HEADER_CHARS = 4096;
const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

export class PersonaWebhookAuthenticationError extends Error {
  constructor() {
    super('The verification update could not be authenticated.');
    this.name = 'PersonaWebhookAuthenticationError';
  }
}

function parseSignatureHeader(value: unknown): Array<{ timestamp: string; signature: Buffer }> {
  if (typeof value !== 'string' || value.length < 1 || value.length > MAX_SIGNATURE_HEADER_CHARS) {
    throw new PersonaWebhookAuthenticationError();
  }
  const groups = value.split(' ');
  if (groups.length < 1 || groups.length > 4 || groups.some(group => group.length === 0)) {
    throw new PersonaWebhookAuthenticationError();
  }
  const parsed: Array<{ timestamp: string; signature: Buffer }> = [];
  for (const group of groups) {
    const match = /^t=(\d{10}),v1=([a-fA-F0-9]{64})$/.exec(group);
    if (!match) throw new PersonaWebhookAuthenticationError();
    parsed.push({ timestamp: match[1]!, signature: Buffer.from(match[2]!, 'hex') });
  }
  if (parsed.some(item => item.timestamp !== parsed[0]!.timestamp)) {
    throw new PersonaWebhookAuthenticationError();
  }
  return parsed;
}

/**
 * Verifies Persona's raw-body HMAC-SHA256 webhook signature.
 *
 * The caller must pass the original request bytes, before JSON parsing, and
 * must enforce its own streaming body limit as well. Up to four signatures
 * are accepted to tolerate controlled secret rotation. The timestamp policy
 * is a Metadusk five-minute replay window; Persona documents the timestamp
 * format but does not prescribe this tolerance.
 */
export function verifyPersonaWebhookSignature(
  rawBody: Uint8Array,
  signatureHeader: unknown,
  webhookSecrets: readonly string[],
  nowSeconds = Math.floor(Date.now() / 1000),
): { authenticated: true; signedAt: number } {
  if (!(rawBody instanceof Uint8Array) || rawBody.byteLength < 1 ||
      rawBody.byteLength > MAX_WEBHOOK_BODY_BYTES ||
      !Array.isArray(webhookSecrets) || webhookSecrets.length < 1 || webhookSecrets.length > 2 ||
      webhookSecrets.some(secret => typeof secret !== 'string' || Buffer.byteLength(secret) < 32 ||
        Buffer.byteLength(secret) > 512 || /[\u0000-\u001f\u007f]/.test(secret)) ||
      !Number.isSafeInteger(nowSeconds) || nowSeconds < 0) {
    throw new PersonaWebhookAuthenticationError();
  }

  const signatures = parseSignatureHeader(signatureHeader);
  const signedAt = Number(signatures[0]!.timestamp);
  if (!Number.isSafeInteger(signedAt) || Math.abs(nowSeconds - signedAt) > MAX_CLOCK_SKEW_SECONDS) {
    throw new PersonaWebhookAuthenticationError();
  }

  const message = Buffer.concat([
    Buffer.from(signatures[0]!.timestamp, 'ascii'),
    Buffer.from('.', 'ascii'),
    Buffer.from(rawBody),
  ]);
  let matched = false;
  try {
    for (const secret of webhookSecrets) {
      const expected = createHmac('sha256', secret).update(message).digest();
      for (const candidate of signatures) {
        // Keep comparison constant-time for every correctly sized candidate.
        matched = timingSafeEqual(expected, candidate.signature) || matched;
      }
      expected.fill(0);
    }
  } finally {
    message.fill(0);
    for (const candidate of signatures) candidate.signature.fill(0);
  }
  if (!matched) throw new PersonaWebhookAuthenticationError();
  return Object.freeze({ authenticated: true, signedAt });
}
