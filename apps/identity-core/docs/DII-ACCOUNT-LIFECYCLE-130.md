# DII account lifecycle and 30-day deletion — 130-item implementation workstream

**Purpose:** complete first-party DII account lifecycle controls, including registration, verification, recovery, MFA, revocation, suspension, and the required 30-day deletion/cancellation period.

**Current finding:** first-party email verification, password recovery, password changes, MFA, and session revocation are implemented in part. The current schema has only `active`, `suspended`, and `closed` identity statuses. There is no account-deletion request timestamp, scheduled finalization timestamp, cancellation endpoint, or finalization worker in the inspected identity-core migrations/routes. Therefore the 30-day deletion lifecycle is not yet implemented.

**Safety:** this workstream must not hard-delete accounts until organization/application ownership, legal holds, audit retention, backup replay, and dependency cleanup policies are qualified. No account data will be deleted by this documentation task.

**Completion rule:** each item requires implementation and automated/operational evidence as appropriate. Do not mark an item complete merely because a design document mentions it.


## 1. Lifecycle model and invariants
- [ ] 1. Define active, suspended, pending-deletion and closed account states
- [ ] 2. Define authoritative lifecycle transition table
- [ ] 3. Define allowed transition actors and authorization
- [ ] 4. Prevent direct transitions that bypass lifecycle service
- [ ] 5. Define immutable identity identifier semantics
- [ ] 6. Define normalized email uniqueness during deletion grace period
- [ ] 7. Define email reuse policy after final deletion
- [ ] 8. Define account ownership and organization ownership consequences
- [ ] 9. Define service-identity and application ownership consequences
- [ ] 10. Define legal hold and regulatory retention override rules

## 2. Registration and activation
- [ ] 11. Require explicit terms and privacy notice version at registration
- [ ] 12. Record consent timestamp using server clock
- [ ] 13. Prevent caller-supplied identity status
- [ ] 14. Prevent caller-supplied email-verified state
- [ ] 15. Enforce normalized email uniqueness under concurrency
- [ ] 16. Use generic duplicate-account responses where enumeration risk applies
- [ ] 17. Require verification delivery capability for first-party registration
- [ ] 18. Keep unverified registration from receiving privileged sessions where policy requires it
- [ ] 19. Bound verification resend frequency
- [ ] 20. Expire and invalidate superseded verification tokens

## 3. Email verification security
- [ ] 21. Generate cryptographically random verification tokens
- [ ] 22. Persist only token digests
- [ ] 23. Bind tokens to identity and purpose
- [ ] 24. Set explicit verification-token expiry
- [ ] 25. Consume tokens atomically exactly once
- [ ] 26. Reject expired and previously consumed tokens
- [ ] 27. Rate-limit token requests by identity and network context
- [ ] 28. Use generic public responses for unknown email addresses
- [ ] 29. Invalidate outstanding tokens after email-address change
- [ ] 30. Require re-verification after changing the primary email

## 4. Password and recovery lifecycle
- [ ] 31. Use versioned password-hash parameters
- [ ] 32. Reject malformed and unsupported encoded hashes
- [ ] 33. Apply constant-time digest comparison
- [ ] 34. Use a fixed-cost dummy verification for unknown accounts
- [ ] 35. Use generic authentication failure messages
- [ ] 36. Generate high-entropy reset tokens
- [ ] 37. Persist only reset-token digests
- [ ] 38. Atomically consume reset tokens
- [ ] 39. Invalidate other reset tokens after successful recovery
- [ ] 40. Revoke sessions and refresh tokens after password reset

## 5. MFA lifecycle
- [ ] 41. Require recent authentication before MFA enrollment
- [ ] 42. Encrypt TOTP secrets with qualified AEAD
- [ ] 43. Bind enrollment challenges to one identity
- [ ] 44. Expire enrollment challenges
- [ ] 45. Limit enrollment confirmation attempts
- [ ] 46. Prevent concurrent active enrollments
- [ ] 47. Prevent TOTP replay across login and disable operations
- [ ] 48. Hash recovery codes before persistence
- [ ] 49. Consume recovery codes atomically once
- [ ] 50. Revoke sessions after MFA removal

