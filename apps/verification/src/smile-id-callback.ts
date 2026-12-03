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
  resultCode: string;
  final: boolean;
  timestamp: string;
  actions: Readonly<Record<string, string>>;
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
      !isRecord(payload.Actions) ||
      !boundedIdentifier(payload.PartnerParams.job_id) ||
      !boundedIdentifier(payload.PartnerParams.user_id) ||
      typeof payload.ResultCode !== 'string' || !/^\d{4}$/.test(payload.ResultCode) ||
      typeof payload.timestamp !== 'string' ||
      typeof payload.signature !== 'string' ||
      (payload.IsFinalResult !== 'true' && payload.IsFinalResult !== 'false' &&
       payload.IsFinalResult !== true && payload.IsFinalResult !== false) ||
      !verifySmileIdSignature(configuration, payload.timestamp, payload.signature)) {
    throw new SmileIdCallbackValidationError();
  }

  const actions: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload.Actions)) {
    if (SAFE_ACTIONS.has(key) && typeof value === 'string' && SAFE_ACTION_VALUES.has(value)) {
      actions[key] = value;
    }
  }

  return Object.freeze({
    provider: 'smile-id',
    jobId: payload.PartnerParams.job_id,
    userId: payload.PartnerParams.user_id,
    resultCode: payload.ResultCode,
    final: payload.IsFinalResult === 'true' || payload.IsFinalResult === true,
    timestamp: payload.timestamp,
    actions: Object.freeze(actions),
  });
}
