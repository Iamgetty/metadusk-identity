import { createHmac } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyPersonaWebhookSignature } from './persona-webhook-signature.js';

const secret = 'a'.repeat(64);
const body = Buffer.from('{"data":{"type":"event","id":"evt_test"}}', 'utf8');
const now = 1_800_000_000;

function signature(timestamp: number, key = secret): string {
  const digest = createHmac('sha256', key)
    .update(String(timestamp), 'utf8')
    .update('.', 'utf8')
    .update(body)
    .digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

test('accepts a valid signature over the exact raw body', () => {
  assert.equal(verifyPersonaWebhookSignature(body, signature(now), secret, now), true);
});

test('accepts any valid signature during overlapping secret rotation', () => {
  const oldSecret = 'b'.repeat(64);
  const header = `${signature(now, oldSecret)} ${signature(now)}`;
  assert.equal(verifyPersonaWebhookSignature(body, header, secret, now), true);
});

test('rejects a modified body', () => {
  assert.equal(verifyPersonaWebhookSignature(Buffer.from('{"different":true}'), signature(now), secret, now), false);
});

test('rejects stale and future timestamps outside tolerance', () => {
  assert.equal(verifyPersonaWebhookSignature(body, signature(now - 301), secret, now), false);
  assert.equal(verifyPersonaWebhookSignature(body, signature(now + 301), secret, now), false);
});

test('rejects malformed headers and weak secrets', () => {
  assert.equal(verifyPersonaWebhookSignature(body, 'not-a-signature', secret, now), false);
  assert.equal(verifyPersonaWebhookSignature(body, signature(now), 'short', now), false);
  assert.equal(verifyPersonaWebhookSignature(body, `${signature(now)} ${signature(now)} ${signature(now)} ${signature(now)} ${signature(now)}`, secret, now), false);
});

test('rejects oversized payloads and invalid timestamp configuration', () => {
  assert.equal(verifyPersonaWebhookSignature(Buffer.alloc(65 * 1024), signature(now), secret, now), false);
  assert.equal(verifyPersonaWebhookSignature(body, signature(now), secret, Number.NaN), false);
});
