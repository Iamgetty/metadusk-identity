import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { PersonaWebhookAuthenticationError, verifyPersonaWebhookSignature } from './persona-webhook-auth.js';

const now = 1_799_000_000;
const secretA = 'a'.repeat(48);
const secretB = 'b'.repeat(48);
const body = Buffer.from('{"data":{"type":"event"}}', 'utf8');

function signature(secret: string, timestamp = String(now), payload = body): string {
  const digest = createHmac('sha256', secret).update(timestamp + '.').update(payload).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

test('authenticates exact raw request bytes', () => {
  const result = verifyPersonaWebhookSignature(body, signature(secretA), [secretA], now);
  assert.deepEqual(result, { authenticated: true, signedAt: now });
  assert.throws(() => verifyPersonaWebhookSignature(Buffer.from(body.toString() + ' '), signature(secretA), [secretA], now), PersonaWebhookAuthenticationError);
});

test('accepts either active signature during secret rotation', () => {
  const header = signature(secretA) + ' ' + signature(secretB);
  assert.equal(verifyPersonaWebhookSignature(body, header, [secretB], now).authenticated, true);
  assert.equal(verifyPersonaWebhookSignature(body, header, [secretA, secretB], now).authenticated, true);
});

test('accepts rotated signatures regardless of Persona signature-set ordering', () => {
  const header = signature(secretB) + ' ' + signature(secretA);
  assert.equal(verifyPersonaWebhookSignature(body, header, [secretA], now).authenticated, true);
  assert.equal(verifyPersonaWebhookSignature(body, header, [secretB], now).authenticated, true);
});

test('rejects stale and future timestamps outside the five-minute policy window', () => {
  assert.throws(() => verifyPersonaWebhookSignature(body, signature(secretA, String(now - 301)), [secretA], now), PersonaWebhookAuthenticationError);
  assert.throws(() => verifyPersonaWebhookSignature(body, signature(secretA, String(now + 301)), [secretA], now), PersonaWebhookAuthenticationError);
  assert.equal(verifyPersonaWebhookSignature(body, signature(secretA, String(now - 300)), [secretA], now).authenticated, true);
});

test('rejects malformed headers, mismatched timestamps and invalid signatures', () => {
  assert.throws(() => verifyPersonaWebhookSignature(body, 'v1=bad', [secretA], now), PersonaWebhookAuthenticationError);
  assert.throws(() => verifyPersonaWebhookSignature(body, signature(secretA) + ' ' + signature(secretB, String(now + 1)), [secretA, secretB], now), PersonaWebhookAuthenticationError);
  assert.throws(() => verifyPersonaWebhookSignature(body, signature(secretA).replace(/.$/, '0'), [secretA], now), PersonaWebhookAuthenticationError);
  assert.throws(() => verifyPersonaWebhookSignature(body, signature(secretA), ['short'], now), PersonaWebhookAuthenticationError);
});

test('rejects empty and oversized bodies and excessive rotation entries', () => {
  assert.throws(() => verifyPersonaWebhookSignature(Buffer.alloc(0), signature(secretA), [secretA], now), PersonaWebhookAuthenticationError);
  assert.throws(() => verifyPersonaWebhookSignature(Buffer.alloc(64 * 1024 + 1), signature(secretA), [secretA], now), PersonaWebhookAuthenticationError);
  assert.throws(() => verifyPersonaWebhookSignature(body, signature(secretA), [secretA, secretB, secretA], now), PersonaWebhookAuthenticationError);
});
