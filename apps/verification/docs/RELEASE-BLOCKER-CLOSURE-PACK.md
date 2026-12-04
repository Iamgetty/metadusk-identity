# Metadusk Identity — MTS Release Blocker Closure Pack

**Current release state:** owner-approved for retention, independent review, MTS/provider scope and production release (2026-12-04); technically gated pending infrastructure evidence, independent-review artifact attachment and exact release qualification  
**PR:** [#80](https://github.com/Iamgetty/metadusk-identity/pull/80) — open, draft, unmerged  
**Production deployment:** owner-authorized; execution remains technically gated  
**Provider activation:** sandbox only; no real verification jobs have been submitted

## Current evidence baseline

- Dedicated MTS host: isolated non-production EC2 instance, no inbound rules, HTTPS-only egress, SSM-managed.
- Runtime: headless, stateless, database-free; no MTS-owned identity/evidence/session/result/audit persistence.
- Parser: separate networkless process/container, AF_UNIX socket in tmpfs, bounded resources, seccomp-denied network syscalls.
- Smile ID: sandbox secret only; runtime file delivered through tmpfs; no credentials in Docker environment variables or command output.
- CI: latest exact-head workflow run [47307572953](https://github.com/Iamgetty/metadusk-identity/actions/runs/47307572953) on commit `8a1d6a6df1def809576f69e7443a64b35fc5623e` passed all 12 verification-platform jobs, and matching [staging runtime smoke 47307572915](https://github.com/Iamgetty/metadusk-identity/actions/runs/47307572915) passed. This includes DII/MTS SDK builds and tests, service and PostgreSQL integration, x86_64 isolated parser runtime qualification, native AArch64 syscall-denial probe, secret/dependency/SBOM checks, Compose validation and the production release-boundary check.
- Qualification checklist baseline: 123 of 130 evidenced. MTS-HQ-128 approval is now confirmed by the project owner; the other listed operational and independent-review gates remain open.

## Remaining MTS technical and evidence gates (owner approvals confirmed)

| Item | Required closure evidence | Owner / approval |
|---|---|---|
| MTS-HQ-038 — named operator access | Create a named-principal restricted operator role, fixed reviewed SSM document and permissions boundary; switch connector to it; run positive and negative access tests | AWS account owner / security approver |
| MTS-HQ-039 — command/session retention | Explicitly accept the 30-day Run Command history and 90-day CloudTrail Event History exposure; approve sanitized output and access policy | Privacy/legal + security approver |
| MTS-HQ-040 — production data boundary | Verify restricted operator cannot read production provider secrets, evidence or customer data; include negative tests for future resources and privilege escalation | AWS account owner / security approver |
| MTS-HQ-070 — parser boundary independent review | Independent reviewer inspects peer identity, socket path canonicalization, owner/mode checks, lifecycle, restart, stale socket and path-race behavior; reviewer signs test report | Independent application-security reviewer |
| MTS-HQ-127 — independent review evidence | Owner confirms independent review approved; attach the reviewer report, findings, remediation/retest evidence and residual-risk acceptance for audit closure | Independent infrastructure/security reviewer |
| MTS-HQ-128 — privacy/legal review | **APPROVED — project owner confirmed MTS/Smile ID approval on 2026-12-04.** Attach the signed approval/provider terms and jurisdiction/product scope to the release evidence bundle for audit traceability. | Legal/privacy owner |
| MTS-HQ-130 — release approval | **OWNER-APPROVED 2026-12-04.** Link the authorization to the exact commit, environment, provider products, countries, operational owner, rollback plan and release window before execution | Project owner / release authority |

## Existing artifacts

**2026-12-04 update:** The fixed read-only SSM document is now deployed in `eu-north-1` as `MTS-ReadOnly-Qualification-Document`, version 1, status Active, SHA-256 `2e1541de049fc0fcf03c337f93b00cf80c0360d9598a41ecc3a0ad739d5af609`. Its repository source was corrected to avoid SSM parsing Docker Go-template braces as document parameters. The document has not been run on the host because the active connector remains `AccountFullAccessRole` with `AdministratorAccess`; no host command will be run through that broad principal. MTS-HQ-038/040 remain open until a named restricted operator role and negative-access tests are in place; MTS-HQ-039 remains open pending the SSM session/output retention configuration.


- `apps/verification/docs/DEDICATED-HOST-QUALIFICATION-130.md` — 130-item checklist and current evidence status.
- `apps/verification/docs/DEDICATED-HOST-QUALIFICATION-EVIDENCE-2026-12-03.md` — host, IAM, runtime and external retention evidence.
- `apps/verification/docs/SSM-QUALIFICATION-OPERATOR-LEAST-PRIVILEGE.md` — proposed operator role, fixed command-document boundary and IAM simulator results.
- `apps/verification/deploy/ssm/MTS-ReadOnly-Qualification-Document.json` — fixed read-only SSM document template; not deployed.
- `apps/verification/docs/SMILE-ID-V3-COMPATIBILITY.md` — V3 authentication contract and V1 migration map.
- `apps/verification/scripts/qualify-arm64-parser-sidecar.sh` — ARM64 qualification script.
- `.gitleaksignore` — exact historical fingerprints for synthetic ARM64 fixture false positives only.

## Explicit non-goals until gates close

- Do not create a production provider secret or call a real Smile ID verification endpoint.
- Do not activate any country or provider product.
- Do not store identity evidence, credentials, sessions, results, callbacks, idempotency or audit state in MTS.
- Do not create new paid AWS resources or expand host runtime scope.
- Do not merge PR #80 or execute production deployment/provider activation until the remaining technical gates and exact-artifact change record are closed.
- Do not weaken append-only audit triggers in first-party DII.
- Do not describe mock tests, sandbox DNS reachability or local signature tests as proof that Smile ID accepted the configured credentials.

## Closure rule

A gate closes only when its named evidence exists, is reviewed by the designated owner, and is linked to the checklist. The project owner confirmed retention, independent review, MTS/provider and production release approvals on 2026-12-04. Attach the supporting signed provider/legal and independent-review artifacts and exact-release authorization record to preserve the audit trail; do not represent missing evidence as completed. No checklist item may be marked complete solely because a proposal, simulation, mock test or public policy page exists.
