import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpsRequest } from 'node:https';
import type { SmileIdConfiguration } from './smile-id-auth.js';
import { normalizeSmileIdCallback } from './smile-id-callback.js';
import type { PersonaTransactionUpdate } from './persona-webhook-event.js';
import type { PersonaInquiryUpdate } from './persona-inquiry-webhook-event.js';

const MAX_STATE_TOKEN_CHARS = 2048;
const MAX_CALLBACK_BODY_BYTES = 64 * 1024;
const MAX_CALLBACK_TIMEOUT_MS = 8_000;
// Persona's webhook acknowledgement budget is five seconds. Keep its synchronous
// customer relay below that ceiling so ingress can authenticate, parse and respond.
const PERSONA_CALLBACK_TIMEOUT_MS = 3_000;
const SAFE_HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export interface MtsCallbackStateInput {
  callbackUrl: string;
  callbackSecret: string;
  correlationId: string;
  allowedCustomerCallbackHosts: readonly string[];
  expiresAt: number;
}

interface CallbackState {
  version: 1;
  callbackUrl: string;
  callbackSecret: string;
  correlationId: string;
  expiresAt: number;
}

export interface MtsVerificationEvent {
  apiVersion: 'v1';
  eventId: string;
  type: 'verification.updated';
  occurredAt: string;
  correlationId: string;
  verification: {
    status: 'processing' | 'completed';
    outcome: 'pending' | 'approved' | 'rejected' | 'review_required' | 'inconclusive';
    checks: ReadonlyArray<{ type: 'document' | 'liveness' | 'face_match' | 'selfie_registration' | 'manual_review'; status: 'passed' | 'failed' | 'pending' | 'inconclusive' }>;
  };
}

/** Builds the private upstream callback URL from an MTS-owned public base URL. */
export function createMtsProviderCallbackUrl(
  mtsBaseUrl: string,
  stateToken: string,
  allowedMtsCallbackHosts: readonly string[],
): string {
  const base = validCallbackUrl(mtsBaseUrl, allowedMtsCallbackHosts);
  if (!/^([A-Za-z0-9_-]){40,2048}$/.test(stateToken)) throw new ProviderCallbackRelayError();
  base.pathname = `/internal/callbacks/${stateToken}`;
  return base.toString();
}

export class CustomerCallbackDeliveryError extends Error {
  constructor() {
    super('The customer notification could not be delivered.');
    this.name = 'CustomerCallbackDeliveryError';
  }
}

export class ProviderCallbackRelayError extends Error {
  constructor() {
    super('The verification update could not be processed.');
    this.name = 'ProviderCallbackRelayError';
  }
}

function validCallbackUrl(value: string, allowedHosts: readonly string[]): URL {
  if (typeof value !== 'string' || value.length > 2048 || !Array.isArray(allowedHosts) ||
      allowedHosts.length < 1 || allowedHosts.length > 50 ||
      allowedHosts.some(host => typeof host !== 'string' || !SAFE_HOST.test(host))) {
    throw new ProviderCallbackRelayError();
  }
  let url: URL;
  try { url = new URL(value); } catch { throw new ProviderCallbackRelayError(); }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password ||
      url.hash || url.search || !allowedHosts.includes(url.hostname.toLowerCase())) {
    throw new ProviderCallbackRelayError();
  }
  return url;
}

function encryptionKey(value: Uint8Array): Buffer {
  if (!(value instanceof Uint8Array) || value.byteLength !== 32) throw new ProviderCallbackRelayError();
  return Buffer.from(value);
}

