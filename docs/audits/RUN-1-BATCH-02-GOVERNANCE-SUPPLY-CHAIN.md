# Run 1 — Batch 02: Repository governance and supply-chain security

**Status:** candidate controls added; independent acceptance pending  
**Base:** `6847e4f9e1cc0e43df5fb991a52c4864c1805d75` (Run 1 Batch 01 candidate)  
**Branch:** `governance/run1-batch02-candidate`

## Baseline observed
- `.github/CODEOWNERS` routes all paths to the same repository owner. This provides ownership routing but does not create independent approval.
- `CONTRIBUTING.md` requires PRs, passing CI and non-author review.
- Dependabot already covered three npm package roots and GitHub Actions, but not identity-core npm or the Dockerfile under `apps/identity-core`.
- Security workflow pins GitHub Actions by full commit SHA, verifies downloaded Gitleaks and Syft archives by SHA-256, runs dependency audits and generates an SPDX SBOM.
- CI workflows use least-privilege top-level `contents: read`.

## Changes in this candidate
1. Extend Dependabot to identity-core npm and Docker dependencies.
2. Add a PR template requiring scope/risk declarations, exact tested SHA, verification evidence, independent review and release-gate confirmation.
3. Add this governance and supply-chain assessment.

## Main branch ruleset — verified read-only
GitHub API inspection confirmed an active repository ruleset named **Protect main** (ruleset ID `28429465`) applying to the default branch and `main`.
- Pull requests are required; one approving review is required; stale approvals are dismissed; review-thread resolution is required.
- Force-push and branch deletion are blocked; bypass actor list is empty and the API reports current-user bypass as `never`.
- Strict required status checks are configured for **Service typecheck and tests**, **SDK build and tests**, **CLI tests**, and **Verify production release remains gated**.
- **Gap:** the ruleset does not list **Secret, dependency and SBOM checks** or **Self-hosted container build and Compose validation** as required checks, even though both run in CI and passed on this candidate. Recommend adding both before treating the governance gate as complete.
- The ruleset does not require CODEOWNERS approval or approval of the latest push. Its one-approval rule does not itself prove a genuinely independent maintainer is available. PRs #42 and #43 currently have no submitted reviews.
- The branch-protection endpoint itself was inaccessible to this integration; the active ruleset was independently readable. No settings were changed.

## Remaining repository administration checks
- Confirm independent maintainer/reviewer availability and test the approval rule with a non-author reviewer.
- Review Actions permissions/allowlist, fork workflow approvals, environment protection and secret reviewers.
- Review collaborators, deploy keys, GitHub Apps, tokens, webhooks, environments and secrets; remove unused access.
- Enable private vulnerability reporting only if a staffed response channel exists.
- Establish artifact retention, SBOM ownership, dependency update SLAs and incident response ownership.

## Supply-chain controls and residual risks
- SHA-pinned actions reduce mutable-tag risk; maintain a process to refresh pins and verify upstream releases.
- Gitleaks and archive checksums do not prove every build input is hermetic or reproducible.
- npm audit is advisory and does not replace exploitability assessment, lockfile review, malware screening or runtime testing.
- SBOM generation records observed components; it does not attest build provenance or guarantee artifact integrity.
- Dependabot Docker updates do not themselves rebuild, release or remediate images.
- The single-owner CODEOWNERS file cannot provide genuinely independent code-owner approval.
- Collaborator inventory, GitHub environment secrets, runner permissions and production deployment credentials were not inspected.

## Candidate CI evidence
- Exact candidate head `7f47a69492c4d54ca3d5d9250c9403ebec837d09` completed Verification platform CI run `46666725244`.
- All seven checks passed: identity-core tests, SDK build/tests, service typecheck/tests, CLI tests, container/Compose validation, secret/dependency/SBOM checks, and production-release-gate verification.
- This is automated CI evidence only; it is not an independent security review or proof of production readiness.

## Acceptance checklist
- [x] Existing CI, secret scanning, dependency audit, SBOM and action pinning reviewed.
- [x] Dependabot coverage extended to identity-core npm and Docker dependencies.
- [x] PR template added with security, verification and independent-review evidence.
- [x] Active main ruleset inspected; required-check coverage and review-policy gaps recorded.
- [ ] Add secret/dependency/SBOM and container/Compose checks to main ruleset.
- [ ] Independent reviewer/maintainer access established and tested.
- [ ] Actions permissions, environment protection and repository access reviewed.
- [ ] Batch 02 independently reviewed and accepted.

## Decision
Batch 02 remains **IN PROGRESS**. No merge, production deployment, provider activation, production secret access or trust-anchor changes are authorized by this work.