## 6. Session and credential revocation
- [ ] 51. Revoke all sessions on account suspension
- [ ] 52. Revoke all sessions on account closure
- [ ] 53. Revoke OAuth refresh tokens on lifecycle transition
- [ ] 54. Increment application token versions on ownership security changes
- [ ] 55. Increment service-identity token versions on security changes
- [ ] 56. Revoke outstanding authorization codes
- [ ] 57. Clear pending OAuth consent requests
- [ ] 58. Invalidate active MFA login challenges
- [ ] 59. Record revocation completion before returning success
- [ ] 60. Test partial failure rollback across all revocation writes

## 7. Deletion request and grace period
- [x] 61. Define a 30-day deletion grace period
- [x] 62. Require authenticated recent reauthentication for deletion requests
- [x] 63. Require MFA proof when MFA is enabled
- [x] 64. Require explicit confirmation distinct from ordinary profile update
- [x] 65. Record requested-at and scheduled-at timestamps
- [x] 66. Use database time as lifecycle authority
- [x] 67. Transition active identity to pending-deletion atomically
- [x] 68. Reject duplicate pending-deletion requests safely
- [x] 69. Revoke interactive sessions immediately after request
- [x] 70. Revoke refresh tokens and invalidate owned application credentials immediately after request

## 8. Deletion cancellation
- [x] 71. Expose a credential-verified cancellation recovery endpoint
- [x] 72. Require the identity to remain inside the grace period
- [x] 73. Lock lifecycle row during cancellation
- [ ] 74. Reject cancellation after finalization begins
- [x] 75. Restore active status without restoring revoked sessions
- [x] 76. Require fresh credential verification and establish a new session after cancellation
- [ ] 77. Preserve verified-email status unless email changed
- [ ] 78. Invalidate stale deletion confirmation tokens
- [ ] 79. Make cancellation idempotent
- [ ] 80. Test concurrent cancellation and finalization races

## 9. Final deletion and dependencies
- [ ] 81. Define finalization worker ownership and scheduling
- [ ] 82. Select due accounts using bounded database batches
- [ ] 83. Lock due identity rows with skip-locked semantics
- [ ] 84. Respect legal holds and approved retention exceptions
- [ ] 85. Transfer or close organization ownership before deletion
- [ ] 86. Revoke and remove owned OAuth applications under policy
- [ ] 87. Revoke service identities and associated credentials
- [ ] 88. Remove or anonymize personal account-security records
- [ ] 89. Remove MFA credentials and recovery codes
- [ ] 90. Delete identity only after dependent foreign-key policies are satisfied

## 10. Privacy and audit
- [ ] 91. Define personal-data inventory for identity deletion
- [ ] 92. Define immutable security audit retention separately from profile data
- [ ] 93. Avoid writing raw email, tokens or secrets to logs
- [ ] 94. Use opaque identity references in operational metrics
- [ ] 95. Record lifecycle actor and reason using minimized metadata
- [ ] 96. Document deletion scope across backups and replicas
- [ ] 97. Define backup expiry and restore-time deletion replay
- [ ] 98. Define subject-access and deletion confirmation evidence
- [ ] 99. Prevent deleted identity data from reappearing through restore workflows
- [ ] 100. Obtain privacy/legal approval for final retention policy

## 11. API and authorization
- [x] 101. Use authenticated routes for deletion request and cancellation
- [x] 102. Apply account-security rate limits to lifecycle endpoints
- [x] 103. Reject unknown JSON fields on lifecycle requests
- [x] 104. Return stable machine-readable lifecycle error codes
- [x] 105. Avoid exposing whether unrelated identities exist
- [x] 106. Require self-service identity match for personal deletion
- [ ] 107. Require privileged approval for organization ownership exceptions
- [ ] 108. Document endpoint idempotency semantics
- [x] 109. Set no-store headers on all lifecycle responses
- [x] 110. Keep customer-installed provider lifecycle behavior customer-owned

## 12. Reliability and recovery
- [x] 111. Make lifecycle state changes transactional
- [x] 112. Use database constraints for valid state and timestamp combinations
- [ ] 113. Handle database outages without claiming success
- [ ] 114. Ensure worker retries cannot double-finalize accounts
- [ ] 115. Define dead-letter and operator recovery process without PII payloads
- [ ] 116. Test worker crash before commit
- [ ] 117. Test worker crash after commit
- [ ] 118. Test database failover during request
- [ ] 119. Test restore from backup with deletion tombstones
- [ ] 120. Publish lifecycle operational runbook

