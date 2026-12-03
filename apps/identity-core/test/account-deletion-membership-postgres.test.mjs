import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  createPostgresPool,
  PostgresIdentityRepository,
  PostgresOrganisationRegistry,
} from '../src/postgres-persistence.mjs';
import { migrate } from '../src/migrations.mjs';
import { PostgresAccountDeletionService } from '../src/account-deletion-service.mjs';
import { PostgresAccountDeletionDryRun } from '../src/account-deletion-dry-run.mjs';

const connectionString = process.env.IDENTITY_TEST_DATABASE_URL;

test('non-owner organisation membership remains an explicit finalization blocker until separately removed', {
  skip: !connectionString ? 'Set IDENTITY_TEST_DATABASE_URL to a dedicated disposable PostgreSQL database.' : false,
}, async () => {
  const parsed = new URL(connectionString);
  const databaseName = decodeURIComponent(parsed.pathname.slice(1));
  assert.match(databaseName, /(^|[_-])(test|testing)([_-]|$)/i,
    'Refusing to run account deletion integration tests outside a clearly named test database.');

  const pool = await createPostgresPool({ connectionString, max: 3 });
  try {
    await migrate(pool);
    const identities = new PostgresIdentityRepository(pool);
    const organisations = new PostgresOrganisationRegistry(pool);
    const deletion = new PostgresAccountDeletionService(pool);
    const suffix = randomBytes(12).toString('hex');
    const owner = await identities.create({
      email: `membership-owner-${suffix}@example.test`,
      displayName: 'Membership Owner',
      passwordHash: 'scrypt$integration-test',
    });
    const member = await identities.create({
      email: `membership-member-${suffix}@example.test`,
      displayName: 'Membership Member',
      passwordHash: 'scrypt$integration-test',
    });
    const organisation = await organisations.create({
      name: `Membership Test ${suffix}`,
      ownerIdentityId: owner.id,
    });
    await organisations.addMember(organisation.id, member.id, 'developer');

    const scheduled = await deletion.request(member.id, { requestId: `membership-delete-${suffix}` });
    assert.equal(scheduled.status, 'pending_deletion');

    await pool.query(
      "UPDATE identities SET deletion_requested_at=now()-interval '31 days', deletion_scheduled_for=now()-interval '1 day' WHERE id=$1",
      [member.id],
    );

    const beforeRemoval = await new PostgresAccountDeletionDryRun(pool, {
      codeVersion: 'membership-disposition-integration-test',
    }).evaluate();
    const before = beforeRemoval.accounts.find(account => account.identityRef === member.id);
    assert.ok(before, 'pending deletion identity must appear in the due report after its schedule is made due');
    assert.ok(before.blockers.includes('identity_memberships'));
    assert.ok(before.blockers.includes('append_only_audit_actor_references'));

    // Membership disposition is a separate, authorised organisation action;
    // scheduling deletion must not silently erase the organisation record.
    assert.ok(await organisations.membership(organisation.id, member.id));
    assert.equal(await organisations.removeMember(organisation.id, member.id), true);
    assert.equal(await organisations.membership(organisation.id, member.id), null);

    const afterRemoval = await new PostgresAccountDeletionDryRun(pool, {
      codeVersion: 'membership-disposition-integration-test',
    }).evaluate();
    const after = afterRemoval.accounts.find(account => account.identityRef === member.id);
    assert.ok(after);
    assert.ok(!after.blockers.includes('identity_memberships'));
    assert.ok(after.blockers.includes('append_only_audit_actor_references'),
      'removing a membership must not make immutable audit history appear deletable');
    assert.equal(after.status, 'blocked');
    assert.equal(afterRemoval.destructiveExecutionAvailable, false);
  } finally {
    await pool.end();
  }
});