/** Encrypts the customer destination and delivery secret into a short-lived, self-contained token. */
export function createMtsCallbackStateToken(
  key: Uint8Array,
  input: MtsCallbackStateInput,
  now = Date.now(),
): string {
  if (!Number.isSafeInteger(now)) throw new ProviderCallbackRelayError();
  const callback = validCallbackUrl(input.callbackUrl, input.allowedCustomerCallbackHosts);
  if (typeof input.callbackSecret !== 'string' || Buffer.byteLength(input.callbackSecret) < 32 ||
      Buffer.byteLength(input.callbackSecret) > 256 ||
      typeof input.correlationId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(input.correlationId) ||
      !Number.isSafeInteger(input.expiresAt) || input.expiresAt <= now || input.expiresAt > now + 24 * 60 * 60 * 1000) {
    throw new ProviderCallbackRelayError();
  }
  const state: CallbackState = {
    version: 1,
    callbackUrl: callback.toString(),
    callbackSecret: input.callbackSecret,
    correlationId: input.correlationId,
    expiresAt: input.expiresAt,
  };
  const nonce = randomBytes(12);
  const keyBytes = encryptionKey(key);
  const plaintext = Buffer.from(JSON.stringify(state), 'utf8');
  let ciphertext = Buffer.alloc(0);
  let tag = Buffer.alloc(16);
  try {
    const cipher = createCipheriv('aes-256-gcm', keyBytes, nonce);
    ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    tag = cipher.getAuthTag();
  } finally {
    keyBytes.fill(0);
    plaintext.fill(0);
  }
  const token = Buffer.concat([nonce, tag, ciphertext]).toString('base64url');
  ciphertext.fill(0);
  state.callbackSecret = '';
  state.callbackUrl = '';
  state.correlationId = '';
  if (token.length > MAX_STATE_TOKEN_CHARS) throw new ProviderCallbackRelayError();
  return token;
}

function decryptStateToken(key: Uint8Array, token: string, now: number): CallbackState {
  if (!Number.isSafeInteger(now) || typeof token !== 'string' || token.length < 40 || token.length > MAX_STATE_TOKEN_CHARS ||
      !/^[A-Za-z0-9_-]+$/.test(token)) throw new ProviderCallbackRelayError();
  const bytes = Buffer.from(token, 'base64url');
  if (bytes.toString('base64url') !== token || bytes.length < 29) throw new ProviderCallbackRelayError();
  const nonce = bytes.subarray(0, 12);
  const tag = bytes.subarray(12, 28);
  const ciphertext = bytes.subarray(28);
  let plaintext: Buffer | undefined;
  const keyBytes = encryptionKey(key);
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyBytes, nonce);
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed: unknown = JSON.parse(plaintext.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ProviderCallbackRelayError();
    const state = parsed as Partial<CallbackState>;
    if (state.version !== 1 || typeof state.callbackUrl !== 'string' ||
        typeof state.callbackSecret !== 'string' || Buffer.byteLength(state.callbackSecret) < 32 ||
        typeof state.correlationId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(state.correlationId) ||
        !Number.isSafeInteger(state.expiresAt) || (state.expiresAt as number) <= now) {
      throw new ProviderCallbackRelayError();
    }
    return state as CallbackState;
  } catch {
    throw new ProviderCallbackRelayError();
  } finally {
    keyBytes.fill(0);
    plaintext?.fill(0);
    bytes.fill(0);
  }
}

function mapAction(action: string, value: string): MtsVerificationEvent['verification']['checks'][number] | undefined {
  let type: MtsVerificationEvent['verification']['checks'][number]['type'];
  if (action === 'Verify_ID_Number') type = 'document';
  else if (action === 'Liveness_Check' || action === 'Selfie_Check' || action === 'Human_Review_Liveness_Check') type = 'liveness';
  else if (action === 'Register_Selfie') type = 'selfie_registration';
  else if (['Selfie_To_ID_Card_Compare', 'Selfie_To_ID_Authority_Compare',
    'Selfie_To_Registered_Selfie_Compare', 'Human_Review_Compare'].includes(action)) type = 'face_match';
  else if (action.startsWith('Human_Review')) type = 'manual_review';
  else return undefined;

  const normalized = value.toLowerCase();
  const status = ['verified', 'passed', 'approved', 'completed'].includes(normalized)
    ? 'passed'
    : ['failed', 'rejected'].includes(normalized)
      ? 'failed'
      : ['under review', 'provisionally approved'].includes(normalized)
        ? 'pending'
        : 'inconclusive';
  return { type, status };
}

export function isPublicCallbackAddress(address: string): boolean {
  if (isIP(address) !== 4) return false;
  const octets = address.split('.').map(Number);
  if (octets.length !== 4 || octets.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  const [a, b, c, d] = octets as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113) ||
      (a === 255)) return false;
  return true;
}

