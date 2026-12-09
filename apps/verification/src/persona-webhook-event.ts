import { createHash } from 'node:crypto';
const STATE_TOKEN = /^[A-Za-z0-9_-]{40,2048}$/;

export type PersonaTransactionStatus = 'created' | 'pending_fallback_inquiry' | 'approved' | 'declined' | 'needs_review' | 'errored';

export interface PersonaTransactionUpdate {
  eventId: string;
  occurredAt: string;
  /** Encrypted, self-contained callback state supplied as Persona reference_id. */
  stateToken: string;
  status: PersonaTransactionStatus;
}
const STATUSES = new Set(['created', 'pending_fallback_inquiry', 'approved', 'declined', 'needs_review', 'errored']);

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
export function normalizePersonaTransactionWebhook(payload: unknown): PersonaTransactionUpdate {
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
      typeof referenceId !== 'string' || !STATE_TOKEN.test(referenceId) ||
      typeof status !== 'string' || !STATUSES.has(status) ||
      typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) {
    throw new PersonaWebhookEventError();
  }

  // Keep the encrypted state token separate from the customer correlation ID.
  // The MTS relay must authenticate/decrypt it before creating a customer event.
  const normalizedEventId = createHash('sha256').update('persona-event:').update(eventId).digest('hex');
  return Object.freeze({
    eventId: normalizedEventId,
    occurredAt: new Date(createdAt).toISOString(),
    stateToken: referenceId,
    status: status as PersonaTransactionStatus,
  });
}
