import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaTransactionClient } from './persona-transaction-client.js';

test('Persona client requires sandbox-only configuration and bounded credentials', () => {
  assert.throws(() => createPersonaTransactionClient({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'production' as 'sandbox',
  }));
  assert.throws(() => createPersonaTransactionClient({
    apiKey: 'short',
    environment: 'sandbox',
  }));
});

test('Persona client rejects malformed transaction data before network access', async () => {
  const client = createPersonaTransactionClient({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'sandbox',
    lookup: async () => {
      throw new Error('DNS must not be reached for invalid input');
    },
  });
  await assert.rejects(client.submit({
    transactionTypeId: 'not valid',
    referenceId: 'short',
    fields: { name_first: 'Ada' },
  }));
  await assert.rejects(client.submit({
    transactionTypeId: 'transaction_type_ng',
    referenceId: 'mts-reference-token-123456789',
    fields: { 'invalid-field': 'Ada' },
  }));
  await assert.rejects(client.submit({
    transactionTypeId: 'transaction_type_ng',
    referenceId: 'A'.repeat(2049),
    fields: { name_first: 'Ada' },
  }));
});

test('Persona client fails closed when DNS resolves to a non-public address', async () => {
  const client = createPersonaTransactionClient({
    apiKey: 'persona_sandbox_key_for_tests_123456',
    environment: 'sandbox',
    lookup: async () => [{ address: '127.0.0.1', family: 4 }],
  });
  await assert.rejects(client.submit({
    transactionTypeId: 'transaction_type_ng',
    referenceId: 'mts-reference-token-123456789',
    fields: { name_first: 'Ada' },
  }));
});
