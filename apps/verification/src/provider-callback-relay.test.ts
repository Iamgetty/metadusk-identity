import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createSmileIdSignature } from './smile-id-auth.js';
import {
  createMtsCallbackStateToken,
  createMtsProviderCallbackUrl,
  CustomerCallbackDeliveryError,
  isPublicCallbackAddress,
  ProviderCallbackRelayError,
  relayProviderCallback,
  relayPersonaInquiryUpdate,
  relayPersonaWorkflowCallback,
} from './provider-callback-relay.js';

const now = Date.parse('2026-12-04T10:00:00.000Z');
const key = Buffer.alloc(32, 7);
const callbackSecret = 'customer-webhook-secret-with-at-least-32-bytes';
const providerConfiguration = { partnerId: 'partner-123', apiKey: 'sandbox-only-test-key' };

function callback(
  correlationId = 'opaque-correlation-1',
  options: { jobType?: 2 | 4; resultCode?: string; actions?: Record<string, string> } = {},
) {
  const timestamp = '2026-12-04T09:59:00.000Z';
  const jobType = options.jobType ?? 4;
  const signature = createSmileIdSignature(providerConfiguration, timestamp).signature;
  return {
    PartnerParams: {
      job_id: 'internal-job-123',
      user_id: 'internal-user-456',
      job_type: jobType,
      customer_correlation_id: correlationId,
    },
    SmileJobID: 'upstream-job-789',
    ResultCode: options.resultCode ?? (jobType === 2 ? '0820' : '0840'),
    IsFinalResult: 'true',
    timestamp,
    signature,
    Actions: options.actions ?? (jobType === 2
      ? { Liveness_Check: 'Passed', Selfie_To_Registered_Selfie_Compare: 'Completed' }
      : { Verify_ID_Number: 'Verified', Liveness_Check: 'Passed', Register_Selfie: 'Approved' }),
    PersonalInfo: { fullName: 'Sensitive identity data' },
  };
}

function stateToken() {
  return createMtsCallbackStateToken(key, {
    callbackUrl: 'https://customer.example.com/identity/events',
    callbackSecret,
    correlationId: 'opaque-correlation-1',
    allowedCustomerCallbackHosts: ['customer.example.com'],
    expiresAt: now + 60_000,
  }, now);
}

test('callback egress rejects private, reserved and non-IPv4 destinations', () => {
  for (const address of [
    '0.1.2.3', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.1.1',
    '172.16.0.1', '192.0.0.1', '192.0.2.1', '192.168.1.1',
    '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1',
    '255.255.255.255', '::1', '2001:db8::1',
  ]) assert.equal(isPublicCallbackAddress(address), false, address);
  assert.equal(isPublicCallbackAddress('1.1.1.1'), true);
  assert.equal(isPublicCallbackAddress('8.8.8.8'), true);
});

test('creates an upstream callback URL only on an allowlisted MTS hostname', () => {
  const url = createMtsProviderCallbackUrl('https://mts.example.com/ignored', stateToken(), ['mts.example.com']);
  assert.match(url, /^https:\/\/mts\.example\.com\/internal\/callbacks\/[A-Za-z0-9_-]+$/);
  assert.throws(() => createMtsProviderCallbackUrl('https://attacker.example', stateToken(), ['mts.example.com']), ProviderCallbackRelayError);
});

test('rejects stale signed provider callbacks', async () => {
  await assert.rejects(() => relayProviderCallback(providerConfiguration, key, stateToken(), {
    ...callback(),
    timestamp: '2026-12-01T00:00:00.000Z',
    signature: createSmileIdSignature(providerConfiguration, '2026-12-01T00:00:00.000Z').signature,
  }, {
    now: () => now,
    fetcher: async () => { throw new Error('must not send'); },
  }), ProviderCallbackRelayError);
});

