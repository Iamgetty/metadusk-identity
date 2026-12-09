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

test('loads only the two fixed production Persona secret identifiers and validates in memory', async () => {
  const requested: string[] = [];
  const secrets = await loadPersonaAwsSecretsWithReader(async id => {
    requested.push(id);
    if (id === PERSONA_API_SECRET_ID) return apiKey;
    if (id === PERSONA_WEBHOOK_SECRET_ID) {
      return JSON.stringify({ currentSecret: webhookSecret, previousSecret });
    }
    throw new Error('unexpected secret identifier');
  });
  assert.deepEqual(requested.sort(), [PERSONA_API_SECRET_ID, PERSONA_WEBHOOK_SECRET_ID].sort());
  assert.equal(secrets.apiKey, apiKey);
  assert.deepEqual(secrets.webhookSecrets, [webhookSecret, previousSecret]);
  assert.ok(Object.isFrozen(secrets));
  assert.ok(Object.isFrozen(secrets.webhookSecrets));
});

test('accepts a raw webhook secret for initial provisioning', async () => {
  const secrets = await loadPersonaAwsSecretsWithReader(async id =>
    id === PERSONA_API_SECRET_ID ? apiKey : webhookSecret);
  assert.deepEqual(secrets.webhookSecrets, [webhookSecret]);
});

test('fails closed when either AWS secret is unavailable', async () => {
  await assert.rejects(
    loadPersonaAwsSecretsWithReader(async id => {
      if (id === PERSONA_API_SECRET_ID) return apiKey;
      throw new Error('sensitive AWS error content');
    }),
    error => error instanceof Error &&
      error.message === 'Persona production secrets are unavailable or invalid.' &&
      !error.message.includes('sensitive'),
  );
});

test('does not expose malformed or non-sandbox API credentials in errors', async () => {
  await assert.rejects(
    loadPersonaAwsSecretsWithReader(async id =>
      id === PERSONA_API_SECRET_ID ? 'live-secret-must-not-leak' : webhookSecret),
    /Persona production secrets are unavailable or invalid/,
  );
});

test('rejects weak or duplicate webhook rotation secrets', async () => {
  await assert.rejects(
    loadPersonaAwsSecretsWithReader(async id => id === PERSONA_API_SECRET_ID
      ? apiKey
      : JSON.stringify({ currentSecret: webhookSecret, previousSecret: webhookSecret })),
    /Persona production secrets are unavailable or invalid/,
  );
});
