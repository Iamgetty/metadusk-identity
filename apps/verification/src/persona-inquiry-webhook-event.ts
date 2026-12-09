import { createHash } from 'node:crypto';

const STATE_TOKEN = /^[A-Za-z0-9_-]{1,2048}$/;
const INQUIRY_EVENTS = new Set([
  'inquiry.created', 'inquiry.started', 'inquiry.expired', 'inquiry.transitioned',
  'inquiry.completed', 'inquiry.failed', 'inquiry.marked-for-review',
  'inquiry.approved', 'inquiry.declined', 'inquiry.escalated',
]);
const INQUIRY_STATUSES = new Set([
  'created', 'started', 'pending', 'completed', 'failed', 'approved', 'declined', 'expired',
]);

export type PersonaInquiryStatus =
  | 'created' | 'started' | 'pending' | 'completed' | 'failed' | 'approved' | 'declined' | 'expired';

export interface PersonaInquiryUpdate {
  eventId: string;
  occurredAt: string;
  inquiryId: string;
  stateToken: string;
  status: PersonaInquiryStatus;
}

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

/** Parse documented Persona Inquiry events only after raw-body signature verification. */
export function normalizePersonaInquiryWebhook(payload: unknown): PersonaInquiryUpdate {
  const root = record(payload);
  const eventData = record(root?.data);
  const eventAttributes = record(eventData?.attributes);
  const inquiry = record(record(eventAttributes?.payload)?.data);
  const inquiryAttributes = record(inquiry?.attributes);
  const eventId = eventData?.id;
  const eventName = eventAttributes?.name;
  const inquiryId = inquiry?.id;
  const referenceId = inquiryAttributes?.['reference-id'];
  const status = inquiryAttributes?.status;
  const createdAt = eventAttributes?.['created-at'];

  if (eventData?.type !== 'event' ||
      typeof eventId !== 'string' || !/^evt_[A-Za-z0-9]+$/.test(eventId) ||
      typeof eventName !== 'string' || !INQUIRY_EVENTS.has(eventName) ||
      inquiry?.type !== 'inquiry' ||
      typeof inquiryId !== 'string' || !/^inq_[A-Za-z0-9]+$/.test(inquiryId) ||
      typeof referenceId !== 'string' || !STATE_TOKEN.test(referenceId) ||
      typeof status !== 'string' || !INQUIRY_STATUSES.has(status) ||
      typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) {
    throw new PersonaInquiryWebhookEventError();
  }

  return Object.freeze({
    eventId: createHash('sha256').update('persona-inquiry-event:').update(eventId).digest('hex'),
    occurredAt: new Date(createdAt).toISOString(),
    inquiryId,
    stateToken: referenceId,
    status: status as PersonaInquiryStatus,
  });
}
