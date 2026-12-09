import test from 'node:test';
import assert from 'node:assert/strict';
import { createMtsCallbackStateToken, relayPersonaTransactionUpdate } from './provider-callback-relay.js';
import type { PersonaTransactionUpdate } from './persona-webhook-event.js';

const key = Buffer.alloc(32, 7);
const now = 1_800_000_000_000;

function stateToken(): string {
  return createMtsCallbackStateToken(key, {
    callbackUrl: 'https://customer.example.com/verification-events',
    callbackSecret: 's'.repeat(64),
    correlationId: 'customer-correlation-42',
    allowedCustomerCallbackHosts: ['customer.example.com'],
    expiresAt: now + 60 * 60 * 1000,
  }, now);
}

function update(status: PersonaTransactionUpdate['status']): PersonaTransactionUpdate {
  return {
    eventId: 'a'.repeat(64),
    occurredAt: new Date(now).toISOString(),
    stateToken: stateToken(),
    status,
  };
}

test('decrypts Persona callback state and relays only the Metadusk event contract', async () => {
  let delivered: Record<string, unknown> | undefined;
  const result = await relayPersonaTransactionUpdate(key, update('approved'), {
    now: () => now,
    fetcher: async (_input, init) => {
      delivered = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(null, { status: 204 });
    },
  });
  assert.equal(result.delivered, true);
  assert.equal(delivered?.type, 'verification.updated');
  assert.equal(delivered?.correlationId, 'customer-correlation-42');
  assert.equal((delivered?.verification as Record<string, unknown>).outcome, 'approved');
  assert.equal(JSON.stringify(delivered).includes('txn_'), false);
});

test('maps all Persona statuses conservatively', async () => {
  const expected = [
    ['created', 'processing', 'pending'],
    ['pending_fallback_inquiry', 'processing', 'pending'],
    ['approved', 'completed', 'approved'],
    ['declined', 'completed', 'rejected'],
    ['needs_review', 'completed', 'review_required'],
    ['errored', 'completed', 'inconclusive'],
  ] as const;
  for (const [status, expectedStatus, expectedOutcome] of expected) {
    let delivered: Record<string, unknown> | undefined;
    await relayPersonaTransactionUpdate(key, update(status), {
      now: () => now,
      fetcher: async (_input, init) => {
        delivered = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(null, { status: 204 });
      },
    });
    const verification = delivered?.verification as Record<string, unknown>;
    assert.equal(verification.status, expectedStatus);
    assert.equal(verification.outcome, expectedOutcome);
  }
});

test('does not acknowledge customer callback delivery failures', async () => {
  await assert.rejects(
    relayPersonaTransactionUpdate(key, update('approved'), {
      now: () => now,
      fetcher: async () => new Response(null, { status: 503 }),
    }),
  );
});

test('rejects webhook events outside the bounded provider event-age policy', async () => {
  const base = update('approved');
  await assert.rejects(relayPersonaTransactionUpdate(key, {
    ...base,
    occurredAt: new Date(now + 5 * 60 * 1000 + 1).toISOString(),
  }, { now: () => now, fetcher: async () => new Response(null, { status: 204 }) }));

  await assert.rejects(relayPersonaTransactionUpdate(key, {
    ...base,
    occurredAt: new Date(now - 24 * 60 * 60 * 1000 - 1).toISOString(),
  }, { now: () => now, fetcher: async () => new Response(null, { status: 204 }) }));
});

test('accepts event timestamps exactly at the documented local policy boundaries', async () => {
  for (const occurredAt of [
    new Date(now + 5 * 60 * 1000).toISOString(),
    new Date(now - 24 * 60 * 60 * 1000).toISOString(),
  ]) {
    let delivered = false;
    await relayPersonaTransactionUpdate(key, { ...update('created'), occurredAt }, {
      now: () => now,
      fetcher: async () => {
        delivered = true;
        return new Response(null, { status: 204 });
      },
    });
    assert.equal(delivered, true);
  }
});

