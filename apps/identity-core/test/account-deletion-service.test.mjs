import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresAccountDeletionService } from '../src/account-deletion-service.mjs';

function fakePool(handler) {
  const statements = [];
  const client = {
    async query(sql, params = []) {
      statements.push({ sql: String(sql).replace(/\s+/g, ' ').trim(), params });
      return handler(String(sql), params, statements);
    },
    release() {},
  };
  return { statements, connect: async () => client };
}

test('account deletion requires a fixed 30-day grace period', () => {
  const pool = fakePool(() => ({ rows: [] }));
  assert.throws(() => new PostgresAccountDeletionService(pool, { gracePeriodDays: 29 }), /fixed at 30 days/);
});

test('request schedules deletion and revokes identity credentials atomically', async () => {
  const requestedAt = new Date('2026-12-01T10:00:00.000Z');
  const scheduledFor = new Date('2026-12-31T10:00:00.000Z');
  const pool = fakePool((sql) => {
    if (sql.includes('SELECT id,status FROM identities')) return { rows: [{ id: 'mdi_test', status: 'active' }] };
    if (sql.includes('SELECT') && sql.includes('AS organisations')) return { rows: [{ organisations: 0, applications: 0, federation_resources: 0 }] };
    if (sql.includes('UPDATE identities') && sql.includes('pending_deletion')) return { rowCount: 1, rows: [{ deletion_requested_at: requestedAt, deletion_scheduled_for: scheduledFor }] };
    return { rowCount: 1, rows: [] };
  });
  const service = new PostgresAccountDeletionService(pool);
  const result = await service.request('mdi_test', { requestId: 'req-test' });
  assert.equal(result.status, 'pending_deletion');
  assert.equal(result.gracePeriodDays, 30);
  assert.equal(result.scheduledFor, scheduledFor.toISOString());
  assert.ok(pool.statements.some(x => x.sql === 'COMMIT'));
  assert.ok(pool.statements.some(x => x.sql.includes('UPDATE identity_sessions')));
  assert.ok(pool.statements.some(x => x.sql.includes('UPDATE oauth_consents')));
  assert.ok(pool.statements.some(x => x.sql.includes('UPDATE identity_account_tokens')));
  assert.ok(pool.statements.some(x => x.sql.includes('DELETE FROM identity_mfa_enrollments')));
  assert.ok(pool.statements.some(x => x.sql.includes('INSERT INTO identity_audit_events')));
});

test('request refuses to orphan owned organisations and rolls back', async () => {
  const pool = fakePool((sql) => {
    if (sql.includes('SELECT id,status FROM identities')) return { rows: [{ id: 'mdi_test', status: 'active' }] };
    if (sql.includes('AS organisations')) return { rows: [{ organisations: 1, applications: 0, federation_resources: 0 }] };
    return { rowCount: 1, rows: [] };
  });
  const service = new PostgresAccountDeletionService(pool);
  await assert.rejects(service.request('mdi_test'), error => error.code === 'ACCOUNT_DELETION_OWNERSHIP_BLOCKED');
  assert.ok(pool.statements.some(x => x.sql === 'ROLLBACK'));
  assert.ok(!pool.statements.some(x => x.sql.includes("SET status='pending_deletion'")));
});

test('cancellation restores active status without restoring revoked sessions', async () => {
  const pool = fakePool((sql) => {
    if (sql.includes('SELECT id,status') && sql.includes('grace_active')) return { rows: [{ id: 'mdi_test', status: 'pending_deletion', grace_active: true }] };
    if (sql.includes("SET status='active'")) return { rowCount: 1, rows: [{ id: 'mdi_test' }] };
    return { rowCount: 1, rows: [] };
  });
  const result = await new PostgresAccountDeletionService(pool).cancel('mdi_test');
  assert.deepEqual(result, { cancelled: true, status: 'active', requiresNewSession: true });
  assert.ok(pool.statements.some(x => x.sql.includes('identity.deletion.cancelled')));
  assert.ok(!pool.statements.some(x => x.sql.includes('UPDATE identity_sessions')));
});

test('cancellation refuses after database grace period expiry', async () => {
  const pool = fakePool((sql) => {
    if (sql.includes('grace_active')) return { rows: [{ id: 'mdi_test', status: 'pending_deletion', grace_active: false }] };
    return { rowCount: 1, rows: [] };
  });
  await assert.rejects(
    new PostgresAccountDeletionService(pool).cancel('mdi_test'),
    error => error.code === 'ACCOUNT_DELETION_GRACE_EXPIRED',
  );
  assert.ok(pool.statements.some(x => x.sql === 'ROLLBACK'));
});
