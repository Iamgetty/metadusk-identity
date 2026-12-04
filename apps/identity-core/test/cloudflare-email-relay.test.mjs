import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/metadusk-dii-email-relay.mjs';

test('relay rejects unauthenticated and malformed requests before contacting AWS', async () => {
  const env = {
    RELAY_AUTH_TOKEN: 'R'.repeat(64),
    DII_WORKLOAD_TOKEN_URL: 'https://dii-aws-oidc-token.staging.trademate.cfd/aws-email-oidc/token',
    CF_ACCESS_CLIENT_ID: 'client-id',
    CF_ACCESS_CLIENT_SECRET: 'client-secret',
    AWS_ROLE_ARN: 'arn:aws:iam::661406600284:role/MetaduskDIISESSendEmailTaskRole',
  };
  const denied = await worker.fetch(new Request('https://relay.example/send', { method: 'POST', body: '{}' }), env);
  assert.equal(denied.status, 401);
  const malformed = await worker.fetch(new Request('https://relay.example/send', {
    method: 'POST', headers: { authorization: 'Bearer ' + env.RELAY_AUTH_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ to: 'not-an-email', subject: 'test', text: 'test', purpose: 'email_verification' }),
  }), env);
  assert.equal(malformed.status, 400);
});

test('relay health reports configured bindings without exposing secret values', async () => {
  const env = {
    RELAY_AUTH_TOKEN: 'R'.repeat(64),
    DII_WORKLOAD_TOKEN_URL: 'https://dii-aws-oidc-token.staging.trademate.cfd/aws-email-oidc/token',
    CF_ACCESS_CLIENT_ID: 'client-id',
    CF_ACCESS_CLIENT_SECRET: 'client-secret',
    AWS_ROLE_ARN: 'arn:aws:iam::661406600284:role/MetaduskDIISESSendEmailTaskRole',
  };
  const response = await worker.fetch(new Request('https://relay.example/health', {
    headers: { authorization: 'Bearer ' + env.RELAY_AUTH_TOKEN },
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: true });
});
