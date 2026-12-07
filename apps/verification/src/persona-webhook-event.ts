import { createHash } from 'node:crypto';
import type { MtsVerificationEvent } from './provider-callback-relay.js';

const REFERENCE_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const STATUSES = new Set(['created', 'approved', 'declined', 'needs_review', 'errored']);

export class PersonaWebhookEventError extends Error {
  constructor() {
    super('The verification update could not be processed.');
    this.name = 'PersonaWebhookEventError';
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/**
 * Parse only Persona transaction.status-updated events. The caller must verify
 * Persona-Signature against the original raw bytes before calling this mapper.
 * No provider payload, provider resource ID, or identity field is returned.
 */
export function normalizePersonaTransactionWebhook(payload: unknown): MtsVerificationEvent {
  const root = record(payload);
  const eventData = record(root?.data);
  const eventAttributes = record(eventData?.attributes);
  const transaction = record(record(eventAttributes?.payload)?.data);
  const transactionAttributes = record(transaction?.attributes);

  const eventId = eventData?.id;
  const eventName = eventAttributes?.name;
  const transactionType = transaction?.type;
  const referenceId = transactionAttributes?.['reference-id'];
  const status = transactionAttributes?.status;
  const createdAt = eventAttributes?.['created-at'];

  if (root?.data === undefined || eventData?.type !== 'event' ||
      typeof eventId !== 'string' || !/^evt_[A-Za-z0-9]+$/.test(eventId) ||
      eventName !== 'transaction.status-updated' || transactionType !== 'transaction' ||
      typeof referenceId !== 'string' || !REFERENCE_ID.test(referenceId) ||
      typeof status !== 'string' || !STATUSES.has(status) ||
      typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) {
    throw new PersonaWebhookEventError();
  }

  let outcome: MtsVerificationEvent['verification']['outcome'];
  let verificationStatus: MtsVerificationEvent['verification']['status'];
  if (status === 'created') {
    outcome = 'pending';
    verificationStatus = 'processing';
  } else if (status === 'approved') {
    outcome = 'approved';
    verificationStatus = 'completed';
  } else if (status === 'declined') {
    outcome = 'rejected';
    verificationStatus = 'completed';
  } else if (status === 'needs_review') {
    outcome = 'review_required';
    verificationStatus = 'completed';
  } else {
    outcome = 'inconclusive';
    verificationStatus = 'completed';
  }

  // Hash the upstream event ID so the customer's event identifier is opaque and
  // deterministic across Persona webhook retries.
  const normalizedEventId = createHash('sha256').update('persona-event:').update(eventId).digest('hex');
  return Object.freeze({
    apiVersion: 'v1',
    eventId: normalizedEventId,
    type: 'verification.updated',
    occurredAt: new Date(createdAt).toISOString(),
    correlationId: referenceId,
    verification: Object.freeze({
      status: verificationStatus,
      outcome,
      checks: Object.freeze([]),
    }),
  });
}