/** HTTPS transport pins DNS resolution to a vetted public address to resist rebinding. */
async function postPinnedCallback(
  url: URL,
  body: Buffer,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<void> {
  const records = await dnsLookup(url.hostname, { all: true, family: 4, verbatim: true });
  if (!records.length || records.length > 16 || records.some(record => !isPublicCallbackAddress(record.address))) {
    throw new CustomerCallbackDeliveryError();
  }
  const selected = records[0]!;
  await new Promise<void>((resolve, reject) => {
    const request = httpsRequest({
      hostname: url.hostname,
      port: 443,
      method: 'POST',
      path: url.pathname,
      servername: url.hostname,
      headers: { ...headers, 'content-length': String(body.byteLength) },
      lookup: (_hostname, _options, callback) => callback(null, selected.address, selected.family),
      signal,
      timeout: MAX_CALLBACK_TIMEOUT_MS,
    }, response => {
      let received = 0;
      response.on('data', chunk => {
        received += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
        if (received > 16 * 1024) request.destroy(new Error('Callback response exceeded limit.'));
      });
      response.on('end', () => {
        if (response.statusCode !== undefined && response.statusCode >= 200 && response.statusCode < 300) resolve();
        else reject(new CustomerCallbackDeliveryError());
      });
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('Callback delivery timed out.')));
    request.on('error', reject);
    request.end(body);
  });
}

const APPROVED_RESULT_CODES: Readonly<Record<2 | 4, ReadonlySet<string>>> = {
  2: new Set(['0820', '1220']),
  4: new Set(['0840', '1240']),
};
const REJECTED_RESULT_CODES: Readonly<Record<2 | 4, ReadonlySet<string>>> = {
  2: new Set(['0821', '0823', '0921', '0922', '1221', '1222']),
  4: new Set(['0841', '0941', '0942', '1241', '1242']),
};
const REVIEW_RESULT_CODES: Readonly<Record<2 | 4, ReadonlySet<string>>> = {
  2: new Set(['0822', '0824', '0825']),
  4: new Set(['0844', '0846']),
};

function buildPublicEvent(
  callback: ReturnType<typeof normalizeSmileIdCallback>,
  correlationId: string,
): MtsVerificationEvent {
  const checks = Object.entries(callback.actions)
    .map(([action, value]) => mapAction(action, value))
    .filter((item): item is NonNullable<typeof item> => item !== undefined)
    .sort((a, b) => a.type.localeCompare(b.type));
  const hasFailure = checks.some(item => item.status === 'failed');
  const needsReview = checks.some(item => item.status === 'pending');
  const hasInconclusive = callback.unrecognizedActionCount > 0 ||
    checks.length === 0 || checks.length < Object.keys(callback.actions).length ||
    checks.some(item => item.status === 'inconclusive');

  // Smile ID's overall result code is authoritative. Never infer approval from
  // positive individual actions when the provider reports a rejection,
  // provisional result, general error, or an unknown code.
  let outcome: MtsVerificationEvent['verification']['outcome'];
  if (!callback.final) {
    outcome = 'pending';
  } else if (REJECTED_RESULT_CODES[callback.jobType].has(callback.resultCode) || hasFailure) {
    outcome = 'rejected';
  } else if (REVIEW_RESULT_CODES[callback.jobType].has(callback.resultCode) || needsReview) {
    outcome = 'review_required';
  } else if (!APPROVED_RESULT_CODES[callback.jobType].has(callback.resultCode) || hasInconclusive) {
    outcome = 'inconclusive';
  } else {
    const hasLiveness = checks.some(item => item.type === 'liveness' && item.status === 'passed');
    const hasAuthenticationMatch = checks.some(item => item.type === 'face_match' && item.status === 'passed');
    const hasRegistration = checks.some(item => item.type === 'selfie_registration' && item.status === 'passed');
    const requiredEvidencePresent = callback.jobType === 2
      ? hasLiveness && hasAuthenticationMatch
      : hasLiveness && hasRegistration;
    outcome = requiredEvidencePresent ? 'approved' : 'inconclusive';
  }
  const eventFingerprint = createHash('sha256')
    .update(callback.jobId).update(' ').update(callback.timestamp).update(' ')
    .update(callback.final ? 'final' : 'interim').update(' ').update(callback.resultCode).update(' ')
    .update(JSON.stringify(Object.entries(callback.actions).sort(([a], [b]) => a.localeCompare(b)))).digest('hex');
  return Object.freeze({
    apiVersion: 'v1',
    eventId: eventFingerprint,
    type: 'verification.updated',
    occurredAt: callback.timestamp,
    correlationId,
    verification: Object.freeze({
      status: callback.final ? 'completed' : 'processing',
      outcome,
      checks: Object.freeze(checks),
    }),
  });
}
/**
 * Validates an upstream event privately and sends only the MTS event schema to the
 * customer destination embedded in the authenticated, encrypted callback state.
 * This is intentionally best-effort: the stateless runtime has no retry ledger.
 */
export async function relayProviderCallback(
  configuration: Pick<SmileIdConfiguration, 'partnerId' | 'apiKey'>,
  encryptionKeyBytes: Uint8Array,
  stateToken: string,
  rawPayload: unknown,
  options: { fetcher?: typeof fetch; now?: () => number; signal?: AbortSignal } = {},
): Promise<{ delivered: true; eventId: string }> {
  const now = options.now ?? Date.now;
  const state = decryptStateToken(encryptionKeyBytes, stateToken, now());
  let body: Buffer | undefined;
  try {
    const callback = normalizeSmileIdCallback(configuration, rawPayload);
    const currentTime = now();
    if (!Number.isSafeInteger(currentTime)) throw new ProviderCallbackRelayError();
    const eventTime = Date.parse(callback.timestamp);
    if (!Number.isFinite(eventTime) || eventTime > currentTime + 5 * 60 * 1000 ||
        currentTime - eventTime > 24 * 60 * 60 * 1000 ||
        callback.correlationId !== state.correlationId) {
      throw new ProviderCallbackRelayError();
    }

    const event = buildPublicEvent(callback, state.correlationId);
    body = Buffer.from(JSON.stringify(event), 'utf8');
    if (body.byteLength > MAX_CALLBACK_BODY_BYTES) throw new ProviderCallbackRelayError();

    const timestamp = new Date(currentTime).toISOString();
    const signature = createHmac('sha256', state.callbackSecret)
      .update(timestamp).update('.').update(body).digest('base64');
    const url = new URL(state.callbackUrl);
    const headers = {
      'content-type': 'application/json',
      'x-metadusk-event-id': event.eventId,
      'x-metadusk-event-timestamp': timestamp,
      'x-metadusk-event-signature': signature,
    };
    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(MAX_CALLBACK_TIMEOUT_MS)])
      : AbortSignal.timeout(MAX_CALLBACK_TIMEOUT_MS);
    try {
      if (options.fetcher) {
        const response = await options.fetcher(url, {
          method: 'POST', headers, body: body as unknown as BodyInit, signal, redirect: 'error', cache: 'no-store',
        });
        await response.body?.cancel().catch(() => undefined);
        if (!response.ok) throw new CustomerCallbackDeliveryError();
      } else {
        await postPinnedCallback(url, body, headers, signal);
      }
    } catch {
      throw new CustomerCallbackDeliveryError();
    }
    return { delivered: true, eventId: event.eventId };
  } catch (error) {
    if (error instanceof CustomerCallbackDeliveryError) throw error;
    throw new ProviderCallbackRelayError();
  } finally {
    body?.fill(0);
    state.callbackSecret = '';
    state.correlationId = '';
    state.callbackUrl = '';
  }
}


