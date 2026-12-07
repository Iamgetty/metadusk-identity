import { createHmac } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticateAndNormalizePersonaWebhook, PersonaWebhookAuthenticationError } from './persona-webhook-ingress.js';

const secret = 'c'.repeat(64);
const now = 1_800_000_000;
const body = Buffer.from(JSON.stringify({
  data: {
    type: 'event',
    id: 'evt_3KqH4xVnR2bPmYwL9sTgD3cE',
    attributes: {
      name: 'transaction.status-updated',
      'created-at': '2026-12-07T12:00:00.000Z',
      payload: { data: { type: 'transaction', attributes: {
        status: 'approved', 'reference-id': 'A'.repeat(256),
      } } },
    },
  },
}));

function signature(bytes: Uint8Array): string {
  const digest = createHmac('sha256', secret).update(String(now)).update('.').update(bytes).digest('hex');
  return `t=${now},v1=${digest}`;
}

test('authenticates exact raw bytes before returning a normalized event', () => {
  const event = authenticateAndNormalizePersonaWebhook(body, signature(body), secret, now);
  assert.equal(event.status, 'approved');
  assert.equal(event.stateToken, 'A'.repeat(256));
});

test('rejects altered bytes and invalid signatures', () => {
  const changed = Buffer.from(body);
  const changedIndex = changed.length - 2;
  changed[changedIndex] = changed[changedIndex]! ^ 1;
  assert.throws(() => authenticateAndNormalizePersonaWebhook(changed, signature(body), secret, now), PersonaWebhookAuthenticationError);
  assert.throws(() => authenticateAndNormalizePersonaWebhook(body, 'invalid', secret, now), PersonaWebhookAuthenticationError);
});

test('rejects signed malformed JSON and invalid UTF-8', () => {
  const malformed = Buffer.from('{bad json');
  assert.throws(() => authenticateAndNormalizePersonaWebhook(malformed, signature(malformed), secret, now), PersonaWebhookAuthenticationError);
  const invalidUtf8 = Buffer.from([0xff, 0xfe, 0xfd]);
  assert.throws(() => authenticateAndNormalizePersonaWebhook(invalidUtf8, signature(invalidUtf8), secret, now), PersonaWebhookAuthenticationError);
});
