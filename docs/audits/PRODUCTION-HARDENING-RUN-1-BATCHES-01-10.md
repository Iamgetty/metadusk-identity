# Production hardening — Run 1 (Batches 01–10)

**Repository:** `Iamgetty/metadusk-identity`  
**Working branch:** `extraction/preflight`  
**Review PR:** [#1 — Review standalone Metadusk Identity extraction](https://github.com/Iamgetty/metadusk-identity/pull/1)  
**Latest reviewed head:** `56ebb0a4c54f265498b4a849a3aacf70d6e69b37`  
**Scope:** repository governance, supply chain, container/runtime, release gates, PR merge readiness, customer-provider conformance, metadata-store conformance, identity lifecycle, federation/authorization, provider readiness/recovery.

## Executive result

Run 1 has completed its code-level review and synthetic CI validation. It is **not production-qualified and not merge-complete**. Two repository-governance actions remain outside the changes that can be made safely through this branch: expand the required status-check set in the active `main` ruleset, and obtain a fresh independent approval on the latest PR head. No customer provider, customer tenant, production database, production signing key, or production deployment was exercised.

## Batch results

| Batch | Area | Result | Evidence / remaining boundary |
|---|---|---|---|
| 01 | Repository governance | **Partially complete — admin action required** | Active `Protect main` ruleset requires a PR, one approval, stale-review dismissal, resolved review threads, four CI contexts and non-fast-forward protection. It does not require the security/SBOM workflow or self-hosted container build/Compose check. Code-owner review is not required. The GitHub integration used for this audit cannot update repository rulesets. |
| 02 | Supply-chain security | **Code and CI complete** | Committed npm lockfile for Identity Core; CI, security workflow, container build and self-hosted instructions use `npm ci`. GitHub Actions are SHA-pinned. Gitleaks scans repository history and Syft generates an SPDX SBOM. Dependency audits are part of the security workflow. |
| 03 | Container/runtime | **CI validated** | Node 24 Debian slim image is digest-pinned; image runs as non-root; Compose uses read-only root filesystem, drops all capabilities, enables no-new-privileges, publishes only on loopback, and limits processes. Container build and Compose validation passed on the latest PR head. |
| 04 | Release-gate documentation | **Reviewed; production remains blocked** | Release gates explicitly require no-persistence/privacy, parser, provider, key-custody, operational and approval evidence. The production verification route must remain HTTP 503 under the no-persistence policy. Passing CI is not production approval. |
| 05 | PR #1 merge readiness | **Blocked by fresh independent approval** | Latest head is `56ebb0a4c54f265498b4a849a3aacf70d6e69b37`. An earlier approval is anchored to an older commit and was dismissed/staled by subsequent pushes. The current head needs a fresh approval from a reviewer with write access. No merge was attempted or forced. |
| 06 | Customer identity-provider conformance | **Synthetic conformance validated; customer qualification pending** | Conformance suite covers exact contract version, authentication, invalid credentials, session verification/revocation, identity lookup, tenant isolation and reversible synthetic profile update. CI exercises fixtures only. No live customer provider or tenant was accessed. |
| 07 | Customer metadata-store conformance | **Synthetic conformance validated; customer qualification pending** | Contract matrix corrected to OAuth/OIDC state-store contract `1.1.0`. Conformance suite includes consent revocation followed by a reduced-scope grant, verifying revoked scopes are not restored. No customer metadata store was accessed. |
| 08 | Identity lifecycle | **Existing hardening regression-tested** | Previously integrated lifecycle controls invalidate sessions and pending authorization/consent state when identities become inactive. Current Identity Core and PostgreSQL integration test job passed. |
| 09 | Federation/authorization | **Existing hardening regression-tested** | Previously integrated audience, token-use, issuer, expiry, revocation and inactive-identity checks remain in the integrated code. Current service and Identity Core CI jobs passed. |
| 10 | Provider readiness/recovery | **Code and regression test complete; cancellation limitation remains** | Readiness probes use bounded checks and single-flight tracking so a timed-out dependency operation does not accumulate concurrent retries. The underlying arbitrary provider/database promise is not forcibly cancelled; it remains tracked until it settles. |

## Latest exact-head validation

Head: `56ebb0a4c54f265498b4a849a3aacf70d6e69b37`

- [Verification platform CI](https://github.com/Iamgetty/metadusk-identity/actions/runs/46624900435) — passed: service typecheck/tests, Identity Core unit and PostgreSQL integration tests, SDK build/tests, CLI tests, release-boundary check, container build and Compose validation.
- [Security scanning and SBOM](https://github.com/Iamgetty/metadusk-identity/actions/runs/46624900436) — passed: Gitleaks history scan, locked dependency installation, dependency audits, Syft verification and SPDX SBOM artifact generation.

## Required before Run 1 can be signed off

1. Update the active `Protect main` ruleset so the security/SBOM and self-hosted container qualification checks are required alongside the existing contexts. Keep one independent approval, stale-review dismissal, review-thread resolution and force-push prevention.
2. Obtain a fresh independent approval on PR #1's latest head from a reviewer with write access. The previous approval is not current.
3. Recheck the exact PR head and all required checks, then merge only when GitHub confirms all rules are satisfied.
4. Keep real customer-provider qualification isolated and separately authorized. Do not substitute synthetic CI for customer qualification.
5. Keep production deployment, production provider activation, production key provisioning and enabling the verification endpoint blocked until all release gates are separately approved.

## Safety boundary

This run used repository code, GitHub CI and synthetic fixtures only. It did not access customer data or production infrastructure. No production deployment, provider activation, signing-key provisioning, persistence enablement or verification-route enablement is authorized by this report.
