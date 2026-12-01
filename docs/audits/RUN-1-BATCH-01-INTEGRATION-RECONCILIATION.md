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

## Applied candidate changes
- Production no-persistence policy snapshot/startup enforcement from #35/#38 is consolidated.
- Parser process and socket output accumulation both use mutable-buffer overwrite helper; parser child input and parsed evidence cleanup from #36/#37 are present.
- PR #40 parser isolation regression tests/probe/profile checks and NP-07 qualification document are now integrated.
- Gitleaks suppression includes only the exact baseline synthetic fixture fingerprint (no broad rule/path ignore).

## Verification status
- Candidate CI previously failed: outdated parser-profile assertion and missing exact fixture fingerprint suppression. Both are corrected on this branch; rerun is pending.
- CI on the previous candidate: SDK build/tests passed; service typecheck passed but one test failed; Gitleaks found only the synthetic fixture; release gate appropriately failed because checks failed.
- Independent review and acceptance remain outstanding. No production deployment, infrastructure, customer data, provider activation, credentials, or trust anchors accessed or changed.

## Next work
Rerun exact-head CI, remediate any further failures, inspect all job results, then request independent review. Batch 01 remains open until acceptance gates are satisfied.
