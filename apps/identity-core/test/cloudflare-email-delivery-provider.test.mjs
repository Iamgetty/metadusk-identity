import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmailDeliveryProvider } from '../src/cloudflare-email-delivery-provider.mjs';

test('Cloudflare email provider signs purpose-bound relay requests with DII workload assertions', async () => {
  const calls = [];
  const provider = createEmailDeliveryProvider({
    env: { IDENTITY_EMAIL_RELAY_URL: 'https://relay.example/send' },
    oidcProvider: { signRelayAssertion: purpose => 'signed-' + purpose },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return new Response(JSON.stringify({ accepted: true, messageId: 'synthetic-message' }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    },
  });
  const result = await provider.sendEmailVerification({
    email: 'user@example.test', displayName: 'Test User',
    token: 'A'.repeat(48), expiresAt: 'in 10 minutes',
  });
  assert.deepEqual(result, { accepted: true, messageId: 'synthetic-message' });
  assert.equal(calls[0].url, 'https://relay.example/send');
  assert.equal(calls[0].options.headers.authorization, 'Bearer signed-email_verification');
  const payload = JSON.parse(calls[0].options.body);
  assert.equal(payload.to, 'user@example.test');
  assert.equal(payload.purpose, 'email_verification');
  assert.match(payload.text, /A{48}/);
});

test('Cloudflare email provider uses a separate password-reset assertion and health endpoint', async () => {
  const calls = [];
  const provider = createEmailDeliveryProvider({
    env: { IDENTITY_EMAIL_RELAY_URL: 'https://relay.example/send' },
    oidcProvider: { signRelayAssertion: purpose => 'signed-' + purpose },
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.endsWith('/health/sts')) return Response.json({ configured: true, awsStsAssumeRole: true });
      return Response.json({ accepted: true, messageId: 'reset-message' });
    },
  });
  await provider.sendPasswordReset({
    email: 'user@example.test', displayName: 'Test User',
    token: 'B'.repeat(48), expiresAt: 'in 10 minutes',
  });
  assert.equal(calls[0].options.headers.authorization, 'Bearer signed-password_reset');
  assert.equal(JSON.parse(calls[0].options.body).purpose, 'password_reset');
  assert.equal(await provider.healthCheck(), true);
  assert.equal(calls[1].url, 'https://relay.example/health/sts');
  assert.equal(calls[1].options.headers.authorization, 'Bearer signed-aws_sts_check');
});

test('Cloudflare email provider rejects invalid payloads and relay URLs', async () => {
  const provider = createEmailDeliveryProvider({
    env: { IDENTITY_EMAIL_RELAY_URL: 'https://relay.example/send' },
    oidcProvider: { signRelayAssertion: () => 'signed' },
    fetchImpl: async () => Response.json({ accepted: true }),
  });
  await assert.rejects(provider.sendEmailVerification({ email: 'invalid', token: 'A'.repeat(48) }), /valid recipient/);
  assert.throws(() => createEmailDeliveryProvider({
    env: { IDENTITY_EMAIL_RELAY_URL: 'http://relay.example/send' },
    oidcProvider: { signRelayAssertion: () => 'signed' },
    fetchImpl: async () => Response.json({}),
  }), /valid Cloudflare email relay URL/);
});
