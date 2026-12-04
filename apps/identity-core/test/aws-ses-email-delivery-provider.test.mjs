import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmailDeliveryProvider } from '../deploy/production/aws-ses-email-delivery-provider.mjs';

const env = {
  AWS_REGION: 'eu-north-1',
  AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
  AWS_SECRET_ACCESS_KEY: 'example-secret-for-tests-only',
  AWS_SESSION_TOKEN: 'example-session-token',
  IDENTITY_EMAIL_FROM: 'no-reply@identity.example.test',
};

test('AWS SES adapter signs requests and sends account security email', async () => {
  const calls = [];
  const provider = createEmailDeliveryProvider({
    env,
    clock: () => new Date('2026-12-04T12:00:00.000Z'),
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return { ok: true, status: 200, json: async () => ({ MessageId: 'synthetic-message-id' }) };
    },
  });
  await provider.sendEmailVerification({
    email: 'person@example.test',
    token: 'A'.repeat(48),
    displayName: 'Test User',
    expiresAt: '2026-12-04T13:00:00Z',
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://email.eu-north-1.amazonaws.com/v2/email/outbound-emails');
  assert.match(calls[0].options.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\\//);
  assert.equal(calls[0].options.headers['x-amz-security-token'], env.AWS_SESSION_TOKEN);
  const payload = JSON.parse(calls[0].options.body);
  assert.deepEqual(payload.Destination.ToAddresses, ['person@example.test']);
  assert.match(payload.Content.Simple.Body.Text.Data, /A{48}/);
  assert.doesNotMatch(JSON.stringify(calls[0].options.headers), /example-secret-for-tests-only/);
});

test('AWS SES adapter reports account API availability without sending an email', async () => {
  const calls = [];
  const provider = createEmailDeliveryProvider({
    env,
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return { ok: true, status: 200, json: async () => ({ ProductionAccessEnabled: true }) };
    },
  });
  assert.equal(await provider.healthCheck(), true);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].url, 'https://email.eu-north-1.amazonaws.com/v2/email/account');
});

test('AWS SES adapter fails closed on missing credentials, invalid sender and failed delivery', async () => {
  assert.throws(() => createEmailDeliveryProvider({ env: { ...env, IDENTITY_EMAIL_FROM: 'invalid' } }), /valid verified sender/);
  const noCredentials = createEmailDeliveryProvider({ env: { AWS_REGION: env.AWS_REGION, IDENTITY_EMAIL_FROM: env.IDENTITY_EMAIL_FROM } });
  await assert.rejects(() => noCredentials.healthCheck(), /credentials are not configured/);
  const rejected = createEmailDeliveryProvider({
    env,
    fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({}) }),
  });
  await assert.rejects(() => rejected.sendPasswordReset({
    email: 'person@example.test', token: 'B'.repeat(48),
  }), /AWS SES request failed with HTTP 403/);
});
