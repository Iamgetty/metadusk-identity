# Run 1 — Batch 01: PR integration and release baseline

Status: **IN PROGRESS — integration candidate review only**
Date: 2026-12-01
Base: `main`

## Objective
Consolidate overlapping qualification work into one coherent release candidate, validate the exact candidate head, and preserve production-disabled policy.

## Reconciled qualification PRs
Reviewed source patches for PRs #35, #36, #37, #38 and #40 for overlap and integration risks; prior Batch 01 review also tracked #34–#41.

- **Verification server policy (#35/#38):** preserve the immutable production no-persistence snapshot from #35 and startup-enforcement changes from #38 together. Neither change should be dropped during conflict resolution.
- **Parser buffer lifecycle (#36/#37/#40):** these overlap in evidence parser child and process handling. Consolidate them as a single coherent patch; do not overwrite one PR with another. Preserve bounded parser output, chunk cleanup on normal/error paths, and socket-only production behavior.
- **Secret-scanning fixture:** retain only the exact synthetic JWT fixture fingerprint exception; do not broaden Gitleaks suppressions.
- **Tests and qualification docs:** carry the associated regression tests and NP-02/NP-03/NP-04 evidence documents with their explicit host/deployment limitations.

## Candidate acceptance gates
- [ ] Consolidated source changes applied with conflict review.
- [ ] All relevant automated tests pass locally or in CI.
- [ ] CI and security checks pass on the exact candidate SHA.
- [ ] Production-disabled guard and readiness policy verified.
- [ ] Independent review recorded on the candidate.
- [ ] Residual no-persistence limits documented; production remains disabled.

## Explicitly not completed
This branch currently contains only this integration record. Source patches have **not** been applied or validated on the candidate. The integration is not complete and no PRs have been merged. No deployment, production infrastructure, live provider, customer evidence, or production credentials were accessed or changed.

## Next work
Apply the overlapping source patches carefully, add/retain regression coverage, then run exact-head CI and request independent review. Batch 01 cannot be accepted until those gates are met.