/** Relay an authenticated Persona transaction update using its encrypted reference_id. */
export async function relayPersonaTransactionUpdate(
  encryptionKeyBytes: Uint8Array,
  update: PersonaTransactionUpdate,
  options: { fetcher?: typeof fetch; now?: () => number; signal?: AbortSignal } = {},
): Promise<{ delivered: true; eventId: string }> {
  const now = options.now ?? Date.now;
  const currentTime = now();
  if (!Number.isSafeInteger(currentTime) || !update ||
      !/^[a-f0-9]{64}$/.test(update.eventId) ||
      !Number.isFinite(Date.parse(update.occurredAt)) ||
      !['created', 'pending_fallback_inquiry', 'approved', 'declined', 'needs_review', 'errored'].includes(update.status)) {
    throw new ProviderCallbackRelayError();
  }
  const eventTime = Date.parse(update.occurredAt);
  if (eventTime > currentTime + 5 * 60 * 1000 || currentTime - eventTime > 24 * 60 * 60 * 1000) {
    throw new ProviderCallbackRelayError();
  }

  const state = decryptStateToken(encryptionKeyBytes, update.stateToken, currentTime);
  let body: Buffer | undefined;
  try {
    const outcome: MtsVerificationEvent['verification']['outcome'] =
      update.status === 'created' || update.status === 'pending_fallback_inquiry' ? 'pending' :
      update.status === 'approved' ? 'approved' :
      update.status === 'declined' ? 'rejected' :
      update.status === 'needs_review' ? 'review_required' : 'inconclusive';
    const event: MtsVerificationEvent = Object.freeze({
      apiVersion: 'v1',
      eventId: update.eventId,
      type: 'verification.updated',
      occurredAt: new Date(eventTime).toISOString(),
      correlationId: state.correlationId,
      verification: Object.freeze({
        status: update.status === 'created' || update.status === 'pending_fallback_inquiry' ? 'processing' : 'completed',
        outcome,
        checks: Object.freeze([]),
      }),
    });
    body = Buffer.from(JSON.stringify(event), 'utf8');
    if (body.byteLength > MAX_CALLBACK_BODY_BYTES) throw new ProviderCallbackRelayError();
    const timestamp = new Date(currentTime).toISOString();
    const signature = createHmac('sha256', state.callbackSecret)
      .update(timestamp).update('.').update(body).digest('base64');
    const url = new URL(state.callbackUrl);
    const headers = {
      'content-type': 'application/json',
      'x-metadusk-event-id': event.eventId,
      'x-metadusk-event-timestamp': timestamp,
      'x-metadusk-event-signature': signature,
    };
    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(PERSONA_CALLBACK_TIMEOUT_MS)])
      : AbortSignal.timeout(PERSONA_CALLBACK_TIMEOUT_MS);
    try {
      if (options.fetcher) {
        const response = await options.fetcher(url, {
          method: 'POST', headers, body: body as unknown as BodyInit, signal, redirect: 'error', cache: 'no-store',
        });
        await response.body?.cancel().catch(() => undefined);
        if (!response.ok) throw new CustomerCallbackDeliveryError();
      } else {
        await postPinnedCallback(url, body, headers, signal);
      }
    } catch {
      throw new CustomerCallbackDeliveryError();
    }
    return { delivered: true, eventId: event.eventId };
  } catch (error) {
    if (error instanceof CustomerCallbackDeliveryError) throw error;
    if (error instanceof ProviderCallbackRelayError) throw error;
    throw new ProviderCallbackRelayError();
  } finally {
    body?.fill(0);
    state.callbackSecret = '';
    state.correlationId = '';
    state.callbackUrl = '';
  }
}


