import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loadPersonaAwsSecretsWithReader,
  PERSONA_API_SECRET_ID,
  PERSONA_WEBHOOK_SECRET_ID,
  PERSONA_TEMPLATE_SECRET_ID,
  PERSONA_INQUIRY_SECRET_ID,
} from './persona-aws-secrets.js';

const apiKey = 'persona_sandbox_test-key-value-123456789';
const webhookSecret = 'persona-webhook-current-secret'.padEnd(48, 'a');
const previousSecret = 'persona-webhook-previous-secret'.padEnd(48, 'b');
const templateId = 'itmpl_SyntheticTemplate123';
const inquiryId = 'inq_SyntheticInquiry123';

test('loads the exact AWS secret envelopes used by the configured Persona account', async () => {
  const requested: string[] = [];
  const secrets = await loadPersonaAwsSecretsWithReader(async id => {
    requested.push(id);
    if (id === PERSONA_API_SECRET_ID) return JSON.stringify({ PERSONA_API_KEY: apiKey });
    if (id === PERSONA_WEBHOOK_SECRET_ID) return JSON.stringify({ PERSONA_WEBHOOK_SECRET: webhookSecret });
    if (id === PERSONA_TEMPLATE_SECRET_ID) return JSON.stringify({ PERSONA_SANDBOX_TEMPLATE_ID: templateId });
    if (id === PERSONA_INQUIRY_SECRET_ID) return JSON.stringify({ PERSONA_SANDBOX_INQUIRY_ID: inquiryId });
    throw new Error('unexpected secret identifier');
  });
  assert.deepEqual(requested.sort(), [PERSONA_API_SECRET_ID, PERSONA_WEBHOOK_SECRET_ID, PERSONA_TEMPLATE_SECRET_ID, PERSONA_INQUIRY_SECRET_ID].sort());
  assert.equal(secrets.apiKey, apiKey);
  assert.deepEqual(secrets.webhookSecrets, [webhookSecret]);
  assert.equal(secrets.inquiryTemplateId, templateId);
  assert.equal(secrets.existingInquiryId, inquiryId);
  assert.ok(Object.isFrozen(secrets));
  assert.ok(Object.isFrozen(secrets.webhookSecrets));
});

test('supports the explicit two-secret webhook rotation envelope', async () => {
  const secrets = await loadPersonaAwsSecretsWithReader(async id =>
    id === PERSONA_API_SECRET_ID ? JSON.stringify({ PERSONA_API_KEY: apiKey })
      : id === PERSONA_WEBHOOK_SECRET_ID ? JSON.stringify({ currentSecret: webhookSecret, previousSecret })
      : id === PERSONA_TEMPLATE_SECRET_ID ? JSON.stringify({ PERSONA_SANDBOX_TEMPLATE_ID: templateId })
      : JSON.stringify({ PERSONA_SANDBOX_INQUIRY_ID: inquiryId }));
  assert.deepEqual(secrets.webhookSecrets, [webhookSecret, previousSecret]);
});

test('fails closed when any of the four AWS secrets is unavailable', async () => {
  for (const missingId of [
    PERSONA_API_SECRET_ID, PERSONA_WEBHOOK_SECRET_ID,
    PERSONA_TEMPLATE_SECRET_ID, PERSONA_INQUIRY_SECRET_ID,
  ]) {
    await assert.rejects(
      loadPersonaAwsSecretsWithReader(async id => {
        if (id === missingId) throw new Error('sensitive AWS error content');
        if (id === PERSONA_API_SECRET_ID) return JSON.stringify({ PERSONA_API_KEY: apiKey });
        if (id === PERSONA_WEBHOOK_SECRET_ID) return JSON.stringify({ PERSONA_WEBHOOK_SECRET: webhookSecret });
        if (id === PERSONA_TEMPLATE_SECRET_ID) return JSON.stringify({ PERSONA_SANDBOX_TEMPLATE_ID: templateId });
        if (id === PERSONA_INQUIRY_SECRET_ID) return JSON.stringify({ PERSONA_SANDBOX_INQUIRY_ID: inquiryId });
        throw new Error('unexpected secret identifier');
      }),
      error => error instanceof Error &&
        error.message === 'Persona production secrets are unavailable or invalid.' &&
        !error.message.includes('sensitive'),
    );
  }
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
        id === PERSONA_API_SECRET_ID ? apiValue
        : id === PERSONA_WEBHOOK_SECRET_ID ? JSON.stringify({ PERSONA_WEBHOOK_SECRET: webhookSecret })
        : id === PERSONA_TEMPLATE_SECRET_ID ? JSON.stringify({ PERSONA_SANDBOX_TEMPLATE_ID: templateId })
        : JSON.stringify({ PERSONA_SANDBOX_INQUIRY_ID: inquiryId })),
      /Persona production secrets are unavailable or invalid/,
    );
  }
});

test('rejects weak or duplicate webhook rotation secrets', async () => {
  await assert.rejects(
    loadPersonaAwsSecretsWithReader(async id => id === PERSONA_API_SECRET_ID
      ? JSON.stringify({ PERSONA_API_KEY: apiKey })
      : id === PERSONA_WEBHOOK_SECRET_ID ? JSON.stringify({ currentSecret: webhookSecret, previousSecret: webhookSecret })
      : id === PERSONA_TEMPLATE_SECRET_ID ? JSON.stringify({ PERSONA_SANDBOX_TEMPLATE_ID: templateId })
      : JSON.stringify({ PERSONA_SANDBOX_INQUIRY_ID: inquiryId })),
    /Persona production secrets are unavailable or invalid/,
  );
});
