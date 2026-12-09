import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, chmodSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPersonaWebhookConfiguration } from './persona-webhook-configuration.js';

function withConfig(value: unknown, run: (path: string) => void, mode = 0o600): void {
  const directory = mkdtempSync(join(tmpdir(), 'persona-webhook-config-'));
  const path = join(directory, 'webhook.json');
  try {
    writeFileSync(path, JSON.stringify(value), { mode });
    chmodSync(path, mode);
    run(path);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('loads one protected current webhook secret', () => {
  const secret = 'current-secret-value-'.repeat(3);
  withConfig({ currentSecret: secret }, path => {
    const result = loadPersonaWebhookConfiguration(path);
    assert.deepEqual(result.secrets, [secret]);
    assert.equal(Object.isFrozen(result), true);
    assert.equal(Object.isFrozen(result.secrets), true);
  });
});

test('supports a distinct previous secret during controlled rotation', () => {
  const currentSecret = 'current-secret-value-'.repeat(3);
  const previousSecret = 'previous-secret-value-'.repeat(3);
  withConfig({ currentSecret, previousSecret }, path => {
    assert.deepEqual(loadPersonaWebhookConfiguration(path).secrets, [currentSecret, previousSecret]);
  }, 0o400);
});

test('rejects unknown keys, short secrets, duplicates and invalid JSON schema', () => {
  for (const value of [
    { currentSecret: 'x'.repeat(48), extra: true },
    { currentSecret: 'short' },
    { currentSecret: 'x'.repeat(257) },
    { currentSecret: 'x'.repeat(48), previousSecret: 'x'.repeat(48) },
    { previousSecret: 'x'.repeat(48) },
    ['x'.repeat(48)],
  ]) {
    withConfig(value, path => assert.throws(() => loadPersonaWebhookConfiguration(path)));
  }
});

test('rejects world-readable files and non-absolute paths', () => {
  withConfig({ currentSecret: 'x'.repeat(48) }, path => {
    assert.throws(() => loadPersonaWebhookConfiguration(path));
  }, 0o644);
  assert.throws(() => loadPersonaWebhookConfiguration('relative/webhook.json'));
});

import { loadPersonaWebhookConfigurationFromSecretString } from './persona-webhook-configuration.js';

test('parses the deployed AWS Persona webhook secret envelope', () => {
  const secret = 'persona-webhook-secret-value'.padEnd(43, 'x');
  assert.deepEqual(
    loadPersonaWebhookConfigurationFromSecretString(JSON.stringify({ PERSONA_WEBHOOK_SECRET: secret })).secrets,
    [secret],
  );
});

test('rejects ambiguous or extra fields in the deployed webhook secret envelope', () => {
  assert.throws(() => loadPersonaWebhookConfigurationFromSecretString(JSON.stringify({
    PERSONA_WEBHOOK_SECRET: 'x'.repeat(48),
    currentSecret: 'y'.repeat(48),
  })));
});
