# Identity backup, restore and deletion-replay qualification — 130-item workstream

**Scope:** qualify backup/restore behavior for first-party Metadusk Identity (DII), including pending deletion, retained audit references, credential revocation and any future approved tombstone replay. This workstream is design, inventory and test planning only. It does not authorize production restore operations, deletion execution, key destruction or changes to backup retention.

**Safety boundary:** no production backup is to be restored, overwritten, expired or deleted as part of this workstream. No destructive deletion worker may be enabled. Customer-installed MTS remains stateless, database-free and outside this DII backup scope.

**Baseline:** the account-deletion dry-run evaluator is read-only, runs under REPEATABLE READ READ ONLY, caps each report at 500 rows (with a 501st overflow sentinel), and never labels an account safe to delete. Account deletion request/cancellation is implemented with a fixed 30-day grace period. Audit actor rows are append-only and currently use an identity FK with ON DELETE SET NULL, which conflicts with physical identity deletion. The retention decision record treats a minimal non-authenticating tombstone as a candidate only, not an approved policy. There is no finalization worker or replay implementation.

## A. Backup inventory and ownership
- [ ] 1. Identify every production DII PostgreSQL cluster and its authoritative region
- [ ] 2. Identify every staging DII PostgreSQL cluster separately from production
- [ ] 3. Inventory automated snapshot schedules for each cluster
- [ ] 4. Inventory point-in-time recovery windows for each cluster
- [ ] 5. Inventory logical backup jobs and their output formats
- [ ] 6. Inventory physical backup jobs and their output formats
- [ ] 7. Identify backup encryption keys and their owning security boundary
- [ ] 8. Identify who can create, read, copy, restore and expire backups
- [ ] 9. Identify cross-region backup copies and replication destinations
- [ ] 10. Identify read replicas and their recovery relationships
- [ ] 11. Identify analytics exports containing identity-linked records
- [ ] 12. Identify operational exports and temporary database dumps
- [ ] 13. Identify backup catalog metadata and its retention period
- [ ] 14. Identify restore tooling versions and supported PostgreSQL versions
- [ ] 15. Record accountable service owners for each backup path

## B. Data classification and backup scope
- [ ] 16. Map identity profile columns to backup data classes
- [ ] 17. Map password hashes and authentication secrets to backup data classes
- [ ] 18. Map MFA credentials and recovery-code digests to backup data classes
- [ ] 19. Map sessions and refresh-token records to backup data classes
- [ ] 20. Map OAuth applications and client-secret hashes to backup data classes
- [ ] 21. Map service identities and secret hashes to backup data classes
- [ ] 22. Map OAuth and federation revocation records to backup data classes
- [ ] 23. Map append-only audit events and actor references to backup data classes
- [ ] 24. Map organisation memberships and ownership references to backup data classes
- [ ] 25. Map provider correlation references without exporting verification payloads
- [ ] 26. Identify tables excluded from backups and justify each exclusion
- [ ] 27. Identify database extensions and external dependencies needed for restore
- [ ] 28. Identify secrets that must be restored from a separate secret manager
- [ ] 29. Identify keys that must never be embedded in database backups
- [ ] 30. Obtain privacy/security review of the complete backup data map

## C. Recovery objectives and authorization
- [ ] 31. Define DII recovery time objective by environment
- [ ] 32. Define DII recovery point objective by environment
- [ ] 33. Define recovery objectives for identity authentication specifically
- [ ] 34. Define recovery objectives for OAuth token validation specifically
- [ ] 35. Define recovery objectives for audit availability
- [ ] 36. Define who can declare a DII recovery incident
- [ ] 37. Require dual authorization for production restore
- [ ] 38. Define emergency restore authorization and retrospective review
- [ ] 39. Define separation of duties between backup operator and approver
- [ ] 40. Record evidence required before a restore can be declared complete
- [ ] 41. Define conditions that require authentication to remain disabled
- [ ] 42. Define conditions that require token issuance to remain disabled
- [ ] 43. Define conditions that require federation to remain disabled
- [ ] 44. Define customer and regulator notification decision ownership
- [ ] 45. Obtain operational and security approval of recovery objectives

## D. Restore isolation and integrity
- [ ] 46. Build an isolated restore environment with no production traffic route
- [ ] 47. Deny outbound network access by default during restore testing
- [ ] 48. Use synthetic identities and synthetic credentials in restore fixtures
- [ ] 49. Verify backup checksum before restore begins
- [ ] 50. Verify backup signature or authenticated catalog metadata where supported
- [ ] 51. Verify the backup encryption key is available through approved key custody
- [ ] 52. Verify restore tooling rejects an unsupported backup format
- [ ] 53. Verify restore tooling rejects a mismatched database major version
- [ ] 54. Verify migration ledger integrity after restore
- [ ] 55. Verify migration checksums against the approved release manifest
- [ ] 56. Verify expected extensions and collation settings after restore
- [ ] 57. Verify foreign-key and check constraints after restore
- [ ] 58. Verify append-only audit triggers remain enabled after restore
- [ ] 59. Verify database roles and grants match the least-privilege manifest
- [ ] 60. Produce a restore integrity report containing no personal data

