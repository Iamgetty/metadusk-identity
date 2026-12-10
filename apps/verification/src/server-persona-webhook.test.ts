import { createHmac } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVerificationServer, type ProviderCallbackRelayRuntime } from './server.js';
import { createMtsCallbackStateToken } from './provider-callback-relay.js';
import { loadConfiguredVerificationRuntimeFromAws } from './server.js';

const webhookSecret = 'persona-webhook-test-secret-'.padEnd(48, 'x');
const callbackSecret = 'customer-callback-test-secret-'.padEnd(48, 'y');
const encryptionKey = Buffer.alloc(32, 19);

async function withServer(
  callbackRelay: ProviderCallbackRelayRuntime | undefined,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  const server = createVerificationServer(undefined, callbackRelay);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
}

function signedPayload(stateToken: string): { body: Buffer; signature: string } {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = Buffer.from(JSON.stringify({
    data: {
      type: 'event',
      id: 'evt_MtsPersonaWebhookIntegration1',
      attributes: {
        name: 'transaction.status-updated',
        'created-at': new Date().toISOString(),
        payload: {
          data: {
            type: 'transaction',
            attributes: { status: 'approved', 'reference-id': stateToken },
          },
        },
      },
    },
  }));
  const digest = createHmac('sha256', webhookSecret).update(timestamp).update('.').update(body).digest('hex');
  return { body, signature: `t=${timestamp},v1=${digest}` };
}


function signedWorkflowRunPayload(): { body: Buffer; signature: string } {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = Buffer.from(JSON.stringify({
    data: {
      type: 'event',
      id: 'evt_MtsPersonaWorkflowRun1',
      attributes: {
        name: 'workflow-run.completed',
        'created-at': new Date().toISOString(),
        payload: {
          data: {
            type: 'workflow-run',
            id: 'wfr_MtsPersonaWorkflowRun1',
            attributes: { status: 'completed' },
          },
        },
      },
    },
  }));
  const digest = createHmac('sha256', webhookSecret).update(timestamp).update('.').update(body).digest('hex');
  return { body, signature: `t=${timestamp},v1=${digest}` };
}

function callbackRuntime(fetcher: typeof fetch): ProviderCallbackRelayRuntime {
  return {
    encryptionKey,
    personaWebhookSecrets: [webhookSecret],
    fetcher,
  };
}

test('Persona webhook route fails closed when webhook callback runtime is absent', async () => {
  await withServer(undefined, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, { method: 'POST' });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'webhook_unavailable');
  });
});

test('Persona webhook route fails closed when signing secrets are not configured', async () => {
  await withServer({ encryptionKey }, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, { method: 'POST' });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'webhook_unavailable');
  });
});

