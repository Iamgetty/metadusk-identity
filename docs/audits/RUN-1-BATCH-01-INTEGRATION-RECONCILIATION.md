# Run 1 — Batch 01: PR integration and release baseline

Status: **IN PROGRESS — candidate CI green; independent review and acceptance outstanding**
Date: 2026-12-01
Base: `main` at `cd2011a1babd439f3e0b7e62f9473045a46cf4aa`
Candidate PR: #42
Candidate head: `6b340a73bfb718294ac43ede737f7c04e9321116`

## Objective
Consolidate overlapping qualification work into one coherent release candidate, validate the exact candidate head, and preserve production-disabled policy.

## Reconciled qualification work
Reviewed source patches for PRs #35, #36, #37, #38 and #40 for overlap and integration risks; prior Batch 01 review also tracked #34–#41.

- **Verification server policy (#35/#38):** immutable production no-persistence snapshot and startup enforcement are both retained.
- **Parser buffer lifecycle (#36/#37/#40):** output accumulation uses a mutable-buffer overwrite helper; child input chunks and parsed evidence references are cleared on normal/error paths on a best-effort basis; production parsing is socket-only.
- **Parser isolation (#40):** native launcher, Linux seccomp probe, automated launcher test, systemd socket/service reference units, journald example and NP-07 qualification document are integrated.
- **Secret-scanning fixture:** only the exact synthetic JWT fixture fingerprint is excepted; no broad Gitleaks suppression.

## Applied candidate changes
- `apps/verification/src/server.ts`: production no-persistence policy is snapshotted once and reused for request gating/readiness/engine qualification; standalone startup enforces the policy before runtime configuration.
- `apps/verification/src/evidence-validation-process.ts`: production requires the configured Unix socket; inline child override cannot weaken that requirement; accumulated output buffers are replaced and superseded mutable buffers overwritten.
- `apps/verification/src/evidence-validation-child.ts`: stream chunks and parsed evidence string references are cleared on completion and failure paths, best effort only.
- Regression coverage includes production policy snapshot behavior, parser process lifecycle, native launcher restrictions and systemd profile assertions.
- Reference systemd/journald files are explicitly not deployed and must only be qualified on a dedicated approved host.

## Exact-head verification
- Candidate head: `6b340a73bfb718294ac43ede737f7c04e9321116`.
- Verification Platform CI run #922 (`46654797436`) completed successfully: **7/7 jobs passed**.
  - SDK build and tests — passed.
  - Self-hosted container build and Compose validation — passed.
  - CLI tests — passed.
  - Secret, dependency and SBOM checks — passed.
  - Identity-core unit and PostgreSQL integration tests — passed.
  - Verification service typecheck and tests — passed.
  - Production release gate — passed.
- Earlier candidate CI failure was due to a TypeScript Buffer generic inference error; corrected on the exact head above and rerun successfully.
- CI verifies the candidate in its runner environment only; it is not evidence of deployed host isolation or no-retention behavior.

## Residual qualification limits
- Mutable Buffer overwrites are best effort. They cannot prove zeroization of immutable JavaScript strings, garbage-collected/runtime/native copies, kernel socket buffers or external telemetry copies.
- The source does not prove Unix socket owner/group/mode, parent directory safety, symlink resistance or peer identity at runtime.
- Systemd socket/service and journald files are reference examples only. No effective dedicated-host unit state, namespace, cgroup, descriptor, logging or telemetry configuration has been inspected.
- The native launcher probe tests Linux CI runner behavior; deployed binary provenance and every supported architecture still require evidence.
- No customer evidence, production host, credentials, provider activation or trust anchors were accessed or changed.

## Acceptance gates
- [x] Consolidated source changes applied with overlap review.
- [x] Relevant automated CI tests and security checks pass on exact candidate SHA.
- [x] Production-disabled guard and release gate pass in CI.
- [ ] Independent review recorded on the exact candidate head.
- [ ] Residual no-persistence/privacy limits reviewed and accepted.
- [ ] Batch 01 acceptance recorded.

## Decision
Batch 01 remains **IN PROGRESS**. PR #42 remains draft/open and is not merged. Production verification remains disabled and production is **NOT APPROVED**.