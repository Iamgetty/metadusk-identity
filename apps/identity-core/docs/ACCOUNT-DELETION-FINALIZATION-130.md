# Account deletion finalization and retention — 130-item implementation workstream

**Scope:** qualify the safeguards required before any first-party DII account can be permanently deleted. This workstream begins with inventory, policy, schema and dry-run evidence. It does not authorize production deletion, provider activation, or irreversible infrastructure changes.

**Hard safety boundary:** no hard-delete worker may execute destructive statements in production until legal/privacy approval, dependency handling, backup/restore replay, independent review, and explicit release approval are recorded. The first worker milestone is report-only dry run.

**Current baseline (2026-12-03):** deletion requests and 30-day cancellation are implemented on the implementation branch. Commit `7cc099ad02952588eda18653aa51d36d8ddfa2d1` passed verification platform CI (all 7 jobs, including Identity Core PostgreSQL integration) and the staging runtime smoke workflow (both PostgreSQL account-security integration and synthetic-provider HTTP smoke). The PostgreSQL integration suite now also verifies that an organisation owner cannot schedule deletion while an organisation-scoped service identity remains attached, and that the service credential stays valid after the rejected request. Existing rotation/revocation assertions verify old secrets are rejected. This does not qualify an organisation-closure workflow, a finalization worker or every dependent-table deletion statement.

## A. Policy and data inventory
- [ ] 1. Define the legal entity acting as data controller for first-party DII accounts
- [x] 2. Inventory every identity-linked table across all identity-core migrations (17 migrations inspected; identity-linked table inventory recorded below)
- [ ] 3. Inventory identity references in verification, audit, federation and service domains
- [ ] 4. Classify each field as profile, credential, security, operational, financial, legal or audit data
- [ ] 5. Map each data class to its lawful purpose and retention basis
- [ ] 6. Define jurisdiction-specific retention overrides for the initial launch cohort
- [ ] 7. Define the minimum account data retained after a deletion request
- [ ] 8. Define the minimum account data retained after finalization
- [ ] 9. Define whether pseudonymisation is permitted for each retained record class
- [ ] 10. Define how conflicting deletion and statutory-retention duties are resolved
- [ ] 11. Define legal-hold authority and the evidence required to create a hold
- [ ] 12. Define who may release a legal hold and require dual approval
- [ ] 13. Define retention-policy versioning and effective dates
- [ ] 14. Define customer-facing deletion disclosures and confirmation content
- [ ] 15. Obtain documented privacy/legal approval before enabling finalization

## B. Dependency graph and ownership
- [x] 16. Enumerate all direct foreign keys referencing identities (including audit actor reference)
- [x] 17. Enumerate indirect references through organisations and memberships
- [x] 18. Enumerate OAuth applications and their issued credentials
- [x] 19. Enumerate service identities and organisation-scoped secrets (organisation-owned service credentials, token-version revocation, rotation and retirement paths inspected and exercised)
- [x] 20. Enumerate federation resources, clients, grants and issued tokens
- [ ] 21. Enumerate verification-provider references without copying customer payloads
- [x] 22. Enumerate audit events and their actor/subject foreign-key behavior
- [ ] 23. Enumerate billing, support and incident records if introduced by later services
- [ ] 24. Define dependency ownership and accountable service for each table
- [ ] 25. Define transfer workflow for organisation ownership
- [ ] 26. Define transfer workflow for OAuth application ownership
- [ ] 27. Define transfer workflow for federation resource ownership
- [ ] 28. Define service-identity retirement when an organisation is closed
- [ ] 29. Define behavior for memberships where the deleting identity is not the owner
- [ ] 30. Block finalization when any unresolved dependency remains

## C. Legal holds and retention enforcement
- [ ] 31. Design a legal-hold record with opaque identity reference and policy reason code
- [ ] 32. Store hold evidence references rather than raw legal documents in identity-core
- [ ] 33. Require an authorized actor for hold creation
- [ ] 34. Require a second authorized actor for hold release
- [ ] 35. Record hold creation, extension, review and release as append-only audit events
- [ ] 36. Define hold expiry and mandatory review dates
- [ ] 37. Prevent due-account selection while a valid hold exists
- [ ] 38. Prevent a hold from being bypassed by changing account status
- [ ] 39. Define partial-retention behavior when only some data is legally retained
- [ ] 40. Define retention expiry processing independently of account finalization
- [ ] 41. Prevent retention rules from being shortened by ordinary application configuration
- [ ] 42. Validate retention-policy changes through migration and policy review
- [ ] 43. Test hold creation racing with finalization claim
- [ ] 44. Test hold release racing with a dry-run evaluation
- [ ] 45. Obtain sign-off for every retention category and jurisdiction