## E. Pending deletion and grace-period recovery
- [ ] 61. Restore a snapshot containing an active synthetic identity
- [ ] 62. Restore a snapshot containing a pending-deletion synthetic identity
- [ ] 63. Verify pending-deletion timestamps survive restore exactly
- [ ] 64. Verify the 30-day schedule is not recalculated from restore time
- [ ] 65. Verify an unexpired grace period remains cancellable after restore
- [ ] 66. Verify an expired grace period cannot be cancelled after restore
- [ ] 67. Verify pending-deletion identities cannot create new sessions after restore
- [ ] 68. Verify restored sessions for pending-deletion identities remain unusable
- [ ] 69. Verify password recovery cannot reactivate a pending-deletion identity
- [ ] 70. Verify MFA recovery cannot reactivate a pending-deletion identity
- [ ] 71. Verify OAuth authorization cannot use a pending-deletion identity
- [ ] 72. Verify federation cannot use a pending-deletion identity
- [ ] 73. Verify cancellation requires fresh authentication after restore
- [ ] 74. Verify cancellation does not resurrect revoked sessions or refresh tokens
- [ ] 75. Record repeatable test evidence for all deletion lifecycle restore cases

## F. Revocation and credential non-resurrection
- [ ] 76. Restore a fixture containing a revoked browser session
- [ ] 77. Restore a fixture containing a revoked OAuth refresh token
- [ ] 78. Restore a fixture containing an OAuth access-token revocation
- [ ] 79. Restore a fixture containing a revoked federation token
- [ ] 80. Verify revoked sessions remain unusable after restore
- [ ] 81. Verify revoked refresh tokens remain unusable after restore
- [ ] 82. Verify access-token revocation records are available before token validation
- [ ] 83. Verify federation revocation records are available before federation validation
- [ ] 84. Verify retired application secrets remain rejected after restore
- [ ] 85. Verify retired service-identity secrets remain rejected after restore
- [ ] 86. Verify service-identity token versions are preserved after restore
- [ ] 87. Verify application token versions are preserved after restore
- [ ] 88. Verify signing-key status and key references are restored consistently
- [ ] 89. Verify unavailable signing keys cause token issuance to fail closed
- [ ] 90. Verify no restore path recreates deleted plaintext credentials

## G. Tombstone and replay design qualification
- [ ] 91. Obtain privacy/legal approval for whether tombstones are permissible
- [ ] 92. Define the exact minimal tombstone fields
- [ ] 93. Define an opaque tombstone subject identifier
- [ ] 94. Define an opaque finalization operation identifier
- [ ] 95. Define tombstone policy-version semantics
- [ ] 96. Define tombstone creation authorization
- [ ] 97. Define tombstone signature or integrity-protection format
- [ ] 98. Define tombstone ordering and monotonic sequence rules
- [ ] 99. Define replay idempotency keys and duplicate handling
- [ ] 100. Define replay behavior when a tombstone references an unknown identity
- [ ] 101. Define replay behavior when a tombstone is older than restored state
- [ ] 102. Define replay behavior when tombstone verification fails
- [ ] 103. Define replay behavior when replay is interrupted mid-batch
- [ ] 104. Define how replay completion is durably recorded
- [ ] 105. Obtain independent review of the proposed replay protocol

## H. Replay failure and concurrency testing
- [ ] 106. Test replay of one tombstone against a pre-deletion snapshot
- [ ] 107. Test replay of multiple tombstones in deterministic order
- [ ] 108. Test replay of the same tombstone twice
- [ ] 109. Test replay after a process crash before commit
- [ ] 110. Test replay after a process crash after commit but before acknowledgement
- [ ] 111. Test replay while a second worker attempts the same operation
- [ ] 112. Test replay with a missing or unavailable tombstone signing key
- [ ] 113. Test replay with corrupted tombstone bytes
- [ ] 114. Test replay with a sequence gap
- [ ] 115. Test replay with an out-of-order sequence
- [ ] 116. Test replay while database failover occurs
- [ ] 117. Test replay while replica lag exceeds the defined threshold
- [ ] 118. Test that authentication stays disabled until replay is complete
- [ ] 119. Test that OAuth and federation validation stay disabled until replay is complete
- [ ] 120. Test that a failed replay leaves the system in a durable fail-closed state

## I. Operational evidence and release gates
- [ ] 121. Publish an isolated restore runbook
- [ ] 122. Publish a production restore authorization checklist
- [ ] 123. Publish a credential and signing-key recovery checklist
- [ ] 124. Publish a pending-deletion recovery checklist
- [ ] 125. Publish a tombstone replay runbook only after protocol approval
- [ ] 126. Record restore duration and data-loss measurements against approved objectives
- [ ] 127. Run an independent disaster-recovery exercise
- [ ] 128. Resolve all critical and high-severity restore findings
- [ ] 129. Obtain privacy, security, database and operations sign-off
- [ ] 130. Require explicit release approval before enabling any destructive finalization path

## Current disposition

All 130 items are intentionally unclaimed until evidence is produced. Existing PostgreSQL integration tests validate selected account lifecycle and credential invariants against a disposable test database; they are not backup/restore qualification. No production restore, backup deletion, tombstone replay, key destruction or destructive account finalization is implemented or authorized.
