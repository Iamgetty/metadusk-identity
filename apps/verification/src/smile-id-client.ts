import { randomUUID } from 'node:crypto';
import type { SmileIdConfiguration } from './smile-id-auth.js';
import { createSmileIdSignature, smileIdApiOrigin, verifySmileIdSignature } from './smile-id-auth.js';
import type { SmileIdIdTypeRegistry } from './smile-id-id-types.js';

export interface SmileIdBasicKycInput {
  countryCode: string;
  idType: string;
  idNumber: string;
  /** Optional comparison fields supported by the selected national ID route. */
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  gender?: string;
}

export interface SmileIdBasicKycResult {
  provider: 'smile-id';
  jobId: string;
  userId: string;
  resultCode: string;
  outcome: 'verified' | 'not_verified' | 'inconclusive';
  checkedAt: string;
}

export type SmileIdFetch = typeof fetch;

export class SmileIdRequestError extends Error {
  constructor() {
    super('Smile ID could not complete the identity check.');
    this.name = 'SmileIdRequestError';
  }
}

function validText(value: string, max: number): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}

function validDateOnly(value: string, now: Date): boolean {
  if (typeof value !== 'string' || !(now instanceof Date) || !Number.isFinite(now.getTime())) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match || !Number.isFinite(now.getTime())) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > days[month - 1]!) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return date.getTime() <= today.getTime();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

const MAX_BASIC_KYC_RESPONSE_BYTES = 64 * 1024;

async function readBoundedProviderJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  const declaredLength = response.headers.get('content-length');
  if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType) ||
      (declaredLength !== null &&
        (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_BASIC_KYC_RESPONSE_BYTES)) ||
      !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new SmileIdRequestError();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BASIC_KYC_RESPONSE_BYTES) {
        value.fill(0);
        await reader.cancel().catch(() => undefined);
        throw new SmileIdRequestError();
      }
      chunks.push(value);
    }
    if (total === 0) throw new SmileIdRequestError();
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
    } catch {
      throw new SmileIdRequestError();
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    reader.releaseLock();
  }
}

function clearStrings(value: unknown): void {
  const seen = new WeakSet<object>();
  const pending: object[] = [];
  if (value !== null && typeof value === 'object') pending.push(value);
  let visited = 0;
  while (pending.length > 0 && visited < 100_000) {
    const current = pending.pop()!;
    if (seen.has(current)) continue;
    seen.add(current);
    visited += 1;
    if (Array.isArray(current)) {
      for (let index = 0; index < current.length; index += 1) {
        const item = current[index];
        if (typeof item === 'string') current[index] = '';
        else if (item !== null && typeof item === 'object') pending.push(item);
      }
      current.length = 0;
      continue;
    }
    if (!isRecord(current)) continue;
    for (const key of Object.keys(current)) {
      const item = current[key];
      if (typeof item === 'string') current[key] = '';
      else if (item !== null && typeof item === 'object') pending.push(item);
    }
  }
}

/**
 * Executes Smile ID Basic KYC (synchronous IDApi endpoint). This path is for
 * identity-number checks; biometric/document-image jobs use Smile ID's separate
 * asynchronous Web API and must use the customer-controlled callback workflow.
 *
 * Raw ID details and the provider response are scrubbed best-effort and are
 * never included in the returned domain result or error message.
 */
export async function submitSmileIdBasicKyc(
  configuration: SmileIdConfiguration,
  input: SmileIdBasicKycInput,
  options: { idTypeRegistry: SmileIdIdTypeRegistry; signal?: AbortSignal; fetcher?: SmileIdFetch; now?: () => Date },
): Promise<SmileIdBasicKycResult> {
  const { countryCode, idType, idNumber } = input;
  const now = options.now ?? (() => new Date());
  const currentTime = now();
  if (!(currentTime instanceof Date) || !Number.isFinite(currentTime.getTime())) throw new SmileIdRequestError();
  if (!options.idTypeRegistry.isEnabled(countryCode, idType) ||
      !/^[A-Z]{2}$/.test(countryCode) || !validText(idType, 64) ||
      !/^[A-Z0-9_-]+$/.test(idType) || !validText(idNumber, 128) ||
      (input.firstName !== undefined && !validText(input.firstName, 128)) ||
      (input.lastName !== undefined && !validText(input.lastName, 128)) ||
      (input.dateOfBirth !== undefined && !validDateOnly(input.dateOfBirth, currentTime)) ||
      (input.gender !== undefined && !['M', 'F', 'O'].includes(input.gender))) {
    throw new SmileIdRequestError();
  }

  const timestamp = currentTime.toISOString();
  const signature = createSmileIdSignature(configuration, timestamp);
  const jobId = randomUUID();
  const userId = randomUUID();
  const requestBody: Record<string, unknown> = {
    partner_id: configuration.partnerId,
    partner_params: { user_id: userId, job_id: jobId, job_type: 5 },
    country: countryCode,
    id_type: idType,
    id_number: idNumber,
    entered: 'true',
    ...signature,
    source_sdk: 'javascript',
    source_sdk_version: '1.0.0',
    ...(input.firstName === undefined ? {} : { first_name: input.firstName }),
    ...(input.lastName === undefined ? {} : { last_name: input.lastName }),
    ...(input.dateOfBirth === undefined ? {} : { dob: input.dateOfBirth }),
    ...(input.gender === undefined ? {} : { gender: input.gender }),
  };

  let providerResponse: Record<string, unknown> | undefined;
  try {
    const fetcher = options.fetcher ?? fetch;
    const requestSignal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(20_000)])
      : AbortSignal.timeout(20_000);
    const response = await fetcher(`${smileIdApiOrigin(configuration.environment)}/v1/id_verification`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(requestBody),
      signal: requestSignal,
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new SmileIdRequestError();
    }
    const parsed: unknown = await readBoundedProviderJson(response);
    if (!isRecord(parsed)) throw new SmileIdRequestError();
    providerResponse = parsed;

    const rawTimestamp = typeof parsed.timestamp === 'string' || typeof parsed.timestamp === 'number'
      ? parsed.timestamp
      : '';
    const responseTimestamp = typeof rawTimestamp === 'number'
      ? new Date(rawTimestamp).toISOString()
      : rawTimestamp;
    const responseSignature = typeof parsed.signature === 'string' ? parsed.signature : '';
    const partnerParams = parsed.PartnerParams;
    const actions = parsed.Actions;
    if (!responseTimestamp || !responseSignature ||
        !verifySmileIdSignature(configuration, rawTimestamp, responseSignature) ||
        !isRecord(partnerParams) || partnerParams.job_id !== jobId ||
        partnerParams.user_id !== userId || typeof parsed.ResultCode !== 'string' ||
        !/^\d{4}$/.test(parsed.ResultCode) || !isRecord(actions)) {
      throw new SmileIdRequestError();
    }

    const verifyAction = actions.Verify_ID_Number;
    const outcome = parsed.ResultCode === '1012' && verifyAction === 'Verified'
      ? 'verified'
      : parsed.ResultCode === '1013' || parsed.ResultCode === '1014'
        ? 'not_verified'
        : 'inconclusive';

    return {
      provider: 'smile-id',
      jobId,
      userId,
      resultCode: parsed.ResultCode,
      outcome,
      checkedAt: new Date(responseTimestamp).toISOString(),
    };
  } catch (error) {
    if (error instanceof SmileIdRequestError) throw error;
    throw new SmileIdRequestError();
  } finally {
    clearStrings(requestBody);
    if (providerResponse) clearStrings(providerResponse);
  }
}