/** Relay a signed Persona Inquiry event without treating Inquiry lifecycle alone as identity proof. */
export async function relayPersonaInquiryUpdate(
  encryptionKeyBytes: Uint8Array,
  update: PersonaInquiryUpdate,
  options: { fetcher?: typeof fetch; now?: () => number; signal?: AbortSignal } = {},
): Promise<{ delivered: true; eventId: string }> {
  const now = options.now ?? Date.now;
  const currentTime = now();
  if (!Number.isSafeInteger(currentTime) || !update ||
      !/^[a-f0-9]{64}$/.test(update.eventId) ||
      !Number.isFinite(Date.parse(update.occurredAt)) ||
      typeof update.eventName !== 'string' || !update.eventName.startsWith('inquiry.') ||
      !Array.isArray(update.verificationStatuses) || update.verificationStatuses.length > 32 ||
      typeof update.verificationCoverageComplete !== 'boolean') {
    throw new ProviderCallbackRelayError();
  }
  const eventTime = Date.parse(update.occurredAt);
  if (eventTime > currentTime + 5 * 60 * 1000 || currentTime - eventTime > 24 * 60 * 60 * 1000) {
    throw new ProviderCallbackRelayError();
  }

  const state = decryptStateToken(encryptionKeyBytes, update.stateToken, currentTime);
  let body: Buffer | undefined;
  try {
    const allVerificationsPassed = update.verificationCoverageComplete &&
      update.verificationStatuses.length > 0 &&
      update.verificationStatuses.every(status => status === 'passed');
    const anyVerificationFailed = update.verificationStatuses.some(status => status === 'failed');
    const finalEvent = ['inquiry.approved', 'inquiry.declined', 'inquiry.marked-for-review',
      'inquiry.failed', 'inquiry.expired'].includes(update.eventName);
    let outcome: MtsVerificationEvent['verification']['outcome'] = 'pending';
    if (update.eventName === 'inquiry.declined') outcome = 'rejected';
    else if (update.eventName === 'inquiry.marked-for-review') outcome = 'review_required';
    else if (update.eventName === 'inquiry.approved') {
      outcome = allVerificationsPassed && !anyVerificationFailed ? 'approved' : 'inconclusive';
    } else if (update.eventName === 'inquiry.failed' || update.eventName === 'inquiry.expired') {
      outcome = 'inconclusive';
    }

    const event: MtsVerificationEvent = Object.freeze({
      apiVersion: 'v1',
      eventId: update.eventId,
      type: 'verification.updated',
      occurredAt: new Date(eventTime).toISOString(),
      correlationId: state.correlationId,
      verification: Object.freeze({
        status: finalEvent ? 'completed' : 'processing',
        outcome,
        checks: Object.freeze([]),
      }),
    });
    body = Buffer.from(JSON.stringify(event), 'utf8');
    if (body.byteLength > MAX_CALLBACK_BODY_BYTES) throw new ProviderCallbackRelayError();
    const timestamp = new Date(currentTime).toISOString();
    const signature = createHmac('sha256', state.callbackSecret)
      .update(timestamp).update('.').update(body).digest('base64');
    const url = new URL(state.callbackUrl);
    const headers = {
      'content-type': 'application/json',
      'x-metadusk-event-id': event.eventId,
      'x-metadusk-event-timestamp': timestamp,
      'x-metadusk-event-signature': signature,
    };
    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(PERSONA_CALLBACK_TIMEOUT_MS)])
      : AbortSignal.timeout(PERSONA_CALLBACK_TIMEOUT_MS);
    try {
      if (options.fetcher) {
        const response = await options.fetcher(url, {
          method: 'POST', headers, body: body as unknown as BodyInit, signal, redirect: 'error', cache: 'no-store',
        });
        await response.body?.cancel().catch(() => undefined);
        if (!response.ok) throw new CustomerCallbackDeliveryError();
      } else {
        await postPinnedCallback(url, body, headers, signal);
      }
    } catch {
      throw new CustomerCallbackDeliveryError();
    }
    return { delivered: true, eventId: event.eventId };
  } catch (error) {
    if (error instanceof CustomerCallbackDeliveryError) throw error;
    if (error instanceof ProviderCallbackRelayError) throw error;
    throw new ProviderCallbackRelayError();
  } finally {
    body?.fill(0);
    state.callbackSecret = '';
    state.correlationId = '';
    state.callbackUrl = '';
  }
}


