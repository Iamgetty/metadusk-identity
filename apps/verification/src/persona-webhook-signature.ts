import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_HEADER_LENGTH = 2048;
const MAX_SIGNATURE_SETS = 4;
const DEFAULT_TOLERANCE_SECONDS = 300;

/**
 * Verify Persona's documented webhook signature against the exact raw request
 * bytes. Supports overlapping secrets during rotation (multiple v1 values).
 * This function does not parse or retain the webhook payload.
 */
export function verifyPersonaWebhookSignature(
  rawBody: Uint8Array,
  signatureHeader: string,
  secret: string | Uint8Array,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
): boolean {
  if (!(rawBody instanceof Uint8Array) || rawBody.byteLength < 1 ||
      rawBody.byteLength > 64 * 1024 ||
      typeof signatureHeader !== 'string' || signatureHeader.length < 1 ||
      signatureHeader.length > MAX_HEADER_LENGTH ||
      !Number.isSafeInteger(nowSeconds) ||
      !Number.isSafeInteger(toleranceSeconds) || toleranceSeconds < 1 ||
      toleranceSeconds > 900) return false;

  const key = typeof secret === 'string' ? Buffer.from(secret, 'utf8') :
    secret instanceof Uint8Array ? Buffer.from(secret) : Buffer.alloc(0);
  if (key.byteLength < 32 || key.byteLength > 256) {
    key.fill(0);
    return false;
  }

  try {
    const sets = signatureHeader.trim().split(/\s+/);
    if (sets.length < 1 || sets.length > MAX_SIGNATURE_SETS) return false;

    let matched = false;
    for (const set of sets) {
      const parts = set.split(',');
      if (parts.length !== 2) continue;
      const timestampPart = parts.find(part => part.startsWith('t='));
      const signaturePart = parts.find(part => part.startsWith('v1='));
      if (!timestampPart || !signaturePart) continue;
      const timestampText = timestampPart.slice(2);
      const suppliedHex = signaturePart.slice(3);
      if (!/^\d{10}$/.test(timestampText) || !/^[a-f0-9]{64}$/i.test(suppliedHex)) continue;
      const timestamp = Number(timestampText);
      if (!Number.isSafeInteger(timestamp) ||
          Math.abs(nowSeconds - timestamp) > toleranceSeconds) continue;

      const expected = createHmac('sha256', key)
        .update(timestampText, 'utf8')
        .update('.', 'utf8')
        .update(rawBody)
        .digest();
      const supplied = Buffer.from(suppliedHex, 'hex');
      const equal = supplied.byteLength === expected.byteLength &&
        timingSafeEqual(supplied, expected);
      matched = matched || equal;
      expected.fill(0);
      supplied.fill(0);
    }
    return matched;
  } finally {
    key.fill(0);
  }
}
