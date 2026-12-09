import { createHash } from 'node:crypto';

const STATE_TOKEN = /^[A-Za-z0-9_-]{40,2048}$/;

export type PersonaInquiryStatus =
  | 'created' | 'pending' | 'completed' | 'failed' | 'expired'
  | 'approved' | 'declined' | 'needs_review';

export interface PersonaInquiryUpdate {
  eventId: string;
  occurredAt: string;
  inquiryId: string;
  stateToken: string;
  status: PersonaInquiryStatus;
}

const EVENT_STATUS: Readonly<Record<string, PersonaInquiryStatus>> = Object.freeze({
  'inquiry.created': 'created',
  'inquiry.started': 'pending',
  'inquiry.completed': 'completed',
  'inquiry.failed': 'failed',
  'inquiry.expired': 'expired',
  'inquiry.approved': 'approved',
  'inquiry.declined': 'declined',
  'inquiry.marked-for-review': 'needs_review',
});

export class PersonaInquiryWebhookEventError extends Error {
  constructor() {
    super('The verification update could not be processed.');
    this.name = 'PersonaInquiryWebhookEventError';
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** Parse Persona Inquiry lifecycle events only after raw-body signature verification. */
export function normalizePersonaInquiryWebhook(payload: unknown): PersonaInquiryUpdate {
  const root = record(payload);
  const eventData = record(root?.data);
  const eventAttributes = record(eventData?.attributes);
  const inquiry = record(record(eventAttributes?.payload)?.data);
  const inquiryAttributes = record(inquiry?.attributes);
  const eventId = eventData?.id;
  const eventName = eventAttributes?.name;
  const status = typeof eventName === 'string' ? EVENT_STATUS[eventName] : undefined;
  const inquiryId = inquiry?.id;
  const referenceId = inquiryAttributes?.['reference-id'];
  const createdAt = eventAttributes?.['created-at'];

  if (eventData?.type !== 'event' ||
      typeof eventId !== 'string' || !/^evt_[A-Za-z0-9]+$/.test(eventId) ||
      !status || inquiry?.type !== 'inquiry' ||
      typeof inquiryId !== 'string' || !/^inq_[A-Za-z0-9]+$/.test(inquiryId) ||
      typeof referenceId !== 'string' || !STATE_TOKEN.test(referenceId) ||
      typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) {
    throw new PersonaInquiryWebhookEventError();
  }

  return Object.freeze({
    eventId: createHash('sha256').update('persona-inquiry-event:').update(eventId).digest('hex'),
    occurredAt: new Date(createdAt).toISOString(),
    inquiryId,
    stateToken: referenceId,
    status,
  });
}