test('relays only normalized MTS event fields to the customer endpoint', async () => {
  let deliveredUrl = '';
  let deliveredBody = '';
  let deliveredHeaders: Headers | undefined;
  const result = await relayProviderCallback(providerConfiguration, key, stateToken(), callback(), {
    now: () => now,
    fetcher: async (input, init) => {
      deliveredUrl = String(input);
      deliveredBody = String(init?.body);
      deliveredHeaders = new Headers(init?.headers);
      return new Response(null, { status: 204 });
    },
  });
  const event = JSON.parse(deliveredBody) as Record<string, unknown>;
  assert.equal(result.delivered, true);
  assert.equal(deliveredUrl, 'https://customer.example.com/identity/events');
  assert.equal(event.type, 'verification.updated');
  assert.equal(event.correlationId, 'opaque-correlation-1');
  assert.equal(JSON.stringify(event).includes('smile-id'), false);
  assert.equal(JSON.stringify(event).includes('upstream-job-789'), false);
  assert.equal(JSON.stringify(event).includes('internal-job-123'), false);
  assert.equal(JSON.stringify(event).includes('Sensitive identity data'), false);
  assert.equal(deliveredHeaders?.get('x-metadusk-event-id'), result.eventId);
  assert.equal(deliveredHeaders?.get('x-metadusk-event-signature')?.length, 44);
  const deliveryTimestamp = deliveredHeaders?.get('x-metadusk-event-timestamp') ?? '';
  const expectedSignature = createHmac('sha256', callbackSecret)
    .update(deliveryTimestamp).update('.').update(Buffer.from(deliveredBody)).digest('base64');
  assert.equal(deliveredHeaders?.get('x-metadusk-event-signature'), expectedSignature);
  assert.deepEqual((event.verification as { checks: unknown[] }).checks, [
    { type: 'document', status: 'passed' },
    { type: 'liveness', status: 'passed' },
    { type: 'selfie_registration', status: 'passed' },
  ]);
  assert.equal((event.verification as { outcome: string }).outcome, 'approved');
});

test('unknown or unmapped upstream actions cannot produce an approval', async () => {
  let deliveredBody = '';
  await relayProviderCallback(providerConfiguration, key, stateToken(), {
    ...callback(),
    Actions: {
      Verify_ID_Number: 'Verified',
      Liveness_Check: 'Passed',
      Unknown_Action: 'Failed',
    },
  }, {
    now: () => now,
    fetcher: async (_input, init) => {
      deliveredBody = String(init?.body);
      return new Response(null, { status: 204 });
    },
  });
  const event = JSON.parse(deliveredBody) as { verification: { outcome: string } };
  assert.equal(event.verification.outcome, 'inconclusive');
});

test('rejects altered, expired and malformed encrypted callback state', async () => {
  const token = stateToken();
  const tampered = (token[0] === 'A' ? 'B' : 'A') + token.slice(1);
  await assert.rejects(() => relayProviderCallback(providerConfiguration, key, tampered, callback(), {
    now: () => now,
    fetcher: async () => { throw new Error('must not send'); },
  }), ProviderCallbackRelayError);
  await assert.rejects(() => relayProviderCallback(providerConfiguration, key, token, callback(), {
    now: () => now + 60_001,
    fetcher: async () => { throw new Error('must not send'); },
  }), ProviderCallbackRelayError);
  await assert.rejects(() => relayProviderCallback(providerConfiguration, Buffer.alloc(32, 8), token, callback(), {
    now: () => now,
    fetcher: async () => { throw new Error('must not send'); },
  }), ProviderCallbackRelayError);
});

test('requires callback correlation to match encrypted request state', async () => {
  await assert.rejects(() => relayProviderCallback(providerConfiguration, key, stateToken(), callback('different-correlation'), {
    now: () => now,
    fetcher: async () => { throw new Error('must not send'); },
  }), ProviderCallbackRelayError);
});

