import { createHash } from 'node:crypto';
import type { PersonaTransactionUpdate } from './persona-webhook-event.js';
import { PersonaWebhookEventError } from './persona-webhook-event.js';

const STATE_TOKEN = /^[A-Za-z0-9_-]{40,2048}$/;
const EVENT_STATUS: Readonly<Record<string, PersonaTransactionUpdate['status']>> = Object.freeze({
  'inquiry.created': 'created',
  'inquiry.started': 'pending_fallback_inquiry',
  'inquiry.completed': 'needs_review',
  'inquiry.marked-for-review': 'needs_review',
  'inquiry.approved': 'approved',
  'inquiry.declined': 'declined',
  'inquiry.failed': 'errored',
  'inquiry.expired': 'errored',
});

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

/** Normalize authenticated Persona Dynamic Flow Inquiry events. Completion is not approval. */
export function normalizePersonaInquiryWebhook(payload: unknown): PersonaTransactionUpdate {
  const root = record(payload);
  const eventData = record(root?.data);
  const eventAttributes = record(eventData?.attributes);
  const inquiry = record(record(eventAttributes?.payload)?.data);
  const inquiryAttributes = record(inquiry?.attributes);
  const eventId = eventData?.id;
  const eventName = eventAttributes?.name;
  const referenceId = inquiryAttributes?.['reference-id'];
  const status = inquiryAttributes?.status;
  const createdAt = eventAttributes?.['created-at'];
  const mappedStatus = typeof eventName === 'string' ? EVENT_STATUS[eventName] : undefined;
  if (eventData?.type !== 'event' || typeof eventId !== 'string' || !/^evt_[A-Za-z0-9]+$/.test(eventId) ||
      typeof eventName !== 'string' || !mappedStatus || inquiry?.type !== 'inquiry' ||
      typeof inquiry.id !== 'string' || !/^inq_[A-Za-z0-9]+$/.test(inquiry.id) ||
      typeof referenceId !== 'string' || !STATE_TOKEN.test(referenceId) ||
      typeof status !== 'string' || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) {
    throw new PersonaWebhookEventError();
  }
  const expected: Readonly<Record<string, readonly string[]>> = {
    'inquiry.created': ['created'], 'inquiry.started': ['pending'],
    'inquiry.completed': ['completed'], 'inquiry.marked-for-review': ['needs_review'],
    'inquiry.approved': ['approved'], 'inquiry.declined': ['declined'],
    'inquiry.failed': ['failed'], 'inquiry.expired': ['expired'],
  };
  if (!expected[eventName]?.includes(status)) throw new PersonaWebhookEventError();
  return Object.freeze({
    eventId: createHash('sha256').update('persona-inquiry-event:').update(eventId).digest('hex'),
    occurredAt: new Date(createdAt).toISOString(),
    stateToken: referenceId,
    status: mappedStatus,
  });
}