test('Persona webhook ingress remains disabled under the production no-persistence policy', async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const server = createVerificationServer(undefined, {
    encryptionKey,
    personaWebhookSecrets: [webhookSecret],
    fetcher: async () => new Response(null, { status: 204 }),
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/internal/persona/webhooks`, { method: 'POST' });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'webhook_unavailable');
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test('Persona webhook route rejects non-POST methods', async () => {
  await withServer({ encryptionKey, personaWebhookSecrets: [webhookSecret] }, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, { method: 'GET' });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'POST');
  });
});

test('Persona webhook route authenticates raw bytes before attempting JSON parsing', async () => {
  let relayCalls = 0;
  const relay = callbackRuntime(async () => {
    relayCalls += 1;
    return new Response(null, { status: 204 });
  });
  await withServer(relay, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'persona-signature': 'invalid' },
      body: '{not-json',
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'webhook_unauthenticated');
    assert.equal(relayCalls, 0);
  });
});

test('Persona webhook route relays a valid signed event through the injected test transport', async () => {
  let deliveredUrl = '';
  let deliveredBody = '';
  let deliveredSignature = '';
  const relay = callbackRuntime(async (input, init) => {
    deliveredUrl = String(input);
    deliveredBody = String(init?.body);
    deliveredSignature = new Headers(init?.headers).get('x-metadusk-event-signature') ?? '';
    return new Response(null, { status: 204 });
  });
  // Create a valid encrypted destination token without making any network request.
  const now = Date.now();
  const stateToken = createMtsCallbackStateToken(encryptionKey, {
    callbackUrl: 'https://tenant-callback.example.test/events',
    callbackSecret,
    correlationId: 'test-correlation-02',
    allowedCustomerCallbackHosts: ['tenant-callback.example.test'],
    expiresAt: now + 60 * 60 * 1000,
  }, now);
  const signed = signedPayload(stateToken);
  await withServer(relay, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'persona-signature': signed.signature },
      body: new Uint8Array(signed.body),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'accepted');
  });
  assert.equal(deliveredUrl, 'https://tenant-callback.example.test/events');
  const event = JSON.parse(deliveredBody) as { type: string; correlationId: string; verification: { outcome: string } };
  assert.equal(event.type, 'verification.updated');
  assert.equal(event.correlationId, 'test-correlation-02');
  assert.equal(event.verification.outcome, 'approved');
  assert.ok(deliveredSignature.length > 20);
});

test('Persona webhook route returns retryable 503 when tenant delivery fails', async () => {
  const relay = callbackRuntime(async () => new Response(null, { status: 503 }));
  const now = Date.now();
  const stateToken = createMtsCallbackStateToken(encryptionKey, {
    callbackUrl: 'https://tenant-callback.example.test/events',
    callbackSecret,
    correlationId: 'test-correlation-03',
    allowedCustomerCallbackHosts: ['tenant-callback.example.test'],
    expiresAt: now + 60 * 60 * 1000,
  }, now);
  const signed = signedPayload(stateToken);
  await withServer(relay, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'persona-signature': signed.signature },
      body: new Uint8Array(signed.body),
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('retry-after'), '2');
    assert.equal((await response.json()).error.code, 'webhook_delivery_unavailable');
  });
});

test('Persona webhook route rejects bodies above the 64 KiB limit', async () => {
  const relay = callbackRuntime(async () => {
    throw new Error('Oversized body must never reach tenant delivery.');
  });
  await withServer(relay, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'persona-signature': 'invalid' },
      body: JSON.stringify({ padding: 'x'.repeat(65 * 1024) }),
    });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).error.code, 'webhook_too_large');
  });
});

test('signed malformed JSON is rejected after signature verification without relay', async () => {
  let relayCalls = 0;
  const relay = callbackRuntime(async () => {
    relayCalls += 1;
    return new Response(null, { status: 204 });
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = Buffer.from('{malformed');
  const digest = createHmac('sha256', webhookSecret).update(timestamp).update('.').update(body).digest('hex');
  await withServer(relay, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'persona-signature': `t=${timestamp},v1=${digest}` },
      body,
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'invalid_webhook');
    assert.equal(relayCalls, 0);
  });
});


test('AWS Persona Secrets Manager integration is opt-in and does not change default composition', async () => {
  const configured = await loadConfiguredVerificationRuntimeFromAws({ NODE_ENV: 'test' } as NodeJS.ProcessEnv);
  assert.equal(configured.runtime, undefined);
  assert.equal(configured.callbackRelay, undefined);
});

test('AWS production Persona secrets cannot be loaded outside production mode', async () => {
  await assert.rejects(
    loadConfiguredVerificationRuntimeFromAws({
      NODE_ENV: 'test',
      METADUSK_PERSONA_AWS_SECRETS_ENABLED: 'true',
    } as NodeJS.ProcessEnv),
    /only be loaded by the production runtime/,
  );
});

test('AWS Persona Secrets Manager feature flag rejects invalid values', async () => {
  await assert.rejects(
    loadConfiguredVerificationRuntimeFromAws({
      NODE_ENV: 'production',
      METADUSK_PERSONA_AWS_SECRETS_ENABLED: 'yes',
    } as NodeJS.ProcessEnv),
    /must be true or false/,
  );
});


test('Persona webhook route accepts the active signing key during two-key rotation', async () => {
  let relayCalls = 0;
  const previousSecret = 'persona-webhook-previous-secret-'.padEnd(48, 'p');
  const relay: ProviderCallbackRelayRuntime = {
    encryptionKey,
    personaWebhookSecrets: [previousSecret, webhookSecret],
    fetcher: async () => {
      relayCalls += 1;
      return new Response(null, { status: 204 });
    },
  };
  const now = Date.now();
  const stateToken = createMtsCallbackStateToken(encryptionKey, {
    callbackUrl: 'https://tenant-callback.example.test/events',
    callbackSecret,
    correlationId: 'rotation-correlation',
    allowedCustomerCallbackHosts: ['tenant-callback.example.test'],
    expiresAt: now + 60 * 60 * 1000,
  }, now);
  const signed = signedPayload(stateToken);
  await withServer(relay, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'persona-signature': signed.signature },
      body: new Uint8Array(signed.body),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'accepted');
  });
  assert.equal(relayCalls, 1);
});

test('Persona webhook route rejects a correctly shaped signature outside the five-minute freshness window', async () => {
  let relayCalls = 0;
  const relay = callbackRuntime(async () => {
    relayCalls += 1;
    return new Response(null, { status: 204 });
  });
  const timestamp = String(Math.floor(Date.now() / 1000) - 301);
  const body = Buffer.from(JSON.stringify({ data: { type: 'event' } }));
  const digest = createHmac('sha256', webhookSecret).update(timestamp).update('.').update(body).digest('hex');
  await withServer(relay, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'persona-signature': `t=${timestamp},v1=${digest}` },
      body,
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'webhook_unauthenticated');
    assert.equal(relayCalls, 0);
  });
});


test('duplicate Persona delivery preserves the stable customer event ID but is not internally deduplicated', async () => {
  const deliveredEventIds: string[] = [];
  const relay = callbackRuntime(async (_input, init) => {
    deliveredEventIds.push(new Headers(init?.headers).get('x-metadusk-event-id') ?? '');
    return new Response(null, { status: 204 });
  });
  const now = Date.now();
  const stateToken = createMtsCallbackStateToken(encryptionKey, {
    callbackUrl: 'https://tenant-callback.example.test/events',
    callbackSecret,
    correlationId: 'duplicate-delivery-correlation',
    allowedCustomerCallbackHosts: ['tenant-callback.example.test'],
    expiresAt: now + 60 * 60 * 1000,
  }, now);
  const signed = signedPayload(stateToken);
  await withServer(relay, async baseUrl => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'persona-signature': signed.signature },
        body: new Uint8Array(signed.body),
      });
      assert.equal(response.status, 200);
    }
  });
  assert.equal(deliveredEventIds.length, 2);
  assert.ok(deliveredEventIds[0]!.length > 20);
  assert.equal(deliveredEventIds[0], deliveredEventIds[1]);
});


function signedInquiryPayload(
  stateToken: string,
  eventName = 'inquiry.approved',
  verificationStatuses: readonly ('passed' | 'failed' | 'canceled')[] = ['passed', 'passed'],
): { body: Buffer; signature: string } {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const ids = ['ver_GovernmentId123', 'ver_Selfie123'];
  const types = ['verification/government-id', 'verification/selfie'];
  const body = Buffer.from(JSON.stringify({
    data: {
      type: 'event',
      id: 'evt_MtsPersonaInquiryWebhook1',
      attributes: {
        name: eventName,
        'created-at': new Date().toISOString(),
        payload: {
          data: {
            type: 'inquiry',
            id: 'inq_MtsPersonaInquiry123',
            attributes: {
              status: eventName === 'inquiry.declined' ? 'declined' :
                eventName === 'inquiry.marked-for-review' ? 'pending' : 'approved',
              'reference-id': stateToken,
            },
            relationships: { verifications: { data: ids.map((id, index) => ({ id, type: types[index] })) } },
          },
          included: ids.slice(0, verificationStatuses.length).map((id, index) => ({
            id,
            type: types[index],
            attributes: { status: verificationStatuses[index] },
          })),
        },
      },
    },
  }));
  const digest = createHmac('sha256', webhookSecret).update(timestamp).update('.').update(body).digest('hex');
  return { body, signature: `t=${timestamp},v1=${digest}` };
}

test('Persona webhook route processes Inquiry events and requires linked Verification evidence for approval', async () => {
  const now = Date.now();
  const stateToken = createMtsCallbackStateToken(encryptionKey, {
    callbackUrl: 'https://tenant-callback.example.test/events',
    callbackSecret,
    correlationId: 'inquiry-correlation-01',
    allowedCustomerCallbackHosts: ['tenant-callback.example.test'],
    expiresAt: now + 60 * 60 * 1000,
  }, now);
  for (const [statuses, expected] of [
    [['passed', 'passed'], 'approved'],
    [['passed'], 'inconclusive'],
    [['passed', 'failed'], 'inconclusive'],
  ] as const) {
    let deliveredBody = '';
    const signed = signedInquiryPayload(stateToken, 'inquiry.approved', statuses);
    await withServer(callbackRuntime(async (_input, init) => {
      deliveredBody = String(init?.body);
      return new Response(null, { status: 204 });
    }), async baseUrl => {
      const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'persona-signature': signed.signature },
        body: new Uint8Array(signed.body),
      });
      assert.equal(response.status, 200);
    });
    const event = JSON.parse(deliveredBody) as { verification: { outcome: string } };
    assert.equal(event.verification.outcome, expected);
  }
});


test('Persona Workflow lifecycle webhooks are authenticated and acknowledged without pretending they are final results', async () => {
  let tenantRelayCalls = 0;
  const relay = callbackRuntime(async () => {
    tenantRelayCalls += 1;
    return new Response(null, { status: 204 });
  });
  const signed = signedWorkflowRunPayload();
  await withServer(relay, async baseUrl => {
    const response = await fetch(`${baseUrl}/internal/persona/webhooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'persona-signature': signed.signature },
      body: new Uint8Array(signed.body),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'accepted');
  });
  assert.equal(tenantRelayCalls, 0);
});
