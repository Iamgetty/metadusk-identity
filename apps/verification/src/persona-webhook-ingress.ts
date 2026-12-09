import { verifyPersonaWebhookSignature } from './persona-webhook-signature.js';
import { normalizePersonaTransactionWebhook } from './persona-webhook-event.js';
import type { PersonaTransactionUpdate } from './persona-webhook-event.js';

export class PersonaWebhookAuthenticationError extends Error {
  constructor() {
    super('The verification update could not be authenticated.');
    this.name = 'PersonaWebhookAuthenticationError';
  }
}

/**
 * Authenticate the exact raw bytes before decoding or parsing the event. The
 * caller owns and must clear the raw body buffer after this function settles.
 */
export function authenticateAndNormalizePersonaWebhook(
  rawBody: Uint8Array,
  signatureHeader: string,
  webhookSecret: string | Uint8Array,
  nowSeconds = Math.floor(Date.now() / 1000),
): PersonaTransactionUpdate {
  if (!verifyPersonaWebhookSignature(rawBody, signatureHeader, webhookSecret, nowSeconds)) {
    throw new PersonaWebhookAuthenticationError();
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(rawBody);
    const payload: unknown = JSON.parse(text);
    return normalizePersonaTransactionWebhook(payload);
  } catch {
    throw new PersonaWebhookAuthenticationError();
  }
}