export interface PersonaWorkflowCallbackPayload {
  outcome: 'pending' | 'approved' | 'rejected' | 'review_required' | 'inconclusive';
  checks?: ReadonlyArray<{
    type: 'document' | 'liveness' | 'face_match' | 'selfie_registration' | 'manual_review';
    status: 'passed' | 'failed' | 'pending' | 'inconclusive';
  }>;
}

/**
 * Accepts the final result posted by a Persona Workflow "Make HTTPS Request"
 * action. The expiring encrypted callback token is supplied as a bearer token;
 * no transaction, inquiry, or durable correlation store is required.
 */
export async function relayPersonaWorkflowCallback(
  encryptionKeyBytes: Uint8Array,
  stateToken: string,
  payload: unknown,
  options: { fetcher?: typeof fetch; now?: () => number; signal?: AbortSignal } = {},
): Promise<{ delivered: true; eventId: string }> {
  const now = options.now ?? Date.now;
  const currentTime = now();
  if (!Number.isSafeInteger(currentTime) || !/^[A-Za-z0-9_-]{40,2048}$/.test(stateToken) ||
      !payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ProviderCallbackRelayError();
  }
  const input = payload as Record<string, unknown>;
  if (Object.keys(input).some(key => key !== 'outcome' && key !== 'checks') ||
      !['pending','approved','rejected','review_required','inconclusive'].includes(String(input.outcome))) {
    throw new ProviderCallbackRelayError();
  }
  const checks = input.checks === undefined ? [] : input.checks;
  const allowedTypes = ['document','liveness','face_match','selfie_registration','manual_review'];
  const allowedStatuses = ['passed','failed','pending','inconclusive'];
  if (!Array.isArray(checks) || checks.length > 32 || checks.some(item =>
    !item || typeof item !== 'object' || Array.isArray(item) ||
    Object.keys(item).some(key => key !== 'type' && key !== 'status') ||
    !allowedTypes.includes(String((item as Record<string, unknown>).type)) ||
    !allowedStatuses.includes(String((item as Record<string, unknown>).status)))) {
    throw new ProviderCallbackRelayError();
  }
  const state = decryptStateToken(encryptionKeyBytes, stateToken, currentTime);
  let body: Buffer | undefined;
  try {
    const stablePayload = JSON.stringify({ outcome: input.outcome, checks });
    const eventId = createHash('sha256').update('persona-workflow-callback-v1\\0')
      .update(stateToken).update('\\0').update(stablePayload).digest('hex');
    const event: MtsVerificationEvent = Object.freeze({
      apiVersion: 'v1',
      eventId,
      type: 'verification.updated',
      occurredAt: new Date(currentTime).toISOString(),
      correlationId: state.correlationId,
      verification: Object.freeze({
        status: input.outcome === 'pending' ? 'processing' : 'completed',
        outcome: input.outcome as MtsVerificationEvent['verification']['outcome'],
        checks: Object.freeze((checks as MtsVerificationEvent['verification']['checks']).map(check => Object.freeze({ ...check }))),
      }),
    });
    body = Buffer.from(JSON.stringify(event), 'utf8');
    if (body.byteLength > MAX_CALLBACK_BODY_BYTES) throw new ProviderCallbackRelayError();
    const timestamp = new Date(currentTime).toISOString();
    const signature = createHmac('sha256', state.callbackSecret)
      .update(timestamp).update('.').update(body).digest('base64');
    const url = new URL(state.callbackUrl);
    const headers = {
      'content-type': 'application/json',
      'x-metadusk-event-id': event.eventId,
      'x-metadusk-event-timestamp': timestamp,
      'x-metadusk-event-signature': signature,
    };
    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(PERSONA_CALLBACK_TIMEOUT_MS)])
      : AbortSignal.timeout(PERSONA_CALLBACK_TIMEOUT_MS);
    try {
      if (options.fetcher) {
        const response = await options.fetcher(url, {
          method: 'POST', headers, body: body as unknown as BodyInit, signal, redirect: 'error', cache: 'no-store',
        });
        await response.body?.cancel().catch(() => undefined);
        if (!response.ok) throw new CustomerCallbackDeliveryError();
      } else {
        await postPinnedCallback(url, body, headers, signal);
      }
    } catch { throw new CustomerCallbackDeliveryError(); }
    return { delivered: true, eventId };
  } catch (error) {
    if (error instanceof CustomerCallbackDeliveryError || error instanceof ProviderCallbackRelayError) throw error;
    throw new ProviderCallbackRelayError();
  } finally {
    body?.fill(0);
    state.callbackSecret = '';
    state.correlationId = '';
    state.callbackUrl = '';
  }
}
