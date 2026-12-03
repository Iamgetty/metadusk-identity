# Account deletion retention decision record

**Status:** engineering assessment; not legal approval  
**Scope:** first-party Metadusk Identity (DII) account deletion only  
**Current execution posture:** report-only. No hard-delete worker or destructive SQL is authorized.

## Decision summary

The current schema does not support safe physical deletion of an identity that has append-only audit events. The audit table has an actor foreign key using `ON DELETE SET NULL`, while its immutability trigger rejects every update and delete. A parent identity deletion would therefore cause an update to an audit row and fail. The trigger must not be weakened to make deletion succeed.

The least disruptive interim policy is **retain a minimal, non-authenticating identity tombstone** where an identity has audit references, until privacy/legal owners approve a durable audit-identity design. This is a candidate architecture, not an approved retention basis. A tombstone remains linkable through the identity identifier and may still be personal data; randomising profile fields does not by itself anonymise the record.

No implementation should be selected until retention purpose, legal basis, jurisdiction, retention duration, access, erasure exceptions and backup behavior are approved.

## Audit actor reference options

| Option | Benefits | Risks and prerequisites | Current disposition |
|---|---|---|---|
| Retain a minimal identity tombstone | Preserves existing immutable audit rows and FK integrity; avoids rewriting historical events | Retained ID remains linkable; requires approved retention basis/period, strict access, credential removal and non-authenticating terminal state | Preferred interim engineering candidate; not yet approved |
| Replace actor FK with an opaque immutable actor reference | Decouples audit from live identity lifecycle | Existing audit rows cannot be backfilled while immutability trigger is active; requires carefully reviewed migration strategy, integrity proofs, dual-read period and privacy analysis of linkability | Do not implement yet |
| Set audit actor to NULL during deletion | Simple schema outcome | Conflicts with append-only trigger; destroys actor attribution and may violate audit integrity | Rejected |
| Disable/relax audit immutability | Could permit FK action | Breaks a core security invariant and creates historical tampering risk | Prohibited |

### Tombstone candidate requirements

If separately approved, a tombstone design must:
- Be a terminal, non-authenticating identity state that cannot be reactivated through ordinary APIs, password recovery, federation or support tooling.
- Remove or cryptographically retire authentication secrets and active credentials before tombstoning.
- Avoid retaining email, display name, phone, document data or other profile attributes unless an explicitly approved retention purpose requires them.
- Preserve only the opaque identity key required for referential integrity and a minimal policy/operation record.
- Prevent the retained identifier from being exposed in customer APIs, analytics or ordinary operator interfaces.
- Have a defined retention expiry/review date, access policy, legal-hold behavior and documented treatment at expiry.
- Preserve append-only audit rows without mutation.
- Be tested against backup restore, replica replay, export, support access and identity re-registration.
- Be assessed for pseudonymisation/linkability; do not label it anonymous merely because direct profile fields are removed.

## Non-owner organisation membership

An identity may be a member of an organisation it does not own. The membership FK uses `ON DELETE RESTRICT`; these memberships currently block finalization.

Candidate policy:
- Do not silently delete memberships as a side effect of account-deletion request.
- Require the identity to leave the organisation or an authorised organisation administrator to remove it before finalization.
- Record the membership disposition through the organisation's authorised audit mechanism before removal.
- If a legal hold or retention rule requires the membership record, retain a minimal reference under that approved policy and keep the identity blocked until a compatible schema/retention design exists.
- Do not transfer ownership implicitly. Owner organisations, applications and federation resources remain explicit ownership blockers and require a separately authorised transfer or closure workflow.
- Ensure a pending-deletion identity cannot continue to use its revoked sessions; organisation administrators must not regain access to the identity's credentials or private profile as a side effect of membership cleanup.

Open decisions: whether membership removal is self-service before deletion, admin-mediated, or both; how disputes and inaccessible organisations are handled; what minimal audit record is retained; and the approved retention duration.

## Organisation service identities

Service identities are organisation-scoped credentials, not personal credentials. A membership in another party's organisation does not make those credentials owned by the departing member.

Required controls:
- Keep deletion blocked while the identity owns an organisation; this also blocks organisations that contain service identities.
- The PostgreSQL integration test creates an organisation-scoped service identity, verifies that owner deletion is rejected with `ACCOUNT_DELETION_OWNERSHIP_BLOCKED`, and confirms that the service credential remains valid after the rejected request.
- Service-identity rotation replaces the stored secret hash and advances `token_version`; the old secret must fail authentication.
- Service-identity revocation clears the secret hash, marks the identity revoked and advances `token_version`; the rotated secret must fail authentication.
- OAuth service-token validation is separately tested against scope changes, owner suspension and service-identity revocation so previously issued tokens do not remain valid after those changes.
- Require an explicit ownership transfer or approved organisation closure before account finalization.
- During an approved organisation closure, revoke service-identity tokens and rotate/retire secret material before removing organisation records.
- Record credential retirement and verify that previously issued tokens fail.
- Keep global token/federation revocation records under a separately approved retention policy.
- Never infer that deleting a human identity automatically revokes service identities in organisations owned by someone else.

**Current implementation boundary:** there is no organisation-closure/finalization workflow. The checks above qualify request-time ownership blocking and the existing service-credential rotation/revocation primitives only; they do not authorize deletion of an organisation or its service identities.

## Global revocation records and backup replay

Revocation records without an identity FK cannot be safely treated as cascade children. Define expiry and retention separately for OAuth and federation revocations, including the longest relevant token lifetime, key rotation and incident/legal hold requirements.

Any future deletion tombstone/replay mechanism must:
- Use opaque operation and subject references; exclude email, credentials, evidence and provider payloads.
- Be append-only, authenticated, integrity-protected and idempotent.
- Run after point-in-time restore and before traffic or authentication is enabled.
- Prevent restored identities marked finalized from authenticating until replay completes.
- Fail closed on incomplete, invalid, out-of-order or unverifiable replay.
- Preserve revocation state and avoid resurrecting retired credentials.
- Be tested across repeated restores, partial replay, interrupted replay and replay of newer tombstones against older backups.
- Define backup expiry and any cryptographic key-destruction implications transparently.

## Required approvals before implementation

1. Privacy/legal owners approve purposes, lawful bases, jurisdictional rules, retention periods, erasure exceptions and cross-border implications for each data class.
2. Security approves the audit integrity model, tombstone access controls, key management, incident handling and replay protocol.
3. Product/operations approve membership departure, ownership transfer, organisation closure and support escalation.
4. Database owners approve migration/backfill strategy, locking, compatibility, rollback and restore evidence.
5. Independent review verifies the design and tests before any destructive path is enabled.

## Verification gates

- Keep `PostgresAccountDeletionDryRun` read-only and report-only.
- A zero-blocker dry-run result must remain `requires_retention_policy_review`, never “safe to delete”.
- Do not add DELETE/UPDATE statements to a finalization worker until every approval above is recorded.
- Do not weaken the append-only audit trigger or change its FK action as a workaround.
- Do not hard-delete identities or dependent records in production under this workstream without explicit release approval.
