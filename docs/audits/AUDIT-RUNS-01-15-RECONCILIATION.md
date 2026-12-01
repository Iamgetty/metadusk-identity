# Audit Runs 01–15 — Combined Reconciliation

**Integration branch:** `integration/audit-runs-1-3`
**Target baseline:** `feature/production-hardening-batch-15` at `a85945bdad58a7975dd2910fad0bbfcaf9116efa`
**Run 1–2 source:** draft PR #22, head `7b51a933d949f862822c4f3e9ce3b20dca8fc21a`
**Run 3 source:** `feature/audit-run-3-batches-11-15`, verified code head `5975f9eb107b1dc2e4198f1b70ba3a2e9e3c91ca`
**Combined verification:** passed on integration branch head `ab8e8463e69a4b61aa89a3f7441eb1029db10b20`.

## Reconciliation method

The combined branch was created from the Run 1–2 integration head, not from the older standalone Run 3 branch. Run 3 changes were selectively ported so the newer Run 1–2 OAuth/OIDC changes remain intact.

Overlapping files were reconciled deliberately:
- PostgreSQL OAuth-state persistence retains the Run 1 revoked-scope reset and Run 2 expected-client/redirect-bound code redemption, while adding Run 3 transactional active-identity/application locks.
- Customer account security retains Run 1 HOTP rejection and adds Run 3 numeric TOTP proof validation.
- HTTP server and its tests retain Run 1/2 routes and rate-limit changes while adding the bounded 2 MiB evidence request limit.
- PostgreSQL integration tests retain Run 1/2 consent, code-binding and federation coverage while adding Run 3 inactive-identity state-write checks.
- Identity-core tests retain Run 1/2 lifecycle and rate-limit coverage while adding bounded request-body tests.

## Run 3 additions carried forward

1. PostgreSQL active identity/application locks for pending consent, consent writes, authorization-code creation/redemption and issued-token recording.
2. Customer-provider CLI exact contract-version validation and corrected starter scaffold.
3. SDK OIDC authorized-party validation for multi-audience ID tokens.
4. Streaming CLI response-size enforcement and password-input buffer cleanup.
5. 2 MiB API request limit aligned with the Nginx example for bounded verification evidence.
6. Bounded runtime readiness checks for provider and PostgreSQL dependencies.
7. Revocation of customer-owned sessions when a delegated identity is inactive.
8. Strict TOTP URI and numeric proof validation in the customer account-security adapter.
9. Production startup release-gate regression coverage.
10. Corrected repository package paths and self-hosted request-size documentation.

## Verification evidence

The standalone Run 3 source code passed:
- [Verification Platform CI](https://github.com/Iamgetty/metadusk-identity/actions/runs/46608754301)
- [Security scanning and SBOM](https://github.com/Iamgetty/metadusk-identity/actions/runs/46608754311) and [pull-request security scan](https://github.com/Iamgetty/metadusk-identity/actions/runs/46608760493)

The combined integration branch passed exact-head verification:
- **Verification Platform CI: passed** — [push run 46609993719](https://github.com/Iamgetty/metadusk-identity/actions/runs/46609993719) and [PR run 46610007287](https://github.com/Iamgetty/metadusk-identity/actions/runs/46610007287).
  - Identity Core unit and PostgreSQL integration tests: passed
  - Service typecheck and tests: passed
  - SDK build and tests: passed
  - CLI tests: passed
  - Self-hosted container build and Compose validation: passed
  - Production release gate: passed
- **Security scanning and SBOM: passed** — [run 46610007387](https://github.com/Iamgetty/metadusk-identity/actions/runs/46610007387).

The evidence above is from the current integration branch head; all required verification and security jobs completed successfully.

## Safety

- Draft review only; no merge or deployment.
- No production provider activation.
- No customer or production database access.
- No trust-anchor or production issuer-key changes.
