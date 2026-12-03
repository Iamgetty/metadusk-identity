const fail = (message, code, status = 409) => Object.assign(new Error(message), { code, status });

/**
 * First-party DII account deletion scheduling.
 *
 * This service only schedules and cancels deletion. It deliberately does not
 * hard-delete identities or customer-owned resources. Finalization requires a
 * separately qualified retention/ownership workflow.
 */
export class PostgresAccountDeletionService {
  constructor(pool, { gracePeriodDays = 30 } = {}) {
    if (!pool || typeof pool.connect !== 'function') throw new TypeError('A PostgreSQL pool is required.');
    if (!Number.isSafeInteger(gracePeriodDays) || gracePeriodDays !== 30) {
      throw new TypeError('The account deletion grace period is fixed at 30 days.');
    }
    this.pool = pool;
    this.gracePeriodDays = gracePeriodDays;
  }

  async request(identityId, { requestId = null } = {}) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const identity = await client.query(
        "SELECT id,status FROM identities WHERE id=$1 FOR UPDATE",
        [identityId],
      );
      if (!identity.rows[0]) throw fail('Identity was not found.', 'IDENTITY_NOT_FOUND', 404);
      if (identity.rows[0].status !== 'active') {
        throw fail('Only an active identity can request account deletion.', 'IDENTITY_NOT_ACTIVE');
      }

      // Ownership must be transferred before an identity can enter deletion.
      // The existing FK and owner-membership invariants intentionally prevent
      // silently orphaning these resources.
      const owned = await client.query(`
        SELECT
          (SELECT count(*)::int FROM organisations WHERE owner_identity_id=$1) AS organisations,
          (SELECT count(*)::int FROM applications WHERE owner_identity_id=$1) AS applications,
          (SELECT count(*)::int FROM federation_resources WHERE owner_identity_id=$1) AS federation_resources
      `, [identityId]);
      const blockers = owned.rows[0];
      if (blockers.organisations || blockers.applications || blockers.federation_resources) {
        throw fail(
          'Transfer ownership or complete approved removal of all owned organisations, applications, and federation resources before requesting deletion.',
          'ACCOUNT_DELETION_OWNERSHIP_BLOCKED',
        );
      }

      const updated = await client.query(`
        UPDATE identities
        SET status='pending_deletion',
            deletion_requested_at=now(),
            deletion_scheduled_for=now() + interval '30 days',
            updated_at=now()
        WHERE id=$1 AND status='active'
        RETURNING deletion_requested_at,deletion_scheduled_for
      `, [identityId]);
      if (updated.rowCount !== 1) throw fail('Account deletion could not be scheduled.', 'ACCOUNT_DELETION_CONFLICT');

      await client.query(
        "UPDATE identity_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE identity_id=$1 AND revoked_at IS NULL",
        [identityId],
      );
      await client.query(
        "UPDATE oauth_refresh_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE identity_id=$1 AND revoked_at IS NULL",
        [identityId],
      );
      await client.query(
        "UPDATE applications SET token_version=token_version+1,updated_at=now() WHERE owner_identity_id=$1",
        [identityId],
      );
      await client.query(`
        INSERT INTO oauth_token_revocations(jti,client_id,token_use,expires_at)
        SELECT jti,client_id,'oidc_access',expires_at
        FROM oauth_issued_tokens
        WHERE identity_id=$1 AND expires_at>now()
        ON CONFLICT(jti) DO NOTHING
      `, [identityId]);
      await client.query("UPDATE oauth_consents SET revoked_at=COALESCE(revoked_at,now()) WHERE identity_id=$1 AND revoked_at IS NULL", [identityId]);
      await client.query('UPDATE identity_account_tokens SET consumed_at=COALESCE(consumed_at,now()) WHERE identity_id=$1 AND consumed_at IS NULL', [identityId]);
      await client.query('DELETE FROM identity_mfa_enrollments WHERE identity_id=$1', [identityId]);
      await client.query('DELETE FROM oauth_pending_consents WHERE identity_id=$1', [identityId]);
      await client.query(
        'DELETE FROM oauth_authorization_codes WHERE identity_id=$1 AND redeemed_at IS NULL',
        [identityId],
      );
      await client.query('DELETE FROM identity_mfa_login_challenges WHERE identity_id=$1', [identityId]);
      await client.query(`
        INSERT INTO identity_audit_events(actor_identity_id,event_type,subject_type,subject_id,request_id,metadata)
        VALUES($1,'identity.deletion.requested','identity',$1,$2,$3::jsonb)
      `, [identityId, requestId, JSON.stringify({ gracePeriodDays: 30 })]);
      await client.query('COMMIT');
      return {
        status: 'pending_deletion',
        requestedAt: new Date(updated.rows[0].deletion_requested_at).toISOString(),
        scheduledFor: new Date(updated.rows[0].deletion_scheduled_for).toISOString(),
        gracePeriodDays: 30,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async cancel(identityId, { requestId = null } = {}) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query(
        "SELECT id,status,(deletion_scheduled_for > now()) AS grace_active FROM identities WHERE id=$1 FOR UPDATE",
        [identityId],
      );
      const row = current.rows[0];
      if (!row || row.status !== 'pending_deletion') {
        await client.query('COMMIT');
        return { cancelled: false };
      }
      if (row.grace_active !== true) {
        throw fail('The account deletion grace period has expired.', 'ACCOUNT_DELETION_GRACE_EXPIRED', 410);
      }
      const updated = await client.query(`
        UPDATE identities
        SET status='active',deletion_requested_at=NULL,deletion_scheduled_for=NULL,updated_at=now()
        WHERE id=$1 AND status='pending_deletion'
        RETURNING id
      `, [identityId]);
      if (updated.rowCount !== 1) throw fail('Account deletion cancellation conflicted with another request.', 'ACCOUNT_DELETION_CONFLICT');
      await client.query(`
        INSERT INTO identity_audit_events(actor_identity_id,event_type,subject_type,subject_id,request_id,metadata)
        VALUES($1,'identity.deletion.cancelled','identity',$1,$2,'{}'::jsonb)
      `, [identityId, requestId]);
      await client.query('COMMIT');
      // Existing credentials remain revoked. The identity must authenticate
      // again and establish a fresh session after cancellation.
      return { cancelled: true, status: 'active', requiresNewSession: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
