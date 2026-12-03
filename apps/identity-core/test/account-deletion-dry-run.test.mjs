import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresAccountDeletionDryRun, ACCOUNT_DELETION_DRY_RUN_BATCH_LIMIT } from '../src/account-deletion-dry-run.mjs';

function fakePool(rows = [], failOnSelect = null) {
  const statements = [];
  const client = {
    async query(sql) {
      const statement = String(sql).replace(/\s+/g, ' ').trim();
      statements.push(statement);
      if (statement.startsWith('SELECT') || statement.startsWith('WITH')) {
        if (failOnSelect) throw failOnSelect;
        return { rows };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  return { statements, connect: async () => client };
}

test('dry run is report-only, privacy-minimised and uses a read-only snapshot', async () => {
  const pool = fakePool([{
    identity_id: 'mdi_opaque_1',
    deletion_scheduled_for: '2026-12-01T00:00:00.000Z',
    owned_applications: 0, owned_organisations: 0, owned_federation_resources: 0,
    memberships: 1, sessions: 2, authorization_codes: 0, oauth_consents: 1,
    pending_consents: 0, issued_tokens: 1, refresh_tokens: 1, account_tokens: 0,
    mfa_credentials: 1, mfa_enrollments: 0, recovery_codes: 3,
    mfa_login_challenges: 0, audit_actor_references: 4, organisation_service_identities: 0,
  }]);
  const report = await new PostgresAccountDeletionDryRun(pool, { codeVersion: 'test-sha' }).evaluate();
  assert.equal(report.mode, 'report_only');
  assert.equal(report.dueAccountCount, 1);
  assert.equal(report.blockedAccountCount, 1);
  assert.equal(report.accounts[0].status, 'blocked');
  assert.ok(report.accounts[0].blockers.includes('identity_memberships'));
  assert.ok(report.accounts[0].blockers.includes('append_only_audit_actor_references'));
  assert.equal(report.destructiveExecutionAvailable, false);
  assert.equal(JSON.stringify(report).includes('email'), false);
  assert.ok(pool.statements[0].includes('READ ONLY'));
  assert.ok(pool.statements.some(statement => statement.startsWith('WITH')));
  assert.ok(pool.statements.some(statement => statement.includes('LIMIT 501')));
  assert.equal(pool.statements.at(-1), 'COMMIT');
  assert.ok(pool.statements.every(statement =>
    statement.startsWith('BEGIN') || statement.startsWith('WITH') ||
    statement === 'COMMIT' || statement === 'ROLLBACK'
  ));
  assert.ok(!pool.statements.some(statement => /\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|CREATE)\b/i.test(statement)));
});

test('dry run reports an empty due set without manufacturing an account', async () => {
  const report = await new PostgresAccountDeletionDryRun(fakePool()).evaluate();
  assert.equal(report.dueAccountCount, 0);
  assert.equal(report.blockedAccountCount, 0);
  assert.deepEqual(report.accounts, []);
});

test('dry run rolls back a failed read and releases its connection', async () => {
  const failure = new Error('synthetic read failure');
  const pool = fakePool([], failure);
  await assert.rejects(new PostgresAccountDeletionDryRun(pool).evaluate(), /synthetic read failure/);
  assert.equal(pool.statements.at(-1), 'ROLLBACK');
});

test('dry run rejects invalid code version metadata', () => {
  assert.throws(() => new PostgresAccountDeletionDryRun(fakePool(), { codeVersion: '' }), /code version/);
});


test('dry run bounds each evaluation batch and signals remaining due accounts', async () => {
  const rows = Array.from({ length: ACCOUNT_DELETION_DRY_RUN_BATCH_LIMIT + 1 }, (_, index) => ({
    identity_id: 'mdi_opaque_' + index,
    deletion_scheduled_for: '2026-12-01T00:00:00.000Z',
  }));
  const report = await new PostgresAccountDeletionDryRun(fakePool(rows)).evaluate();
  assert.equal(report.dueAccountCount, ACCOUNT_DELETION_DRY_RUN_BATCH_LIMIT);
  assert.equal(report.batchLimit, ACCOUNT_DELETION_DRY_RUN_BATCH_LIMIT);
  assert.equal(report.hasMoreDueAccounts, true);
});
