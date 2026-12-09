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
const VERIFICATION_STATUSES = new Set(['passed', 'failed', 'canceled']);

export type PersonaInquiryStatus =
  | 'created' | 'started' | 'pending' | 'completed' | 'failed' | 'approved' | 'declined' | 'expired';
export type PersonaVerificationStatus = 'passed' | 'failed' | 'canceled';

export interface PersonaInquiryUpdate {
  eventId: string;
  eventName: string;
  occurredAt: string;
  inquiryId: string;
  stateToken: string;
  status: PersonaInquiryStatus;
  verificationStatuses: readonly PersonaVerificationStatus[];
  verificationCoverageComplete: boolean;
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

/** Parse signed Inquiry events and correlate only the Verification resources linked by Persona. */
export function normalizePersonaInquiryWebhook(payload: unknown): PersonaInquiryUpdate {
  const root = record(payload);
  const eventData = record(root?.data);
  const eventAttributes = record(eventData?.attributes);
  const payloadData = record(eventAttributes?.payload);
  const inquiry = record(payloadData?.data);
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

  const relationships = record(inquiry.relationships);
  const verificationRelationship = record(relationships?.verifications);
  const relationshipData = verificationRelationship?.data;
  const included = payloadData?.included;
  if (relationshipData !== undefined && (!Array.isArray(relationshipData) || relationshipData.length > 32)) {
    throw new PersonaInquiryWebhookEventError();
  }
  if (included !== undefined && (!Array.isArray(included) || included.length > 64)) {
    throw new PersonaInquiryWebhookEventError();
  }

  const linked = Array.isArray(relationshipData) ? relationshipData : [];
  const includedItems = Array.isArray(included) ? included : [];
  const verificationById = new Map<string, { type: string; status: PersonaVerificationStatus }>();
  for (const raw of includedItems) {
    const resource = record(raw);
    if (!resource || typeof resource.type !== 'string' ||
        !/^verification\/[a-z0-9-]+$/.test(resource.type) ||
        typeof resource.id !== 'string' || !/^ver_[A-Za-z0-9]+$/.test(resource.id)) continue;
    const attributes = record(resource.attributes);
    const verificationStatus = attributes?.status;
    if (typeof verificationStatus !== 'string' || !VERIFICATION_STATUSES.has(verificationStatus) ||
        verificationById.has(resource.id)) {
      throw new PersonaInquiryWebhookEventError();
    }
    verificationById.set(resource.id, {
      type: resource.type,
      status: verificationStatus as PersonaVerificationStatus,
    });
  }

  const verificationStatuses: PersonaVerificationStatus[] = [];
  let verificationCoverageComplete = linked.length > 0;
  const linkedIds = new Set<string>();
  for (const raw of linked) {
    const relationship = record(raw);
    if (!relationship || typeof relationship.id !== 'string' ||
        !/^ver_[A-Za-z0-9]+$/.test(relationship.id) ||
        typeof relationship.type !== 'string' ||
        !/^verification\/[a-z0-9-]+$/.test(relationship.type) ||
        linkedIds.has(relationship.id)) {
      throw new PersonaInquiryWebhookEventError();
    }
    linkedIds.add(relationship.id);
    const resource = verificationById.get(relationship.id);
    if (!resource || resource.type !== relationship.type) {
      verificationCoverageComplete = false;
      continue;
    }
    verificationStatuses.push(resource.status);
  }

  return Object.freeze({
    eventId: createHash('sha256').update('persona-inquiry-event:').update(eventId).digest('hex'),
    eventName: eventName as string,
    occurredAt: new Date(createdAt).toISOString(),
    inquiryId,
    stateToken: referenceId,
    status: status as PersonaInquiryStatus,
    verificationStatuses: Object.freeze(verificationStatuses),
    verificationCoverageComplete,
  });
}
