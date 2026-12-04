import type { SmileIdConfiguration } from './smile-id-auth.js';
import { verifySmileIdSignature } from './smile-id-auth.js';

const SAFE_ACTIONS = new Set([
  'Verify_ID_Number',
  'Return_Personal_Info',
  'Selfie_Check',
  'Liveness_Check',
  'Human_Review_Liveness_Check',
  'Selfie_To_ID_Card_Compare',
  'Selfie_To_ID_Authority_Compare',
  'Register_Selfie',
  'Selfie_Provided',
  'Selfie_To_Registered_Selfie_Compare',
  'Human_Review_Selfie_Check',
  'Human_Review_Compare',
  'Human_Review_Update_Selfie',
  'Update_Registered_Selfie_On_File',
]);
const SAFE_ACTION_VALUES = new Set([
  'Verified', 'Returned', 'Passed', 'Failed', 'Under Review',
  'Unable To Determine', 'Not Applicable', 'Approved', 'Rejected',
  'Provisionally Approved', 'Completed',
]);

export interface NormalizedSmileIdCallback {
  provider: 'smile-id';
  jobId: string;
  userId: string;
  jobType: 2 | 4;
  /** Opaque customer-supplied correlation key echoed through PartnerParams when preserved by the provider. */
  correlationId?: string;
  smileJobId?: string;
  resultCode: string;
  final: boolean;
  timestamp: string;
  actions: Readonly<Record<string, string>>;
  unrecognizedActionCount: number;
}

export class SmileIdCallbackValidationError extends Error {
  constructor() {
    super('The Smile ID callback is invalid or its signature could not be verified.');
    this.name = 'SmileIdCallbackValidationError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function boundedIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 &&
    value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}

/**
 * Verify and normalize a Smile ID callback without retaining its payload or PII.
 * The caller/customer remains responsible for durable correlation, replay
 * protection and idempotency in its own database or queue.
 */
export function normalizeSmileIdCallback(
  configuration: Pick<SmileIdConfiguration, 'partnerId' | 'apiKey'>,
  payload: unknown,
): NormalizedSmileIdCallback {
  if (!isRecord(payload) || !isRecord(payload.PartnerParams) ||
      !isRecord(payload.Actions) || Object.keys(payload.Actions).length > 64 ||
      !boundedIdentifier(payload.PartnerParams.job_id) ||
      !boundedIdentifier(payload.PartnerParams.user_id) ||
      (payload.PartnerParams.job_type !== 2 && payload.PartnerParams.job_type !== '2' &&
       payload.PartnerParams.job_type !== 4 && payload.PartnerParams.job_type !== '4') ||
      (payload.SmileJobID !== undefined && !boundedIdentifier(payload.SmileJobID)) ||
      typeof payload.ResultCode !== 'string' || !/^\d{4}$/.test(payload.ResultCode) ||
      typeof payload.timestamp !== 'string' || payload.timestamp.length < 1 || payload.timestamp.length > 64 ||
      typeof payload.signature !== 'string' || payload.signature.length > 256 ||
      !Number.isFinite(Date.parse(payload.timestamp)) ||
      Object.entries(payload.Actions).some(([key, value]) =>
        key.length > 64 || typeof value !== 'string' || value.length > 64) ||
      (payload.IsFinalResult !== 'true' && payload.IsFinalResult !== 'false' &&
       payload.IsFinalResult !== true && payload.IsFinalResult !== false) ||
      !verifySmileIdSignature(configuration, payload.timestamp, payload.signature)) {
    throw new SmileIdCallbackValidationError();
  }

  const correlationId = payload.PartnerParams.customer_correlation_id;
  if (correlationId !== undefined && !boundedIdentifier(correlationId)) {
    throw new SmileIdCallbackValidationError();
  }

  const actions: Record<string, string> = {};
  let unrecognizedActionCount = 0;
  for (const [key, value] of Object.entries(payload.Actions)) {
    if (SAFE_ACTIONS.has(key) && SAFE_ACTION_VALUES.has(value as string)) actions[key] = value as string;
    else unrecognizedActionCount += 1;
  }

  return Object.freeze({
    provider: 'smile-id',
    jobId: payload.PartnerParams.job_id,
    userId: payload.PartnerParams.user_id,
    jobType: Number(payload.PartnerParams.job_type) as 2 | 4,
    ...(typeof correlationId === 'string' ? { correlationId } : {}),
    ...(typeof payload.SmileJobID === 'string' ? { smileJobId: payload.SmileJobID } : {}),
    resultCode: payload.ResultCode,
    final: payload.IsFinalResult === 'true' || payload.IsFinalResult === true,
    timestamp: payload.timestamp,
    actions: Object.freeze(actions),
    unrecognizedActionCount,
  });
}
