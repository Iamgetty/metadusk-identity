# Audit Run 3 — Batches 11–15

**Status:** Run 3 fixes passed CI on their source branch and have been selectively reconciled with Run 1–2 on the combined integration branch.
**Source audit branch:** `feature/audit-run-3-batches-11-15`
**Combined integration branch:** `integration/audit-runs-1-3`
**Base:** Batch 15 baseline `a85945bdad58a7975dd2910fad0bbfcaf9116efa`
**Scope reviewed:**
- Batch 11 — PostgreSQL persistence, migration integrity and durable OAuth/OIDC state.
- Batch 12 — TypeScript SDK, CLI behavior and customer-provider integration contracts.
- Batch 13 — Self-hosted systemd/container deployment and reverse-proxy configuration.
- Batch 14 — Runtime readiness, bounded operations and graceful shutdown.
- Batch 15 — Production release gate and cross-cutting security/acceptance checks.

This report is now included in the combined integration branch based on the verified Run 1–2 head. Draft PR #22 remains open as the Run 1–2 audit record; PR #24 will be the combined Run 1–3 review target. The combined branch must pass its own exact-head CI before it can be considered ready.

## Confirmed findings and fixes

### Batch 11 — PostgreSQL and durable state

1. **OAuth/OIDC state could race identity suspension.** The PostgreSQL state adapter previously wrote pending consent, consent grants, authorization codes and issued-token records without locking the relevant active identity and application. A suspension could commit between the service-level status check and the state write, allowing state to be recreated after the lifecycle revocation transaction.
   - Added transactional active-client and active-identity row locks to pending-consent creation, consent writes, authorization-code creation/redemption and issued-token recording.
   - Authorization-code creation now also requires a live consent containing the requested scopes.
   - Re-consent after a revoked grant replaces the old scopes rather than restoring previously revoked scopes.
   - Added PostgreSQL integration assertions that inactive identities cannot create consent, pending-consent or authorization-code state.
   - **Verification dependency:** the PostgreSQL integration test must execute against the isolated CI database; no customer or production database was accessed.

2. **Database integrity review:** migration ordering/checksums, transaction boundaries, hashed session-token storage, append-only audit-event enforcement, owner-membership constraints, key metadata constraints and active-identity guards were reviewed. No additional confirmed defect was found in those reviewed paths.

### Batch 12 — SDK and CLI

1. **Provider CLI accepted missing/mismatched contract versions.** The validator checked method names but not the required `contractVersion`; its generated scaffold also omitted the property. It now enforces exact version `1.0.0`, and generated adapters declare it. Added missing/mismatched-version and scaffold regression tests.
2. **OIDC SDK did not enforce the authorized-party claim for multi-audience ID tokens.** It now requires `azp` to equal the client ID when there are multiple audiences, and validates any supplied `azp` for single-audience tokens. Added signed-token tests for valid, missing and incorrect `azp`.
3. **CLI response-size limit was applied after full-body allocation.** Replaced `arrayBuffer()` with bounded streaming, cancellation on overflow and buffer cleanup. Added streaming, content-length, malformed-response and empty-response tests.
4. **Password input buffers were not cleared on every failure path.** Buffered stdin chunks and the combined byte buffer are now cleared in `finally` blocks.
5. **Documentation paths were stale.** Root repository layout now points to the actual `packages/verification-sdk` and `packages/verification-cli` directories while retaining their published package names.

### Batch 13 — Self-hosted deployment

1. **Evidence payloads were incompatible with the 16 KiB request cap.** The SDK supports base64 verification evidence and passport-chip data, but the API and Nginx example both rejected requests above 16 KiB. The bounded JSON request limit is now 2 MiB and the Nginx example is aligned at 2 MiB. Added HTTP coverage for accepted payloads above 16 KiB and rejection above the cap.
2. Reviewed systemd hardening, root-controlled provider modules, container non-root execution, read-only filesystem, loopback publishing, TLS proxy settings and the staging-only preflight. No additional confirmed deployment defect was found in those reviewed paths.

### Batch 14 — Runtime reliability

1. **Readiness probes could hang indefinitely.** External provider and optional PostgreSQL checks now have a configurable per-check timeout (default 5 seconds); timeout or failure returns not-ready. Added hung-provider, hung-database and invalid-timeout tests.
2. Reviewed graceful shutdown ordering/idempotency, startup-error sanitization, liveness/readiness separation and HTTP runtime limits. No additional confirmed defect was found in those reviewed paths.

### Batch 15 — Production gate and cross-cutting security

1. **Delegated sessions could remain live after the customer provider reported a suspended/closed identity.** Authentication already denied the session, but did not revoke it, allowing it to become usable again if the customer later reactivated the identity. The adapter now attempts customer-side session revocation before rejecting the inactive identity. Regression coverage asserts the session is removed.
2. **Customer account-security adapter accepted HOTP provisioning URIs for TOTP enrollment and nonnumeric TOTP proofs.** It now accepts only `otpauth://totp/` URIs and six-to-eight-digit numeric TOTP codes. Added regression tests for HOTP and malformed codes.
3. Verified that production startup remains release-gated and that the self-hosted preflight requires staging mode. No production provider was activated, no customer/production database was accessed, and no trust anchor or production issuer key was changed.

## Verification

- Code and regression tests have been committed to this branch.
- **CI status: pending exact-head workflow execution.** Do not treat this audit as verified until Verification Platform CI and security scanning/SBOM complete successfully on the final branch head.
- No merge or deployment has been performed.