## D. Lifecycle state and finalization ledger
- [ ] 46. Define a distinct finalization-eligible state separate from pending deletion
- [ ] 47. Define a finalization-claimed state with bounded lease semantics
- [ ] 48. Define a finalization-completed tombstone state
- [ ] 49. Define a finalization-blocked state with safe reason codes
- [ ] 50. Define a finalization-failed state and retry classification
- [ ] 51. Add database constraints for every permitted lifecycle transition
- [ ] 52. Add an append-only finalization ledger keyed by opaque operation ID
- [ ] 53. Store policy version and dependency-inventory version in each ledger entry
- [ ] 54. Store timestamps for eligibility, claim, completion and last retry
- [ ] 55. Store bounded attempt count and next retry time
- [ ] 56. Store no raw passwords, tokens, identity documents or provider payloads in the ledger
- [ ] 57. Make operation IDs unique and idempotent
- [ ] 58. Enforce compare-and-set transitions from pending deletion
- [ ] 59. Prevent cancellation after a finalization claim has begun
- [ ] 60. Define a safe administrative release from a stale claim

## E. Worker architecture and scheduling
- [ ] 61. Keep the worker in first-party DII infrastructure, never in customer-installed MTS
- [ ] 62. Use a separately permissioned database role for finalization
- [ ] 63. Give the worker read-only access during the dry-run milestone
- [ ] 64. Select due accounts in bounded batches
- [ ] 65. Use database time as the sole eligibility clock
- [ ] 66. Use row locks and SKIP LOCKED for concurrent workers
- [ ] 67. Bound transaction duration and rows processed per batch
- [ ] 68. Bound total runtime and memory per worker invocation
- [ ] 69. Use a lease to recover claims after worker termination
- [ ] 70. Make retries safe after process crash and database failover
- [ ] 71. Separate evaluation from execution so policy checks can be reviewed
- [ ] 72. Require a dry-run report before any destructive execution mode exists
- [ ] 73. Require explicit feature gating that defaults permanently off
- [ ] 74. Reject destructive mode when required policy evidence is missing
- [ ] 75. Publish a runbook for pausing and resuming the worker

## F. Dry-run evaluation
- [ ] 76. Implement a report-only evaluator that performs no data mutation
- [ ] 77. Report due-account counts without exposing email addresses
- [ ] 78. Report legal-hold blockers by opaque reason code
- [ ] 79. Report unresolved dependency classes and aggregate counts
- [ ] 80. Report retention exceptions without disclosing retained content
- [ ] 81. Report rows that would be anonymized, deleted or retained by policy
- [ ] 82. Include the policy and code version in every dry-run report
- [ ] 83. Make report generation deterministic for a fixed database snapshot
- [ ] 84. Sign or integrity-protect exported dry-run evidence
- [ ] 85. Prevent report output from containing tokens, email addresses or document data
- [ ] 86. Compare successive dry runs and explain count deltas
- [ ] 87. Alert on unexpected spikes in eligible or blocked identities
- [ ] 88. Test that dry-run mode cannot issue INSERT, UPDATE, DELETE or DDL statements
- [ ] 89. Run dry-run against synthetic fixtures for every blocker class
- [ ] 90. Obtain human review of dry-run evidence before advancing

## G. Data handling and deletion execution design
- [ ] 91. Define per-table action: delete, anonymize, retain or transfer
- [ ] 92. Define deterministic execution order from the dependency graph
- [ ] 93. Define transaction boundaries and bounded sub-batches
- [ ] 94. Define how large dependency sets are resumed safely
- [ ] 95. Define how audit history is retained without retaining unnecessary personal data
- [ ] 96. Define whether actor identifiers are pseudonymised after retention expiry
- [ ] 97. Define treatment of MFA credentials and recovery-code digests
- [ ] 98. Define treatment of email verification and password-reset token records
- [ ] 99. Define treatment of OAuth consents, codes, refresh tokens and access-token revocations
- [ ] 100. Define treatment of application and service-identity secrets
- [ ] 101. Define treatment of organisation membership and invitation records
- [ ] 102. Define treatment of federation resources and trust metadata
- [ ] 103. Define treatment of provider correlation identifiers and callback references
- [ ] 104. Define secure handling of database snapshots and temporary export files
- [ ] 105. Prove that execution never copies customer verification payloads into DII