## 13. Testing and release qualification
- [ ] 121. Test all valid lifecycle transitions
- [ ] 122. Test every forbidden lifecycle transition
- [ ] 123. Test duplicate registration and email normalization races
- [ ] 124. Test token replay and expiry boundaries
- [ ] 125. Test concurrent password reset consumption
- [ ] 126. Test session revocation across multiple devices
- [ ] 127. Test MFA-enabled deletion confirmation
- [ ] 128. Test organization owner deletion dependencies
- [ ] 129. Test legal hold and retention exceptions
- [ ] 130. Run clean-database migration and rollback verification

## Existing implementation observations

- [x] First-party email verification request/completion methods exist.
- [x] Password reset request/completion methods exist.
- [x] Password change revokes sessions and OAuth credentials in a transaction.
- [x] TOTP enrollment, replay protection, recovery codes and disable flow exist.
- [x] Account-security rate-limit integration exists in HTTP routes.
- [ ] Account deletion lifecycle is only partially implemented; see the current implementation boundary below.
- [ ] Finalization worker and ownership/dependency policy are not implemented.
- [ ] End-to-end deletion and restore/replay qualification is not complete.


## Implementation progress — 2026-12-03

Implemented on the current implementation branch (not deployed):

- Migration `0017_account_deletion_grace_period.sql` adds the `pending_deletion` identity state, request/scheduled timestamps, a database check enforcing at least 30 days, and a partial due-account index.
- `PostgresAccountDeletionService.request()` locks the identity row, refuses requests while any organisation, OAuth application, or federation resource remains owned by the identity, transitions the identity atomically, revokes interactive sessions and refresh tokens, increments application token versions, revokes outstanding access tokens, clears pending consent/authorization state and MFA login challenges, and writes an audit event.
- The HTTP `POST /v1/account-deletion/requests` endpoint is first-party DII-only, rate-limited, requires a session authenticated within the preceding 10 minutes, the exact `DELETE MY ACCOUNT` confirmation phrase, and a current unused TOTP proof when MFA is enabled. It returns a 202 schedule and clears the current session cookie.
- `PostgresAccountDeletionService.cancel()` locks the identity row, uses PostgreSQL time to enforce the grace-period boundary, restores active status, records an audit event, and does not restore revoked credentials. The unauthenticated recovery route requires the account email and current password, plus a current unused TOTP proof when MFA is enabled, and creates a fresh session only after successful cancellation.
- Automated service tests cover the fixed grace period, scheduling, ownership blockers, transactional rollback, cancellation, and expiry.
- Added a real-PostgreSQL integration test against the migrated disposable test schema. It exercises scheduling, the 30-day timestamps, session revocation, duplicate-request rejection, cancellation with a fresh session, and cancellation after the grace period has expired.
- Added HTTP route tests for recent authentication, exact confirmation, unknown-field rejection, MFA failure, ownership-conflict status mapping, rate limiting, session-cookie clearing, fresh-session creation, and customer-installed mode remaining unavailable.
- Added authentication-service tests using real password hashing and verification. They verify password and MFA gates, generic unknown/non-pending recovery errors, cancellation-race handling, and that a new session is created only after successful cancellation.
- CI for commit `46384f7b07d548ce04878985ee98eee4056882b0` passed: identity-core tests (321 passed, 0 failed, 2 skipped), CLI, SDK, service typecheck/tests, container/Compose, secret/dependency/SBOM, release gate, and staging HTTP smoke.

Not yet complete and therefore not launch-ready:

- A separate idempotency-key contract and broader end-to-end MFA abuse tests remain to be completed.
- Cancellation recovery is now exposed through a dedicated unauthenticated recovery route requiring the account email, current password, and a current unused TOTP code when MFA is enabled. It is rate-limited and creates a fresh session only after successful cancellation.
- No due-account finalization worker exists. No identity or dependent data is hard-deleted.
- Legal holds, statutory retention, backup/replica deletion replay, ownership-transfer UX, and restore qualification remain unresolved.
- The account-deletion service is wired only into the first-party PostgreSQL persistence composition; customer-installed/headless provider mode remains customer-owned and unchanged.

Do not mark this workstream complete until the remaining items have dedicated implementation, tests, operational controls, and release evidence.
