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

This report is included in the combined integration branch based on the verified Run 1–2 head. Draft PR #22 remains open as the Run 1–2 audit record; PR #24 is the combined Run 1–3 review target. The 2 MiB request-limit change from the standalone Run 3 branch was deliberately not carried forward: code review confirmed there is no verification-evidence ingestion endpoint, and the registration service ignores unknown evidence metadata. The combined branch retains the 16 KiB JSON limit until a dedicated evidence upload/storage contract exists.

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

1. **Request-size expansion was not justified by an implemented API.** The standalone Run 3 change raised the global JSON limit to 2 MiB based on a claimed evidence payload requirement. Review of the actual HTTP routes and registration service found no evidence-ingestion endpoint; the added test sent an unknown `evidenceMetadata` field to registration, where it was silently ignored. The combined branch therefore restores the 16 KiB application and Nginx limits and tests rejection of oversized registration requests. Evidence support requires a separately authenticated upload/storage contract.
2. Reviewed systemd hardening, root-controlled provider modules, container non-root execution, read-only filesystem, loopback publishing, TLS proxy settings and the staging-only preflight. No additional confirmed deployment defect was found in those reviewed paths.

### Batch 14 — Runtime reliability

1. **Readiness probes could hang indefinitely.** External provider and optional PostgreSQL checks now have a configurable per-check timeout (default 5 seconds); timeout or failure returns not-ready. Added hung-provider, hung-database and invalid-timeout tests.
2. Reviewed graceful shutdown ordering/idempotency, startup-error sanitization, liveness/readiness separation and HTTP runtime limits. No additional confirmed defect was found in those reviewed paths.

### Batch 15 — Production gate and cross-cutting security

1. **Delegated sessions could remain live after the customer provider reported a suspended/closed identity.** Authentication already denied the session, but did not revoke it, allowing it to become usable again if the customer later reactivated the identity. The adapter now attempts customer-side session revocation before rejecting the inactive identity. Regression coverage asserts the session is removed.
2. **Customer account-security adapter accepted HOTP provisioning URIs for TOTP enrollment and nonnumeric TOTP proofs.** It now accepts only `otpauth://totp/` URIs and six-to-eight-digit numeric TOTP codes. Added regression tests for HOTP and malformed codes.
3. Verified that production startup remains release-gated and that the self-hosted preflight requires staging mode. No production provider was activated, no customer/production database was accessed, and no trust anchor or production issuer key was changed.

## Verification

- Standalone Run 3 source branch passed [Verification Platform CI](https://github.com/Iamgetty/metadusk-identity/actions/runs/46608754301) and [security scanning/SBOM](https://github.com/Iamgetty/metadusk-identity/actions/runs/46608754311).
- The combined integration branch's final review correction was verified: [Verification Platform CI](https://github.com/Iamgetty/metadusk-identity/actions/runs/46616711367) and [Security scanning/SBOM](https://github.com/Iamgetty/metadusk-identity/actions/runs/46616711378) both passed on head `bac266555641845460af93da2a23223c3ae3028a`.
- No merge or deployment has been performed.


## 2026-12-11 — Customer rate-limit contract integration update

The DII/TradeMate rate-limit contract implementation is now merged across the two repositories:

- Metadusk Identity PR [#205](https://github.com/Iamgetty/metadusk-identity/pull/205) merged to `main` at `e879935a492f991d66887cff4f5300df886146d2`. Its exact-head PR checks passed (27 check runs; all successful), and the post-merge main run on this merge commit completed all 12 checks successfully, including service typecheck/tests, SDK/CLI, identity-core tests, security/SBOM, container/Compose, parser seccomp on both architectures, MTS isolated runtime qualification and the production-release-gate verification.
- TradeMate companion PR [#400](https://github.com/Iamgetty/TradeMate/pull/400) merged to `main` at `564ac256f6d14d46eecd2a8c1f7bab1cd847a32d`. Its exact-head PR checks passed (10/10), including PostgreSQL 16/18 role/RLS and clean-database migration integration. Migration 066 is additive; migration 064 was preserved unchanged.
- The TradeMate post-merge workflow run [#48878945731](https://github.com/Iamgetty/TradeMate/actions/runs/48878945731) is not fully green: the isolated Cloudflare Workers build failed in `vinext init` when npm returned `ETARGET` for `@cloudflare/vite-plugin@beta`. The other completed jobs passed; browser acceptance was still running at the time of this update. This appears to be package-tag resolution in the disposable build setup, not a failure of the SQL migration integration. The failed job must be rerun or corrected and the complete post-merge workflow verified before recording full TradeMate mainline CI acceptance.

### Scope and non-authorization

These merges complete the code-level adapter/SQL contract only. They do not qualify the real customer provider or production environment. Migration 066 has **not** been applied to any customer database; no customer-owned HMAC key has been generated or provisioned; no runtime secret, database, infrastructure, container, route, provider or production deployment was changed. The production release gate remains closed. Independent security assessment, provider qualification and production acceptance remain open under issue [#182](https://github.com/Iamgetty/metadusk-identity/issues/182).