## H. Backup, replicas and disaster recovery
- [ ] 106. Define backup retention periods and deletion limitations transparently
- [ ] 107. Define deletion tombstone format for backup replay
- [ ] 108. Ensure tombstones contain only opaque identifiers and required policy metadata
- [ ] 109. Replay tombstones after point-in-time restore before serving traffic
- [ ] 110. Prevent restored identities from authenticating before replay completes
- [ ] 111. Define replica lag and deletion completion semantics
- [ ] 112. Define treatment of read replicas and analytics copies
- [ ] 113. Define encrypted backup expiry and key-destruction implications
- [ ] 114. Test restore with pending-deletion identities
- [ ] 115. Test restore with finalized identities and tombstone replay
- [ ] 116. Test replay idempotency across repeated restore attempts
- [ ] 117. Test worker recovery after primary database failover
- [ ] 118. Record restore evidence without copying personal data into test reports
- [ ] 119. Block finalization release until restore tests pass
- [ ] 120. Obtain independent disaster-recovery review

## I. Verification, operations and release gates
- [ ] 121. Add real-PostgreSQL integration tests for every finalization SQL statement
- [ ] 122. Add concurrency tests for request, cancellation, hold and claim races
- [ ] 123. Add property tests for allowed and forbidden state transitions
- [ ] 124. Add fault-injection tests for every transaction boundary
- [ ] 125. Add least-privilege tests for worker database permissions
- [ ] 126. Add privacy tests for logs, metrics, traces and exported reports
- [ ] 127. Add migration clean-install, upgrade and drift tests
- [ ] 128. Add operator approval and break-glass audit tests
- [ ] 129. Require independent security/privacy sign-off and release evidence
- [ ] 130. Keep production destructive execution disabled until explicit user approval



## Schema-grounded dependency inventory (migrations 0001–0017)

The following inventory is based on the complete `apps/identity-core/migrations` directory on the implementation branch, not assumptions about future services.

### Direct identity foreign-key references

| Table | FK action / relationship | Dry-run count | Finalization implication |
|---|---|---|---|
| `identity_sessions` | `identity_id → identities.id ON DELETE CASCADE` | `sessions` | Revoked at request; cascade is not a retention decision |
| `applications` | `owner_identity_id → identities.id ON DELETE RESTRICT` | `owned_applications` | Hard ownership blocker; transfer/approved retirement required |
| `organisations` | `owner_identity_id → identities.id ON DELETE RESTRICT` | `owned_organisations` | Hard ownership blocker; organisation has owner-membership invariant |
| `organisation_memberships` | `identity_id → identities.id ON DELETE RESTRICT` | `memberships` | Includes non-owner memberships; current request path does not clear them |
| `oauth_authorization_codes` | identity and client FKs cascade | `authorization_codes` | Pending codes are consumed/deleted during request; redeemed records may remain |
| `oauth_consents` | identity and client FKs cascade | `oauth_consents` | Revoked at request; retention treatment still requires policy |
| `federation_resources` | `owner_identity_id → identities.id ON DELETE RESTRICT` | `owned_federation_resources` | Hard ownership blocker |
| `identity_audit_events` | `actor_identity_id → identities.id ON DELETE SET NULL` | `audit_actor_references` | **Critical conflict:** migration 0003 installs a BEFORE UPDATE OR DELETE trigger that rejects all audit-row mutation. FK SET NULL during identity deletion therefore conflicts with audit immutability and must be resolved by an approved design before any hard delete |
| `oauth_pending_consents` | identity and client FKs cascade | `pending_consents` | Pending rows are deleted at request; payload retention policy still needs approval |
| `oauth_issued_tokens` | identity and client FKs cascade | `issued_tokens` | Access-token issuance/correlation rows; revocation tombstones are separate |
| `identity_account_tokens` | identity FK cascade | `account_tokens` | Reset/verification tokens are consumed at request |
| `identity_mfa_credentials` | identity FK cascade | `mfa_credentials` | Encrypted MFA secret and replay counter; retention/deletion action needs policy |
| `identity_mfa_enrollments` | identity FK cascade | `mfa_enrollments` | Pending enrollments are deleted at request |
| `identity_recovery_codes` | identity FK cascade | `recovery_codes` | Used and unused recovery-code digests remain until finalization |
| `identity_mfa_login_challenges` | identity FK cascade | `mfa_login_challenges` | Challenges are deleted at request |
| `oauth_refresh_tokens` | identity and client FKs cascade | `refresh_tokens` | Revoked at request; token-family retention still needs policy |

