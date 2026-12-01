# Run 1 — Batch 02: Repository governance and supply-chain security

**Status:** candidate controls added; enforcement and independent acceptance pending  
**Base:** `6847e4f9e1cc0e43df5fb991a52c4864c1805d75` (Run 1 Batch 01 candidate)  
**Branch:** `governance/run1-batch02-candidate`

## Baseline observed
- `.github/CODEOWNERS` routes all paths to the same repository owner. This provides ownership routing but does not create independent approval.
- `CONTRIBUTING.md` requires PRs, passing CI and non-author review, but the repository settings enforcing those rules were not verified.
- Dependabot already covers three npm package roots and GitHub Actions. It did not cover identity-core npm or the Dockerfile under `apps/identity-core`.
- Security workflow pins its GitHub Actions by full commit SHA, verifies downloaded Gitleaks and Syft archives by SHA-256, runs dependency audits and generates an SPDX SBOM.
- CI workflows use least-privilege top-level `contents: read`; source inspection alone does not prove repository-level settings or Actions secrets protection.

## Changes in this candidate
1. Extend Dependabot to the identity-core npm package and Docker ecosystem for the identity-core Dockerfile.
2. Add a pull-request template requiring scope/risk declarations, test evidence tied to a full commit SHA, independent review and release-gate confirmation.
3. Record governance and supply-chain controls, limitations and required repository-owner actions in this assessment.

## Required repository settings — not asserted as enabled
An authorized repository administrator must verify/configure:
- Protect `main` with a ruleset/branch protection policy; require pull requests, required status checks from the current CI workflow, up-to-date branches, and block force-push/deletion.
- Require at least one approval from someone other than the PR author; dismiss stale approvals and require approval of the latest push.
- Require CODEOWNERS review for security-sensitive paths only after adding at least one genuinely independent maintainer/reviewer. The current sole-owner CODEOWNERS file cannot satisfy two-person review.
- Restrict who can bypass rules; no routine bypass for administrators.
- Restrict Actions to approved actions or verified SHA-pinned actions; require approval for external fork workflows and protect environment secrets with reviewers.
- Enable private vulnerability reporting if an appropriate response channel is staffed and monitored.
- Review repository collaborators, deploy keys, GitHub Apps, tokens, webhooks, environments and secrets; remove unused access.
- Establish artifact retention, SBOM ownership, dependency update SLAs and incident response ownership.

## Supply-chain controls and residual risks
- SHA-pinned workflow actions reduce mutable-tag risk; maintain a documented update process to refresh pins and verify upstream releases.
- Gitleaks and archive checksums are useful controls, not proof that every build input is hermetic or reproducible.
- npm audit is advisory metadata from the configured registry and does not replace exploitability assessment, lockfile review, malware screening or runtime testing.
- SBOM generation records observed components; it does not attest build provenance or guarantee artifact integrity.
- Docker dependency updates are now requested by Dependabot, but image rebuild/release and vulnerability response remain CI/release responsibilities.
- The repository's current single-owner setup prevents meaningful independent code-owner approval. Do not treat author approval, self-review or CODEOWNERS routing as independent review.
- No branch-protection/ruleset configuration, collaborator inventory, GitHub environment secrets, runner permissions or production deployment credentials were changed or inspected in this batch.

## Candidate CI evidence
- Latest exact candidate head `313e834f7bdb10099db6ba446d23e51edad00693` completed Verification platform CI push run `46665780782` (run 930) successfully.
- All seven checks passed on that exact SHA: identity-core tests, SDK build/tests, service typecheck/tests, CLI tests, container/Compose validation, secret/dependency/SBOM checks, and production-release-gate verification.
- The preceding pull-request run `46658317324` also passed on `fb626a3d44d2e5b9873658acef9490102c12b69b`; run 930 verifies the subsequent audit-evidence documentation commit.
- This is automated CI evidence only; it is not an independent security review or repository-settings verification.

## Acceptance checklist
- [x] Existing CI, secret scanning, dependency audit, SBOM and action pinning reviewed.
- [x] Dependabot coverage extended to identity-core npm and Docker dependencies.
- [x] PR template added with security, verification and independent-review evidence.
- [ ] Main branch ruleset/required checks verified by repository administrator.
- [ ] Independent reviewer/maintainer access established and tested.
- [ ] Actions permissions, environment protection and repository access reviewed.
- [ ] Batch 02 independently reviewed and accepted.

## Decision
Batch 02 remains **IN PROGRESS**. No merge, production deployment, provider activation, production secret access or trust-anchor changes are authorized by this work.
