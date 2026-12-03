const POLICY_VERSION = 'account-deletion-finalization-v1';
const DRY_RUN_BATCH_LIMIT = 500;

const fail = (message, code) => Object.assign(new Error(message), { code });

const DRY_RUN_SQL = `
  WITH due AS (
    SELECT id, deletion_scheduled_for
    FROM identities
    WHERE status = 'pending_deletion'
      AND deletion_scheduled_for <= transaction_timestamp()
    ORDER BY deletion_scheduled_for, id
    LIMIT 501
  )
  SELECT
    due.id AS identity_id,
    due.deletion_scheduled_for,
    (SELECT count(*)::int FROM applications x WHERE x.owner_identity_id = due.id) AS owned_applications,
    (SELECT count(*)::int FROM organisations x WHERE x.owner_identity_id = due.id) AS owned_organisations,
    (SELECT count(*)::int FROM federation_resources x WHERE x.owner_identity_id = due.id) AS owned_federation_resources,
    (SELECT count(*)::int FROM organisation_memberships x WHERE x.identity_id = due.id) AS memberships,
    (SELECT count(*)::int FROM identity_sessions x WHERE x.identity_id = due.id) AS sessions,
    (SELECT count(*)::int FROM oauth_authorization_codes x WHERE x.identity_id = due.id) AS authorization_codes,
    (SELECT count(*)::int FROM oauth_consents x WHERE x.identity_id = due.id) AS oauth_consents,
    (SELECT count(*)::int FROM oauth_pending_consents x WHERE x.identity_id = due.id) AS pending_consents,
    (SELECT count(*)::int FROM oauth_issued_tokens x WHERE x.identity_id = due.id) AS issued_tokens,
    (SELECT count(*)::int FROM oauth_refresh_tokens x WHERE x.identity_id = due.id) AS refresh_tokens,
    (SELECT count(*)::int FROM identity_account_tokens x WHERE x.identity_id = due.id) AS account_tokens,
    (SELECT count(*)::int FROM identity_mfa_credentials x WHERE x.identity_id = due.id) AS mfa_credentials,
    (SELECT count(*)::int FROM identity_mfa_enrollments x WHERE x.identity_id = due.id) AS mfa_enrollments,
    (SELECT count(*)::int FROM identity_recovery_codes x WHERE x.identity_id = due.id) AS recovery_codes,
    (SELECT count(*)::int FROM identity_mfa_login_challenges x WHERE x.identity_id = due.id) AS mfa_login_challenges,
    (SELECT count(*)::int FROM identity_audit_events x WHERE x.actor_identity_id = due.id) AS audit_actor_references,
    (SELECT count(*)::int
       FROM service_identities s
       JOIN organisations o ON o.id = s.organisation_id
      WHERE o.owner_identity_id = due.id) AS organisation_service_identities
  FROM due
  ORDER BY due.deletion_scheduled_for, due.id
`;

const COUNT_FIELDS = [
  'owned_applications', 'owned_organisations', 'owned_federation_resources',
  'memberships', 'sessions', 'authorization_codes', 'oauth_consents',
  'pending_consents', 'issued_tokens', 'refresh_tokens', 'account_tokens',
  'mfa_credentials', 'mfa_enrollments', 'recovery_codes',
  'mfa_login_challenges', 'audit_actor_references',
  'organisation_service_identities',
];

function toSafeAccount(row) {
  const counts = Object.fromEntries(COUNT_FIELDS.map(field => [field, Number(row[field] ?? 0)]));
  const blockers = [];
  if (counts.owned_applications) blockers.push('owned_applications');
  if (counts.owned_organisations) blockers.push('owned_organisations');
  if (counts.owned_federation_resources) blockers.push('owned_federation_resources');
  if (counts.memberships) blockers.push('identity_memberships');
  if (counts.audit_actor_references) blockers.push('append_only_audit_actor_references');
  if (counts.organisation_service_identities) blockers.push('organisation_service_identities');
  return {
    identityRef: row.identity_id,
    scheduledFor: new Date(row.deletion_scheduled_for).toISOString(),
    counts,
    blockers,
    status: blockers.length ? 'blocked' : 'requires_retention_policy_review',
  };
}

/**
 * Read-only report for due first-party DII account deletions.
 * This evaluator never claims that an account is safe to delete: a zero-blocker
 * result still requires approved retention actions and restore qualification.
 */
export class PostgresAccountDeletionDryRun {
  constructor(pool, { codeVersion = 'unknown' } = {}) {
    if (!pool || typeof pool.connect !== 'function') throw new TypeError('A PostgreSQL pool is required.');
    if (typeof codeVersion !== 'string' || codeVersion.length < 1 || codeVersion.length > 128) {
      throw new TypeError('A bounded code version is required.');
    }
    this.pool = pool;
    this.codeVersion = codeVersion;
  }

  async evaluate() {
    const client = await this.pool.connect();
    let transactionOpen = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      transactionOpen = true;
      const result = await client.query(DRY_RUN_SQL);
      const hasMoreDueAccounts = result.rows.length > DRY_RUN_BATCH_LIMIT;
      const accounts = result.rows.slice(0, DRY_RUN_BATCH_LIMIT).map(toSafeAccount);
      const totals = Object.fromEntries(COUNT_FIELDS.map(field => [
        field,
        accounts.reduce((sum, account) => sum + account.counts[field], 0),
      ]));
      await client.query('COMMIT');
      transactionOpen = false;
      return {
        mode: 'report_only',
        policyVersion: POLICY_VERSION,
        codeVersion: this.codeVersion,
        generatedAt: new Date().toISOString(),
        dueAccountCount: accounts.length,
        batchLimit: DRY_RUN_BATCH_LIMIT,
        hasMoreDueAccounts,
        blockedAccountCount: accounts.filter(account => account.status === 'blocked').length,
        totals,
        accounts,
        destructiveExecutionAvailable: false,
      };
    } catch (error) {
      if (transactionOpen) await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

export { POLICY_VERSION as ACCOUNT_DELETION_DRY_RUN_POLICY_VERSION, DRY_RUN_BATCH_LIMIT as ACCOUNT_DELETION_DRY_RUN_BATCH_LIMIT };
