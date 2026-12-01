# Production hardening — Run 2 (Batches 11–20)

**Repository:** `Iamgetty/metadusk-identity`  
**Working branch:** `extraction/preflight`  
**Review PR:** [#1 — Review standalone Metadusk Identity extraction](https://github.com/Iamgetty/metadusk-identity/pull/1)  
**Code head validated:** `f76372dd755e6469892824763f0ba8a94a6117cc`  
**Scope:** cryptographic key custody, JWT verification, key rotation, password hashing, database migration/transaction safety, expired-state retention, runtime reliability, disaster recovery, rate limiting and external-provider qualification.

## Executive result

Run 2 code hardening and synthetic validation passed on the code head above. It adds stricter Ed25519 key-storage constraints, strict JOSE verification, versioned scrypt hashes with legacy compatibility, bounded PostgreSQL expired-state maintenance and a customer-owned disaster-recovery runbook.

This does **not** qualify a real customer KMS/HSM, customer identity provider, customer metadata store, backup service or production deployment. Production startup and the verification route remain blocked.

## Batch results

| Batch | Area | Result | Evidence / remaining boundary |
|---|---|---|---|
| 11 | Signing-key material and custody | **Hardened** | Application validation and migration `0007_ed25519_public_key_only.sql` restrict stored public JWKs to Ed25519 and reject private/symmetric material, unsupported algorithm metadata and mismatched key IDs. External private-key references remain references only. |
| 12 | JWT/JOSE verification | **Hardened** | In-memory Ed25519 verification uses the public key, rejects unknown JOSE header fields and unsupported algorithms, validates token segment encoding/shape and rejects malformed signatures. Managed-key verification also requires canonical base64url segments. |
| 13 | Key rotation and overlap | **Synthetic conformance validated** | Existing key-store and provider conformance tests verify previous-key overlap, new-key publication, old-token verification and failure when rotation metadata does not match. No real KMS/HSM was connected or rotated. |
| 14 | Password hashing and credential handling | **Hardened; compatibility preserved** | New scrypt hashes record a version and fixed parameter profile. Existing unversioned hashes remain verifiable. Password length is bounded before scrypt work and derived/verification buffers are cleared after use. |
| 15 | Database migration and transaction safety | **Regression-tested** | Migration runner uses transaction-scoped advisory locking and checksums. Active identity/application locking and revocation transactions remain covered by PostgreSQL integration tests. Migration 0007 is exercised against the CI PostgreSQL database. |
| 16 | Expired protocol-state retention | **Bounded maintenance added** | Added a batch-limited maintenance service for expired/revoked sessions, pending consent, expired/redeemed authorization codes, expired issued-token records and expired revocation tombstones. The CLI requires explicit opt-in and refuses production. Customer-owned production stores must implement their own retention/cleanup. |
| 17 | Runtime reliability | **Regression-tested; known limitation recorded** | Readiness checks are bounded and single-flight; graceful shutdown stops HTTP before closing the optional pool. A timeout cannot cancel arbitrary provider/database code; the timed-out operation remains tracked until it settles. |
| 18 | Backup, restore and disaster recovery | **Requirements documented** | `docs/identity/CUSTOMER-DISASTER-RECOVERY.md` defines customer-owned backup, RPO/RTO, cross-store consistency, KMS/HSM recovery, revocation reconciliation and fail-closed restore requirements. No customer backup/restore was executed. |
| 19 | Rate limiting and abuse controls | **Boundary verified; production integration pending** | The verification service's limiter is explicitly process-local and memory-bounded, not a distributed quota service. Multi-replica deployments require edge/gateway enforcement. The delegated identity profile requires a customer-owned distributed account-security limiter. |
| 20 | External-provider and production qualification | **Not yet qualified** | Synthetic conformance and CI do not prove a real provider, KMS/HSM, customer database, backup system, edge rate limiter or production operational control. These require separately authorized customer-specific staging qualification and release approval. |

## Exact-head validation

Code head: `f76372dd755e6469892824763f0ba8a94a6117cc`

- [Verification platform CI — PR run](https://github.com/Iamgetty/metadusk-identity/actions/runs/46628030776) — passed: service typecheck/tests, Identity Core unit and PostgreSQL integration tests, SDK build/tests, CLI tests, self-hosted container build/Compose validation, security/SBOM checks and the aggregate required release-boundary gate.
- The Identity Core integration job exercised migration 0007, public-only JWK constraints, password hash versioning/legacy verification and bounded expired-state cleanup.
- No production database, customer tenant, live KMS/HSM, customer backup or customer provider was accessed.

## Remaining Run 2 qualification work

1. Obtain customer-approved non-production KMS/HSM adapter details and run the signing-provider conformance suite with explicit authorization for synthetic signing and rotation.
2. Qualify customer identity and metadata providers against their exact contract versions, including distributed rate limiting, revocation and restore semantics.
3. Exercise the customer's backup/restore and revocation-reconciliation runbook with synthetic data and non-production keys.
4. Confirm production token lifetime, JWKS cache/rotation policy, edge/gateway rate limits, alerting and operational ownership during the release-gate review.
5. Keep production startup, provider activation, issuer-key provisioning and verification-route enablement blocked until independent approval.

## Safety boundary

Run 2 used repository code, GitHub CI, synthetic fixtures and CI PostgreSQL only. It did not access customer data or production infrastructure. No production deployment, provider activation, signing-key provisioning, persistence enablement or verification-route enablement is authorized by this report.
