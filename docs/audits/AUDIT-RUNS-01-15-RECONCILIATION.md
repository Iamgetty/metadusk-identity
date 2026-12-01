# Audit Runs 01–15 — Combined Reconciliation

**Integration branch:** `integration/audit-runs-1-3`
**Target baseline:** `feature/production-hardening-batch-15` at `a85945bdad58a7975dd2910fad0bbfcaf9116efa`
**Run 1–2 source:** draft PR #22, head `7b51a933d949f862822c4f3e9ce3b20dca8fc21a`
**Run 3 source:** `feature/audit-run-3-batches-11-15`, verified code head `5975f9eb107b1dc2e4198f1b70ba3a2e9e3c91ca`
**Combined verification:** passed on final integration head `bac266555641845460af93da2a23223c3ae3028a`.

## Reconciliation method

The combined branch was created from the Run 1–2 integration head, not from the older standalone Run 3 branch. Run 3 changes were selectively ported so the newer Run 1–2 OAuth/OIDC changes remain intact.

Overlapping files were reconciled deliberately:
- PostgreSQL OAuth-state persistence retains the Run 1 revoked-scope reset and Run 2 expected-client/redirect-bound code redemption, while adding Run 3 transactional active-identity/application locks.
- Customer account security retains Run 1 HOTP rejection and adds Run 3 numeric TOTP proof validation.
- HTTP server and its tests retain Run 1/2 routes and rate-limit changes while retaining the 16 KiB JSON request limit. A 2 MiB expansion was rejected during final review because no evidence-ingestion endpoint exists and the test metadata was silently discarded.
- PostgreSQL integration tests retain Run 1/2 consent, code-binding and federation coverage while adding Run 3 inactive-identity state-write checks.
- Identity-core tests retain Run 1/2 lifecycle and rate-limit coverage while adding bounded request-body tests.

## Run 3 additions carried forward

1. PostgreSQL active identity/application locks for pending consent, consent writes, authorization-code creation/redemption and issued-token recording.
2. Customer-provider CLI exact contract-version validation and corrected starter scaffold.
3. SDK OIDC authorized-party validation for multi-audience ID tokens.
4. Streaming CLI response-size enforcement and password-input buffer cleanup.
5. Reconfirmed 16 KiB API/Nginx JSON request limit; evidence uploads remain out of scope until a dedicated authenticated storage flow is implemented.
6. Bounded runtime readiness checks for provider and PostgreSQL dependencies.
7. Revocation of customer-owned sessions when a delegated identity is inactive.
8. Strict TOTP URI and numeric proof validation in the customer account-security adapter.
9. Production startup release-gate regression coverage.
10. Corrected repository package paths and self-hosted request-size documentation.

## Verification evidence

The standalone Run 3 source code passed:
- [Verification Platform CI](https://github.com/Iamgetty/metadusk-identity/actions/runs/46608754301)
- [Security scanning and SBOM](https://github.com/Iamgetty/metadusk-identity/actions/runs/46608754311) and [pull-request security scan](https://github.com/Iamgetty/metadusk-identity/actions/runs/46608760493)

The final combined integration head passed:
- **Verification Platform CI:** [run 46616711367](https://github.com/Iamgetty/metadusk-identity/actions/runs/46616711367).
- **Security scanning and SBOM:** [run 46616711378](https://github.com/Iamgetty/metadusk-identity/actions/runs/46616711378).
- Identity Core/PostgreSQL, service typecheck/tests, SDK, CLI, self-hosted container/Compose and production-release gate all passed.

The final review correction restored the 16 KiB JSON/Nginx limit because no verification-evidence endpoint exists; the evidence metadata used in the earlier test was silently ignored by registration.

## Safety

- Draft review only; no merge or deployment.
- No production provider activation.
- No customer or production database access.
- No trust-anchor or production issuer-key changes.
