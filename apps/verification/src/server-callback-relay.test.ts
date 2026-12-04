import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmileIdSignature } from './smile-id-auth.js';
import { createMtsCallbackStateToken } from './provider-callback-relay.js';
import { createVerificationServer } from './server.js';

const providerConfiguration = { partnerId: 'partner-123', apiKey: 'sandbox-only-test-key' };
const now = Date.parse('2026-12-04T10:00:00.000Z');
const encryptionKey = Buffer.alloc(32, 9);

function providerPayload() {
  const timestamp = new Date(now - 1000).toISOString();
  return {
    PartnerParams: {
      job_id: 'internal-job-123',
      user_id: 'internal-user-456',
      job_type: 4,
      customer_correlation_id: 'opaque-correlation-1',
    },
    SmileJobID: 'upstream-job-789',
    ResultCode: '0840',
    IsFinalResult: 'true',
    timestamp,
    signature: createSmileIdSignature(providerConfiguration, timestamp).signature,
    Actions: { Verify_ID_Number: 'Verified', Liveness_Check: 'Passed' },
    PersonalInfo: { fullName: 'Sensitive identity data' },
  };
}

async function withServer<T>(callback: (origin: string) => Promise<T>, env = 'test', fetcher?: typeof fetch): Promise<T> {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = env;
  const server = createVerificationServer(undefined, {
    configuration: providerConfiguration,
    encryptionKey,
    ...(fetcher ? { fetcher } : {}),
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind a TCP port.');
    return await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
}

function token() {
  return createMtsCallbackStateToken(encryptionKey, {
    callbackUrl: 'https://customer.example.com/identity/events',
    callbackSecret: 'customer-webhook-secret-with-at-least-32-bytes',
    correlationId: 'opaque-correlation-1',
    allowedCustomerCallbackHosts: ['customer.example.com'],
    expiresAt: now + 60_000,
  }, now);
}

test('internal callback ingress acknowledges only validated events and hides upstream fields', async () => {
  let outboundBody = '';
  const fetcher: typeof fetch = async (_input, init) => {
    outboundBody = String(init?.body);
    return new Response(null, { status: 204 });
  };
  await withServer(async origin => {
    const response = await fetch(`${origin}/internal/callbacks/${token()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(providerPayload()),
    });
    assert.equal(response.status, 200);
    const acknowledgement = await response.json() as { status: string; requestId: string };
    assert.equal(acknowledgement.status, 'accepted');
    assert.equal(typeof acknowledgement.requestId, 'string');
    assert.equal(outboundBody.includes('smile-id'), false);
    assert.equal(outboundBody.includes('upstream-job-789'), false);
    assert.equal(outboundBody.includes('Sensitive identity data'), false);
  }, 'test', fetcher);
});

test('callback ingress asks the upstream sender to retry when customer delivery fails', async () => {
  await withServer(async origin => {
    const response = await fetch(`${origin}/internal/callbacks/${token()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(providerPayload()),
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('retry-after'), '5');
    const body = await response.json() as { error: { code: string } };
    assert.equal(body.error.code, 'callback_delivery_unavailable');
  }, 'test', async () => new Response(null, { status: 503 }));
});

test('callback ingress is fail-closed in production', async () => {
  await withServer(async origin => {
    const response = await fetch(`${origin}/internal/callbacks/${token()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(providerPayload()),
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json().then(body => (body as { error: { code: string } }).error.code),
      'callback_relay_unavailable');
  }, 'production');
});

test('callback ingress rejects methods other than POST', async () => {
  await withServer(async origin => {
    const response = await fetch(`${origin}/internal/callbacks/${token()}`);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'POST');
  });
});