### Indirect and global records

- `service_identities` have no direct identity FK; they belong to `organisations` with ON DELETE CASCADE. Their token versions and secret hashes are sensitive organisation credentials. The dry run counts service identities beneath organisations owned by the due identity. Membership in an organisation owned by someone else does not transfer that organisation's service identities to the member.
- `oauth_token_revocations` and `federation_token_revocations` are global revocation records without an identity FK. They cannot be treated as ordinary cascade children; expiry/retention and backup replay policy must be specified.
- `oauth_signing_keys` are global key metadata, not identity-owned rows.
- `identity_account_security_rate_limits` are keyed by a hash bucket and have no identity FK. Expiry cleanup is separate from identity finalization.
- No billing, support or incident tables appear in these 17 identity-core migrations. This does not prove such data is absent from other services or future migrations.

### Dry-run implementation and evidence

- Added `src/account-deletion-dry-run.mjs`: due accounts are selected using database transaction time in a REPEATABLE READ, READ ONLY transaction. The due CTE itself is capped at 501 rows (500 report rows plus one overflow sentinel), so the database does not aggregate an unbounded due-account set. It reports opaque identity references, schedule timestamps and bounded per-table counts; it does not select email, password, token, document or provider payload fields.
- The evaluator reports ownership, membership and append-only audit actor references as blockers. A zero-blocker result is explicitly labelled `requires_retention_policy_review`, never “safe to delete”.
- Added `test/account-deletion-dry-run.test.mjs` for read-only transaction mode, absence of DML/DDL, empty result, blocker classification, SQL-level LIMIT 501, overflow signaling and rollback on read failure. The preceding CI run passed the test suite and real PostgreSQL scheduling/cancellation integration; the current branch commit's full CI and staging PostgreSQL verification remain in progress.
- The current request path blocks owned organisations, applications and federation resources, but does not remove non-owner organisation memberships. Since memberships reference identities with ON DELETE RESTRICT, they remain a hard finalization dependency.
- Audit actor references are an additional hard blocker: the existing SET NULL FK action is incompatible with the append-only audit trigger. Do not disable or weaken audit immutability to make deletion pass.
- No legal-hold table, retention-policy engine, finalization ledger, worker, tombstone replay or destructive execution path was added.

## Current findings to resolve before implementation advances

- Added `docs/ACCOUNT-DELETION-RETENTION-DECISIONS.md` as an engineering assessment of audit actor retention, non-owner memberships, organisation service identities, global revocations and backup replay. It records candidate approaches and required approvals; it does not represent legal approval or authorize implementation.

1. A real-PostgreSQL integration test now exercises account-deletion scheduling and cancellation against the migrated test schema, including grace-period timestamps, session revocation, duplicate requests, cancellation, and expired cancellation. Finalization SQL does not exist and will require its own real-PostgreSQL qualification.
2. The unreachable `applications.token_version` update was removed. The hard ownership blocker remains in place for organisations, applications, and federation resources.
3. The current deletion transaction does not explicitly increment `service_identities.token_version`. The service-identity dependency policy must establish whether all such identities are covered by organisation ownership blockers; if not, revoke them explicitly before allowing deletion.
4. HTTP coverage now exercises recent-authentication enforcement, exact confirmation, unknown-field rejection, MFA failure, ownership-blocker mapping, rate limiting, cookie clearing, fresh-session response, and customer-installed capability unavailability. Authentication-service tests now exercise real password hashing/verification, MFA proof, generic unknown/non-pending recovery errors, cancellation race failure, and fresh-session creation. Additional real-PostgreSQL HTTP/MFA replay and concurrent lifecycle race coverage remains.
5. No finalization worker, legal-hold schema, retention policy engine, tombstone replay or destructive execution path is implemented.

**Release status:** scheduling and cancellation only. No finalization execution is implemented or authorized.
