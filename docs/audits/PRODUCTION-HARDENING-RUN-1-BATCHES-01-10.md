# Production hardening — Run 1 (Batches 01–10)

**Repository:** `Iamgetty/metadusk-identity`  
**Working branch:** `extraction/preflight`  
**Review PR:** [#1 — Review standalone Metadusk Identity extraction](https://github.com/Iamgetty/metadusk-identity/pull/1)  
**Latest code-validated head:** `e9dbe4718c7662008d1aef941b30912848eb8e2e`  
**Current report commit:** documentation-only update after that validation.  
**Scope:** repository governance, supply chain, container/runtime, release gates, PR merge readiness, customer-provider conformance, metadata-store conformance, identity lifecycle, federation/authorization, provider readiness/recovery.

## Executive result

Run 1 has completed its code-level review and synthetic CI validation. It is **not production-qualified and not merge-complete**. The active `main` ruleset's existing required release-boundary check now aggregates all test, container and security jobs. The remaining merge blocker is a fresh independent approval on the latest PR head. No customer provider, customer tenant, production database, production signing key, or production deployment was exercised.

## Batch results

| Batch | Area | Result | Evidence / remaining boundary |
|---|---|---|---|
| 01 | Repository governance | **Code-level gate complete; approval remains external** | Active `Protect main` ruleset requires a PR, one approval, stale-review dismissal, resolved review threads, four CI contexts and non-fast-forward protection. The required `Verify production release remains gated` job now aggregates and fails unless service, Identity Core, SDK, CLI, container/Compose and security/SBOM jobs all succeed. Thus the existing required context covers these additional jobs without changing repository ruleset settings. Code-owner review is not required; an independent approval is required. |
| 02 | Supply-chain security | **Code and CI complete** | Committed npm lockfile for Identity Core; CI, security workflow, container build and self-hosted instructions use `npm ci`. GitHub Actions are SHA-pinned. Gitleaks scans repository history and Syft generates an SPDX SBOM. Dependency audits are part of the security workflow. |
| 03 | Container/runtime | **CI validated** | Node 24 Debian slim image is digest-pinned; image runs as non-root; Compose uses read-only root filesystem, drops all capabilities, enables no-new-privileges, publishes only on loopback, and limits processes. Container build and Compose validation passed on the latest PR head. |
| 04 | Release-gate documentation | **Reviewed; production remains blocked** | Release gates explicitly require no-persistence/privacy, parser, provider, key-custody, operational and approval evidence. The production verification route must remain HTTP 503 under the no-persistence policy. Passing CI is not production approval. |
| 05 | PR #1 merge readiness | **Blocked by fresh independent approval** | The last code-validated head is `e9dbe4718c7662008d1aef941b30912848eb8e2e`; this report-only update creates a newer PR head and also requires the approval to be refreshed. The earlier approval is stale under the active ruleset. The current head needs a fresh approval from a reviewer with write access. No merge was attempted or forced. |
| 06 | Customer identity-provider conformance | **Synthetic conformance validated; customer qualification pending** | Conformance suite covers exact contract version, authentication, invalid credentials, session verification/revocation, identity lookup, tenant isolation and reversible synthetic profile update. CI exercises fixtures only. No live customer provider or tenant was accessed. |
| 07 | Customer metadata-store conformance | **Synthetic conformance validated; customer qualification pending** | Contract matrix corrected to OAuth/OIDC state-store contract `1.1.0`. Conformance suite includes consent revocation followed by a reduced-scope grant, verifying revoked scopes are not restored. No customer metadata store was accessed. |
| 08 | Identity lifecycle | **Existing hardening regression-tested** | Previously integrated lifecycle controls invalidate sessions and pending authorization/consent state when identities become inactive. Current Identity Core and PostgreSQL integration test job passed. |
| 09 | Federation/authorization | **Existing hardening regression-tested** | Previously integrated audience, token-use, issuer, expiry, revocation and inactive-identity checks remain in the integrated code. Current service and Identity Core CI jobs passed. |
| 10 | Provider readiness/recovery | **Code and regression test complete; cancellation limitation remains** | Readiness probes use bounded checks and single-flight tracking so a timed-out dependency operation does not accumulate concurrent retries. The underlying arbitrary provider/database promise is not forcibly cancelled; it remains tracked until it settles. |

## Latest code validation

Code head: `e9dbe4718c7662008d1aef941b30912848eb8e2e`. The audit report was subsequently updated without changing application code; the final documentation commit is checked separately by CI.

- [Verification platform CI — PR run](https://github.com/Iamgetty/metadusk-identity/actions/runs/46625612113) — passed: service typecheck/tests, Identity Core unit and PostgreSQL integration tests, SDK build/tests, CLI tests, container build and Compose validation, plus the aggregate required release-boundary gate.
- [Verification platform CI — push run](https://github.com/Iamgetty/metadusk-identity/actions/runs/46625619688) — passed on the same exact head.
- The reusable security/SBOM workflow passed as a dependency of the aggregate required check: Gitleaks history scan, locked dependency installation, dependency audits, Syft verification and SPDX SBOM artifact generation.

## Required before Run 1 can be signed off

1. Obtain a fresh independent approval on PR #1's latest head from a reviewer with write access. The previous approval is not current.
2. Recheck the exact PR head and all required checks, then merge only when GitHub confirms all rules are satisfied.
3. Keep real customer-provider qualification isolated and separately authorized. Do not substitute synthetic CI for customer qualification.
4. Keep production deployment, production provider activation, production key provisioning and enabling the verification endpoint blocked until all release gates are separately approved.

## Safety boundary

This run used repository code, GitHub CI and synthetic fixtures only. It did not access customer data or production infrastructure. No production deployment, provider activation, signing-key provisioning, persistence enablement or verification-route enablement is authorized by this report.
