import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaAttemptAccountReferenceId, createPersonaVerificationId, readPersonaVerificationId } from './persona-verification-id.js';

const key = Buffer.alloc(32, 7);
const state = {
  tenantId: 'tenant-123',
  adapterKey: 'persona-workflow-ng',
  workflowRunId: 'wfr_SyntheticRun123',
  inquiryReferenceId: 'A'.repeat(43),
  expiresAt: 2_000_000,
};

test('verification ID is encrypted, opaque, tenant-bound and round-trips before expiry', () => {
  const token = createPersonaVerificationId(key, state, 1_000_000);
  assert.doesNotThrow(() => readPersonaVerificationId(key, token, 'tenant-123', 1_000_001));
  assert.deepEqual(readPersonaVerificationId(key, token, 'tenant-123', 1_000_001), state);
  assert.equal(token.includes(state.tenantId), false);
  assert.equal(token.includes(state.workflowRunId), false);
  assert.equal(token.includes(state.inquiryReferenceId), false);
});

test('rejects cross-tenant, expired, tampered and malformed verification IDs', () => {
  const token = createPersonaVerificationId(key, state, 1_000_000);
  assert.throws(() => readPersonaVerificationId(key, token, 'tenant-other', 1_000_001));
  assert.throws(() => readPersonaVerificationId(key, token, 'tenant-123', 2_000_000));
  const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  assert.throws(() => readPersonaVerificationId(key, tampered, 'tenant-123', 1_000_001));
  assert.throws(() => readPersonaVerificationId(key, 'not-a-token', 'tenant-123', 1_000_001));
});

test('rejects verification IDs with excessive expiry or invalid tenant scope', () => {
  assert.throws(() => createPersonaVerificationId(key, { ...state, expiresAt: 1_000_000 + 25 * 60 * 60 * 1000 }, 1_000_000));
  assert.throws(() => createPersonaVerificationId(key, { ...state, tenantId: 'bad tenant' }, 1_000_000));
});


test('derives tenant- and attempt-scoped Persona Account reference IDs', () => {
  const accountA = createPersonaAttemptAccountReferenceId('tenant-a', 'subject-123', 'attempt-a');
  assert.equal(accountA, createPersonaAttemptAccountReferenceId('tenant-a', 'subject-123', 'attempt-a'));
  assert.notEqual(accountA, createPersonaAttemptAccountReferenceId('tenant-b', 'subject-123', 'attempt-a'));
  assert.notEqual(accountA, createPersonaAttemptAccountReferenceId('tenant-a', 'subject-123', 'attempt-b'));
  assert.match(accountA, /^[A-Za-z0-9_-]{43}$/);
});
