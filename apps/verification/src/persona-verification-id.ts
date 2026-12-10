import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const MAX_TOKEN_LENGTH = 2048;
const MAX_TTL_MS = 24 * 60 * 60 * 1000;

export function createPersonaAttemptAccountReferenceId(
  tenantId: string, subjectReference: string, verificationId: string,
): string {
  if (typeof tenantId !== 'string' || tenantId.length < 1 || tenantId.length > 128 ||
      typeof subjectReference !== 'string' || subjectReference.length < 1 || subjectReference.length > 256 ||
      typeof verificationId !== 'string' || verificationId.length < 1 || verificationId.length > 256) {
    throw new Error('Verification ID is invalid.');
  }
  // A distinct Persona Account per MTS verification attempt gives the resulting
  // Inquiry a unique, filterable reference-id without relying on an unconfigured
  // Inquiry note or an undocumented Workflow Run output value.
  return createHash('sha256')
    .update('metadusk-persona-attempt-account-reference-v1\0')
    .update(tenantId)
    .update('\0')
    .update(subjectReference)
    .update('\\0')
    .update(verificationId)
    .digest('base64url');
}

export interface PersonaVerificationIdState {
  tenantId: string;
  adapterKey: string;
  workflowRunId: string;
  inquiryReferenceId: string;
  expiresAt: number;
}

function keyBytes(key: Uint8Array): Buffer {
  if (!(key instanceof Uint8Array) || key.byteLength !== 32) throw new Error('Verification ID is invalid.');
  return Buffer.from(key);
}

/** Opaque AES-256-GCM token; contains no plaintext tenant or provider identifiers. */
export function createPersonaVerificationId(
  key: Uint8Array, state: PersonaVerificationIdState, now = Date.now(),
): string {
  if (!Number.isSafeInteger(now) || !state ||
      typeof state.tenantId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(state.tenantId) ||
      typeof state.adapterKey !== 'string' || !/^[a-z][a-z0-9-]{1,63}$/.test(state.adapterKey) ||
      typeof state.workflowRunId !== 'string' || !/^wfr_[A-Za-z0-9]+$/.test(state.workflowRunId) ||
      typeof state.inquiryReferenceId !== 'string' || !/^[A-Za-z0-9_-]{40,128}$/.test(state.inquiryReferenceId) ||
      !Number.isSafeInteger(state.expiresAt) || state.expiresAt <= now ||
      state.expiresAt > now + MAX_TTL_MS) throw new Error('Verification ID is invalid.');
  const nonce = randomBytes(12);
  const keyMaterial = keyBytes(key);
  const plaintext = Buffer.from(JSON.stringify({ v: 1, ...state }), 'utf8');
  let encrypted: Buffer;
  let tag: Buffer;
  try {
    const cipher = createCipheriv('aes-256-gcm', keyMaterial, nonce);
    encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    tag = cipher.getAuthTag();
  } finally {
    keyMaterial.fill(0);
    plaintext.fill(0);
  }
  const token = Buffer.concat([nonce, tag!, encrypted!]).toString('base64url');
  encrypted!.fill(0);
  if (token.length > MAX_TOKEN_LENGTH) throw new Error('Verification ID is invalid.');
  return token;
}

export function readPersonaVerificationId(
  key: Uint8Array, token: string, tenantId: string, now = Date.now(),
): PersonaVerificationIdState {
  if (!Number.isSafeInteger(now) || typeof tenantId !== 'string' ||
      typeof token !== 'string' || token.length < 40 || token.length > MAX_TOKEN_LENGTH ||
      !/^[A-Za-z0-9_-]+$/.test(token)) throw new Error('Verification ID is invalid.');
  const bytes = Buffer.from(token, 'base64url');
  if (bytes.toString('base64url') !== token || bytes.length < 29) throw new Error('Verification ID is invalid.');
  const keyMaterial = keyBytes(key);
  let plaintext: Buffer | undefined;
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyMaterial, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    plaintext = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    const value: unknown = JSON.parse(plaintext.toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid');
    const state = value as Record<string, unknown>;
    if (state.v !== 1 || state.tenantId !== tenantId ||
        typeof state.adapterKey !== 'string' || !/^[a-z][a-z0-9-]{1,63}$/.test(state.adapterKey) ||
        typeof state.workflowRunId !== 'string' || !/^wfr_[A-Za-z0-9]+$/.test(state.workflowRunId) ||
        typeof state.inquiryReferenceId !== 'string' || !/^[A-Za-z0-9_-]{40,128}$/.test(state.inquiryReferenceId) ||
        !Number.isSafeInteger(state.expiresAt) || (state.expiresAt as number) <= now) throw new Error('invalid');
    return Object.freeze({
      tenantId: state.tenantId as string,
      adapterKey: state.adapterKey,
      workflowRunId: state.workflowRunId,
      inquiryReferenceId: state.inquiryReferenceId as string,
      expiresAt: state.expiresAt as number,
    });
  } catch {
    throw new Error('Verification ID is invalid.');
  } finally {
    keyMaterial.fill(0);
    plaintext?.fill(0);
    bytes.fill(0);
  }
}