test('rejects callback state with non-HTTPS, unlisted or credential-bearing destinations', () => {
  for (const callbackUrl of [
    'http://customer.example.com/events',
    'https://attacker.example/events',
    'https://user:password@customer.example.com/events',
    'https://customer.example.com:8443/events',
    'https://customer.example.com/events?token=secret',
  ]) {
    assert.throws(() => createMtsCallbackStateToken(key, {
      callbackUrl,
      callbackSecret,
      correlationId: 'opaque-correlation-1',
      allowedCustomerCallbackHosts: ['customer.example.com'],
      expiresAt: now + 60_000,
    }, now), ProviderCallbackRelayError);
  }
});

test('does not follow customer endpoint redirects and returns a generic failure', async () => {
  let redirectMode: RequestRedirect | undefined;
  await assert.rejects(() => relayProviderCallback(providerConfiguration, key, stateToken(), callback(), {
    now: () => now,
    fetcher: async (_input, init) => {
      redirectMode = init?.redirect;
      return new Response(null, { status: 302, headers: { location: 'https://attacker.example/collect' } });
    },
  }), CustomerCallbackDeliveryError);
  assert.equal(redirectMode, 'error');
});

test('authentication callbacks require liveness and a successful enrolled-selfie comparison', async () => {
  const incompleteActions = [
    { Liveness_Check: 'Passed' },
    { Selfie_To_Registered_Selfie_Compare: 'Completed' },
  ];
  for (const Actions of incompleteActions) {
    let deliveredBody = '';
    await relayProviderCallback(providerConfiguration, key, stateToken(), callback('opaque-correlation-1', {
      jobType: 2, resultCode: '0820', actions: Actions,
    }), {
      now: () => now,
      fetcher: async (_input, init) => {
        deliveredBody = String(init?.body);
        return new Response(null, { status: 204 });
      },
    });
    const event = JSON.parse(deliveredBody) as { verification: { outcome: string } };
    assert.equal(event.verification.outcome, 'inconclusive');
  }
});

test('registration callbacks require liveness and successful selfie enrollment, not face matching', async () => {
  let deliveredBody = '';
  await relayProviderCallback(providerConfiguration, key, stateToken(), callback(), {
    now: () => now,
    fetcher: async (_input, init) => {
      deliveredBody = String(init?.body);
      return new Response(null, { status: 204 });
    },
  });
  const event = JSON.parse(deliveredBody) as { verification: { outcome: string; checks: unknown[] } };
  assert.equal(event.verification.outcome, 'approved');
  assert.ok(event.verification.checks.some(check =>
    (check as { type: string }).type === 'selfie_registration'));

  let incompleteBody = '';
  await relayProviderCallback(providerConfiguration, key, stateToken(), callback('opaque-correlation-1', {
    jobType: 4, resultCode: '0840', actions: { Liveness_Check: 'Passed' },
  }), {
    now: () => now,
    fetcher: async (_input, init) => {
      incompleteBody = String(init?.body);
      return new Response(null, { status: 204 });
    },
  });
  assert.equal((JSON.parse(incompleteBody) as { verification: { outcome: string } }).verification.outcome, 'inconclusive');
});

test('provider rejection and provisional result codes override positive action values', async () => {
  for (const [resultCode, expected] of ([['0821', 'rejected'], ['0822', 'review_required'], ['9999', 'inconclusive']] as const)) {
    let deliveredBody = '';
    await relayProviderCallback(providerConfiguration, key, stateToken(), callback('opaque-correlation-1', {
      jobType: 2, resultCode, actions: {
        Liveness_Check: 'Passed',
        Selfie_To_Registered_Selfie_Compare: 'Completed',
      },
    }), {
      now: () => now,
      fetcher: async (_input, init) => {
        deliveredBody = String(init?.body);
        return new Response(null, { status: 204 });
      },
    });
    assert.equal((JSON.parse(deliveredBody) as { verification: { outcome: string } }).verification.outcome, expected);
  }
});


