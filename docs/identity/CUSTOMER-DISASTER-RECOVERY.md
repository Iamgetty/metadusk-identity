# Customer-owned identity disaster recovery

**Status:** Operational requirements for customer integrations. This document does not provide a Metadusk-managed backup service or authorize production activation.

Metadusk Identity delegates durable identity, session, organisation, application, OAuth/OIDC state and provider-specific recovery data to the customer's own systems. The customer remains responsible for backup, replication, recovery objectives and recovery approval.

## Systems that must be covered

A customer recovery plan must identify and protect each of the following, including ownership and recovery dependencies:

- Customer identity authority: identities, credential verifiers, MFA/recovery state, account status and session state.
- Customer metadata authority: applications, organisations, memberships, service identities, federation registrations and their status.
- OAuth/OIDC protocol state: consent grants and revocations, pending consent, authorization-code redemption state, issued-token records and token-revocation tombstones.
- Federation state: resource registration/status and any token-revocation state used by the customer's federation adapter.
- Signing authority: KMS/HSM key identifiers, public-key metadata, key status, rotation history, access policies and recovery contacts. Private keys remain in the approved KMS/HSM and must not be exported into database backups.
- Distributed rate-limit state and configuration, or the approved edge/gateway policy that replaces it.
- Provider module versions, contract versions, tenant configuration, secret-manager references, network policies and operational runbooks.

A database backup alone is not a complete identity recovery plan.

## Recovery objectives and backup controls

Before production qualification, the customer must document and approve:

- Recovery time objective (RTO) and recovery point objective (RPO) for each system.
- A stricter, explicit loss policy for security-critical revocation state. If revocation history may be lost during restore, authentication and token acceptance must remain disabled until that history is reconciled or affected credentials/tokens are invalidated.
- Encrypted backups, key separation, least-privilege backup operators and independently protected recovery credentials.
- Immutable or deletion-protected backup copies, monitored backup completion and documented retention.
- Point-in-time recovery/WAL or equivalent transaction-log coverage where supported.
- Consistent recovery points across identity and metadata authorities. If they cannot be snapshotted atomically, use a controlled write-quiescence/checkpoint procedure or an independently durable event/revocation ledger to reconcile the gap.
- Independent monitoring for backup age, replication lag, restore failures and backup-policy drift.

Do not put passwords, session tokens, OAuth codes, bearer tokens, recovery codes or private signing keys into operator notes or unencrypted backup manifests.

## Fail-closed restore procedure

1. **Isolate traffic.** Disable login, token issuance, token exchange, federation and protected API traffic. Do not expose a partially restored authority.
2. **Declare the recovery point.** Record the selected backup, transaction-log position, replication lag, known data-loss window, operator approvals and incident/change reference.
3. **Restore customer identity and metadata authorities.** Restore into an isolated environment first. Confirm schema and provider contract versions; do not run unreviewed migrations automatically.
4. **Restore signing authority.** Confirm the KMS/HSM key identifiers, key status, access policy, audit trail and public-key publication. Never recreate a key under an old identifier or silently substitute a different key.
5. **Reconcile security state.** Confirm account suspensions/closures, application and service-identity revocations, consent revocations, redeemed authorization codes and token-revocation tombstones are at least as current as the restored identity and metadata state.
6. **Handle any revocation gap.** If the restored state may predate a revocation, keep the relevant authentication and token paths disabled. Reconcile from an independently protected source; if unavailable, perform an approved invalidation/rotation procedure for affected sessions and tokens, account for verifier/JWKS cache lifetimes, and document the residual exposure before reopening.
7. **Restore abuse controls.** Confirm distributed rate limiting or the approved edge/gateway policy is active before enabling authentication or verification traffic.
8. **Qualify dependencies.** Run provider health checks and the customer identity, metadata and signing-key conformance suites against synthetic identities, applications and non-production keys only.
9. **Verify negative cases.** Confirm revoked sessions remain invalid, revoked consent is not restored, redeemed authorization codes cannot be reused, revoked applications/service identities remain inactive, and old tokens are rejected according to the approved recovery policy.
10. **Obtain release approval.** Security, identity operations and the customer system owner approve the recovered state before traffic is restored. Record evidence and the actual RTO/RPO achieved.

A green health check is not proof that revocation history or key custody has been correctly recovered.

## Required recovery exercises

Before production approval and at the customer-approved recurring interval, exercise at least:

- Loss of the primary identity database and restoration from backup/PITR.
- Loss or rollback of the metadata/OAuth-state store.
- Recovery where a user, application or service identity was revoked after the selected backup.
- Recovery where consent was revoked and then re-granted with fewer scopes.
- Signing-key rotation, old-key verification overlap, key revocation and KMS/HSM access restoration.
- Loss of the distributed rate limiter or edge policy.
- Provider outage, delayed replication, partial restore and failed health checks.
- A restore with missing revocation history, verifying the system remains closed until invalidation/reconciliation is complete.

Capture the selected recovery point, test identities, expected and observed results, RTO/RPO, operator approvals, unresolved findings and retest evidence. Use synthetic data and non-production keys for exercises.

## Metadusk Identity boundary

Metadusk Identity does not back up customer identity databases, customer metadata stores, customer private keys, or customer provider secrets. The optional PostgreSQL adapter in this repository is a development/test adapter, not a substitute for the customer's production identity authority.

Production startup remains blocked until customer-specific backup/restore, revocation recovery, key custody, operational monitoring and disaster-recovery evidence have been independently reviewed and approved.
