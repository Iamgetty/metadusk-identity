import { constants as fsConstants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const MAX_CONFIG_BYTES = 64 * 1024;

export interface PersonaWebhookConfiguration {
  /** Current signing secret followed by an optional previous secret during rotation. */
  readonly secrets: readonly string[];
}

/**
 * Reads a dedicated operator-owned webhook secret file. This is deliberately
 * separate from the Persona API-key configuration and from Smile ID settings.
 * The caller must keep the returned secrets server-side and must never log them.
 */
export function loadPersonaWebhookConfiguration(path: string): PersonaWebhookConfiguration {
  if (!isAbsolute(path) || path.length > 4096 || path.includes(String.fromCharCode(0))) {
    throw new Error('Persona webhook configuration path is invalid.');
  }

  let descriptor: number | undefined;
  let bytes: Buffer | undefined;
  let parsed: unknown;
  try {
    descriptor = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const metadata = fstatSync(descriptor);
    const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
    if (!metadata.isFile() || metadata.size < 2 || metadata.size > MAX_CONFIG_BYTES ||
        ![0o400, 0o600].includes(metadata.mode & 0o777) ||
        (uid !== undefined && metadata.uid !== uid)) {
      throw new Error('Persona webhook configuration file permissions or metadata are invalid.');
    }
    bytes = readFileSync(descriptor);
    if (bytes.length < 2 || bytes.length > MAX_CONFIG_BYTES) {
      throw new Error('Persona webhook configuration size is invalid.');
    }
    try { parsed = JSON.parse(bytes.toString('utf8')) as unknown; }
    catch { throw new Error('Persona webhook configuration JSON is invalid.'); }
  } finally {
    bytes?.fill(0);
    if (descriptor !== undefined) closeSync(descriptor);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Persona webhook configuration is invalid.');
  }
  const record = parsed as Record<string, unknown>;
  if (Object.keys(record).some(key => key !== 'currentSecret' && key !== 'previousSecret') ||
      typeof record.currentSecret !== 'string' ||
      (record.previousSecret !== undefined && typeof record.previousSecret !== 'string')) {
    throw new Error('Persona webhook configuration is invalid.');
  }
  const secrets = [record.currentSecret, record.previousSecret].filter((value): value is string => typeof value === 'string');
  if (secrets.some(secret => Buffer.byteLength(secret) < 32 || Buffer.byteLength(secret) > 256 ||
      /[\u0000-\u001f\u007f]/.test(secret)) ||
      new Set(secrets).size !== secrets.length) {
    throw new Error('Persona webhook signing secrets are invalid.');
  }
  return Object.freeze({ secrets: Object.freeze(secrets) });
}


/**
 * Validates an AWS Secrets Manager SecretString without writing it to disk.
 * The value may be a raw current signing secret or a JSON rotation envelope
 * containing currentSecret and optional previousSecret.
 */
export function loadPersonaWebhookConfigurationFromSecretString(secretValue: string): PersonaWebhookConfiguration {
  if (typeof secretValue !== 'string' || secretValue.length < 32 || secretValue.length > MAX_CONFIG_BYTES) {
    throw new Error('Persona webhook signing secret is invalid.');
  }
  let record: Record<string, unknown>;
  if (secretValue.trimStart().startsWith('{')) {
    let parsed: unknown;
    try { parsed = JSON.parse(secretValue) as unknown; }
    catch { throw new Error('Persona webhook signing secret is invalid.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Persona webhook signing secret is invalid.');
    }
    record = parsed as Record<string, unknown>;
    if (Object.keys(record).some(key =>
      !['currentSecret', 'previousSecret', 'PERSONA_WEBHOOK_SECRET'].includes(key))) {
      throw new Error('Persona webhook signing secret is invalid.');
    }
  } else {
    record = { currentSecret: secretValue };
  }
  if ((record.PERSONA_WEBHOOK_SECRET !== undefined &&
        (Object.keys(record).length !== 1 || typeof record.PERSONA_WEBHOOK_SECRET !== 'string')) ||
      (record.PERSONA_WEBHOOK_SECRET === undefined && typeof record.currentSecret !== 'string') ||
      (record.previousSecret !== undefined && typeof record.previousSecret !== 'string')) {
    throw new Error('Persona webhook signing secret is invalid.');
  }
  const secrets = record.PERSONA_WEBHOOK_SECRET !== undefined
    ? [record.PERSONA_WEBHOOK_SECRET as string]
    : [record.currentSecret, record.previousSecret].filter((value): value is string => typeof value === 'string');
  if (secrets.some(secret => Buffer.byteLength(secret) < 32 || Buffer.byteLength(secret) > 256 ||
      /[\u0000-\u001f\u007f]/.test(secret)) ||
      new Set(secrets).size !== secrets.length) {
    throw new Error('Persona webhook signing secret is invalid.');
  }
  return Object.freeze({ secrets: Object.freeze(secrets) });
}