test('Persona Inquiry decisions require complete, passing linked Verification resources', async () => {
  const inquiryStateToken = createMtsCallbackStateToken(key, {
    callbackUrl: 'https://customer.example.com/identity/events',
    callbackSecret,
    correlationId: 'opaque-inquiry-correlation',
    allowedCustomerCallbackHosts: ['customer.example.com'],
    expiresAt: now + 60_000,
  }, now);
  const cases = [
    {
      eventName: 'inquiry.approved',
      status: 'approved' as const,
      verificationStatuses: ['passed', 'passed'] as const,
      verificationCoverageComplete: true,
      expected: 'approved',
    },
    {
      eventName: 'inquiry.approved',
      status: 'approved' as const,
      verificationStatuses: ['passed'] as const,
      verificationCoverageComplete: false,
      expected: 'inconclusive',
    },
    {
      eventName: 'inquiry.approved',
      status: 'approved' as const,
      verificationStatuses: ['passed', 'failed'] as const,
      verificationCoverageComplete: true,
      expected: 'inconclusive',
    },
    {
      eventName: 'inquiry.declined',
      status: 'declined' as const,
      verificationStatuses: ['passed', 'passed'] as const,
      verificationCoverageComplete: true,
      expected: 'rejected',
    },
    {
      eventName: 'inquiry.marked-for-review',
      status: 'pending' as const,
      verificationStatuses: ['passed'] as const,
      verificationCoverageComplete: false,
      expected: 'review_required',
    },
    {
      eventName: 'inquiry.started',
      status: 'started' as const,
      verificationStatuses: [],
      verificationCoverageComplete: false,
      expected: 'pending',
    },
  ] as const;
  for (const item of cases) {
    let deliveredBody = '';
    await relayPersonaInquiryUpdate(key, {
      eventId: 'a'.repeat(64),
      eventName: item.eventName,
      occurredAt: new Date(now).toISOString(),
      inquiryId: 'inq_Synthetic123',
      stateToken: inquiryStateToken,
      status: item.status,
      verificationStatuses: item.verificationStatuses,
      verificationCoverageComplete: item.verificationCoverageComplete,
    }, {
      now: () => now,
      fetcher: async (_input, init) => {
        deliveredBody = String(init?.body);
        return new Response(null, { status: 204 });
      },
    });
    const event = JSON.parse(deliveredBody) as { verification: { outcome: string } };
    assert.equal(event.verification.outcome, item.expected, item.eventName);
  }
});


test('Persona Workflow action callback relays normalized results using the encrypted bearer state', async () => {
  const token = stateToken();
  let deliveredBody = '';
  let deliveredHeaders: Headers | undefined;
  const result = await relayPersonaWorkflowCallback(key, token, {
    outcome: 'approved',
    checks: [{ type: 'document', status: 'passed' }, { type: 'liveness', status: 'passed' }],
  }, {
    now: () => now,
    fetcher: async (_input, init) => {
      deliveredBody = String(init?.body);
      deliveredHeaders = new Headers(init?.headers);
      return new Response(null, { status: 204 });
    },
  });
  const event = JSON.parse(deliveredBody) as {
    correlationId: string; verification: { status: string; outcome: string; checks: unknown[] };
  };
  assert.equal(event.correlationId, 'opaque-correlation-1');
  assert.equal(event.verification.status, 'completed');
  assert.equal(event.verification.outcome, 'approved');
  assert.equal(event.verification.checks.length, 2);
  assert.equal(deliveredHeaders?.get('x-metadusk-event-id'), result.eventId);
  assert.equal(result.eventId.length, 64);
});

test('Persona Workflow action callback rejects malformed results and expired bearer state', async () => {
  const token = stateToken();
  await assert.rejects(() => relayPersonaWorkflowCallback(key, token, { outcome: 'maybe' }, { now: () => now }));
  await assert.rejects(() => relayPersonaWorkflowCallback(key, token, { outcome: 'approved', extra: 'not-allowed' }, { now: () => now }));
  await assert.rejects(() => relayPersonaWorkflowCallback(key, token, { outcome: 'approved' }, { now: () => now + 61_000 }));
});
