import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loadPersonaAwsSecretsWithReader,
  PERSONA_API_SECRET_ID,
  PERSONA_WEBHOOK_SECRET_ID,
} from './persona-aws-secrets.js';

const apiKey = 'persona_sandbox_test-key-value-123456789';
const webhookSecret = 'persona-webhook-current-secret'.padEnd(48, 'a');
const previousSecret = 'persona-webhook-previous-secret'.padEnd(48, 'b');

test('loads the exact AWS secret envelopes used by the configured Persona account', async () => {
  const requested: string[] = [];
  const secrets = await loadPersonaAwsSecretsWithReader(async id => {
    requested.push(id);
    if (id === PERSONA_API_SECRET_ID) return JSON.stringify({ PERSONA_API_KEY: apiKey });
    if (id === PERSONA_WEBHOOK_SECRET_ID) return JSON.stringify({ PERSONA_WEBHOOK_SECRET: webhookSecret });
    throw new Error('unexpected secret identifier');
  });
  assert.deepEqual(requested.sort(), [PERSONA_API_SECRET_ID, PERSONA_WEBHOOK_SECRET_ID].sort());
  assert.equal(secrets.apiKey, apiKey);
  assert.deepEqual(secrets.webhookSecrets, [webhookSecret]);
  assert.ok(Object.isFrozen(secrets));
  assert.ok(Object.isFrozen(secrets.webhookSecrets));
});

test('supports the explicit two-secret webhook rotation envelope', async () => {
  const secrets = await loadPersonaAwsSecretsWithReader(async id =>
    id === PERSONA_API_SECRET_ID
      ? JSON.stringify({ PERSONA_API_KEY: apiKey })
      : JSON.stringify({ currentSecret: webhookSecret, previousSecret }));
  assert.deepEqual(secrets.webhookSecrets, [webhookSecret, previousSecret]);
});

test('fails closed when either AWS secret is unavailable', async () => {
  await assert.rejects(
    loadPersonaAwsSecretsWithReader(async id => {
      if (id === PERSONA_API_SECRET_ID) return JSON.stringify({ PERSONA_API_KEY: apiKey });
      throw new Error('sensitive AWS error content');
    }),
    error => error instanceof Error &&
      error.message === 'Persona production secrets are unavailable or invalid.' &&
      !error.message.includes('sensitive'),
  );
});

test('rejects raw, malformed, or non-sandbox API credentials without leaking them', async () => {
  for (const apiValue of [
    apiKey,
    'live-secret-must-not-leak',
    JSON.stringify({ API_KEY: apiKey }),
    JSON.stringify({ PERSONA_API_KEY: 'live-secret-must-not-leak' }),
    JSON.stringify({ PERSONA_API_KEY: apiKey, OTHER: 'unexpected' }),
  ]) {
    await assert.rejects(
      loadPersonaAwsSecretsWithReader(async id =>
        id === PERSONA_API_SECRET_ID ? apiValue : JSON.stringify({ PERSONA_WEBHOOK_SECRET: webhookSecret })),
      /Persona production secrets are unavailable or invalid/,
    );
  }
});

test('rejects weak or duplicate webhook rotation secrets', async () => {
  await assert.rejects(
    loadPersonaAwsSecretsWithReader(async id => id === PERSONA_API_SECRET_ID
      ? JSON.stringify({ PERSONA_API_KEY: apiKey })
      : JSON.stringify({ currentSecret: webhookSecret, previousSecret: webhookSecret })),
    /Persona production secrets are unavailable or invalid/,
  );
});
