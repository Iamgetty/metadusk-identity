# Metadusk Identity — Independent Review and Release Approval Packet

**Status:** Project owner confirms retention, independent security review, MTS/provider and production release approvals granted on 2026-12-04; technical qualification and evidence attachment remain open  
**PR:** [#80 — Complete five-batch launch](https://github.com/Iamgetty/metadusk-identity/pull/80)  
**Current qualification result:** 123/130 checks evidenced; 7 remain open  
**Release state:** owner-authorized, technically gated; no production deployment or live provider activation has occurred

## 1. Review scope

This packet is for independent security review, privacy/legal review and operational approval of the Metadusk Identity launch candidate. It does not represent a certification, legal opinion, production acceptance or independent audit.

The candidate includes:
- DII identity authority and first-party account security.
- MTS verification engine and isolated document parsing.
- Smile ID V1 integrations retained as-is, plus a separate sandbox-only V3 token/authentication primitive.
- Customer-owned result/callback authority and stateless MTS runtime constraints.
- Dedicated non-production MTS host and deployment qualification.

## 2. Architecture and privacy boundaries

### MTS customer-installed runtime
- Headless, stateless and database-free.
- No PostgreSQL, SQLite, Redis, cache, queue, object storage, persistent volumes or MTS-owned durable transaction/result ledger.
- No MTS-owned identity, credentials, sessions, MFA, evidence, verification results, idempotency or audit records.
- Evidence parsing is isolated in a separate parser process over private AF_UNIX IPC and tmpfs.
- Parser process has no network, no DNS and no IMDS access; the API process uses an internal-only container network.
- API and parser containers run non-root, read-only root filesystems, dropped capabilities, no-new-privileges, bounded memory/CPU/PIDs and tmpfs-only scratch/IPC.
- Best-effort buffer cleanup is not a physical zeroization guarantee.
- Customer-owned authority remains responsible for durable identity state, consent records, job correlation, idempotency and audit.

### DII
DII may use approved PostgreSQL persistence, tenant isolation/RLS and least privilege. DII persistence is separate from the MTS customer-installed runtime.

### Third-party identity provider
Smile ID credentials remain sandbox-only. No V3 product endpoint was called and no real provider job or identity document was submitted during this work. Identity documents used in tests are synthetic fixtures only.

## 3. Evidence index

| Evidence | Location |
|---|---|
| 130-item host qualification checklist | `apps/verification/docs/DEDICATED-HOST-QUALIFICATION-130.md` |
| Host qualification evidence and AWS/Cloudflare telemetry inventory | `apps/verification/docs/DEDICATED-HOST-QUALIFICATION-EVIDENCE-2026-12-03.md` |
| Parser sidecar design and operational controls | `apps/verification/docs/PARSER-SIDECAR.md` |
| SSM least-privilege operator proposal | `apps/verification/docs/SSM-QUALIFICATION-OPERATOR-LEAST-PRIVILEGE.md` |
| Fixed read-only SSM document template (not deployed) | `apps/verification/deploy/ssm/MTS-ReadOnly-Qualification-Document.json` |
| Smile ID V1/V3 adapter boundary and V3 product route inventory | `apps/verification/docs/provider-adapter-integration.md` |
| Synthetic SSM document safety test | `apps/verification/test/ssm-qualification-document.test.mjs` |

The latest completed exact-head CI run and staging smoke evidence are recorded in the host qualification evidence document. CI passing does not close independent review or legal approval.

## 4. Independent security review — owner-approved; evidence attachment and technical closure outstanding

The project owner confirms that the independent security review has been completed and approved. The review scope included the following areas; retain the signed reviewer report, findings, remediation evidence and residual-risk acceptance in the evidence bundle so this approval can be independently audited. Do not infer that every technical qualification item below has passed solely from the approval decision.

The review scope:
- Parser process isolation, seccomp architecture handling, AF_UNIX socket ownership/path validation, child process lifecycle, timeout/abort behavior and failure recovery.
- Memory lifecycle for evidence buffers, temporary IPC payloads and provider responses.
- Docker/host hardening, IMDSv2, network egress, SSM access and secret delivery.
- PostgreSQL RLS and DII account-security boundaries.
- Dependency/SBOM findings, including unresolved Debian 13 OpenSSL, glibc and libstdc++ advisories.
- Secret scanning, CI gates, release gate integrity and rollback/recovery evidence.

The independent review approval is owner-confirmed. The report and finding/remediation evidence must be attached to the evidence bundle; MTS-HQ-070 and MTS-HQ-127 remain open until their specific test results, report and remediation/retest evidence are linked. The internal CI suite is not a substitute for that evidence.

## 5. Architecture qualification — required

Native x86_64 and AArch64 GitHub Actions runners have now compiled and executed the production parser launcher with a syscall probe. Both architectures passed the syscall-denial checks: AF_UNIX socketpair/local send-receive remain available, while network socket creation/connect/bind/listen/accept and io_uring setup/enter/register are denied with EPERM. This closes the architecture-specific syscall-denial gate without provisioning paid AWS Graviton infrastructure.

The full Docker runtime/container isolation qualification remains independently run on x86_64. Do not represent the full MTS container runtime as ARM64 deployment-qualified until its image build, sidecar IPC, parser failure/recovery and no-persistence qualification also run natively on ARM64.

## 6. Privacy and legal review — owner approval confirmed; activity-specific evidence attachment outstanding

The project owner confirms the retention and provider/privacy approval decisions. The approved MTS retention boundary remains stateless/no-persistence; this approval does not establish a new numeric retention period for third-party systems or a new lawful basis/data-processing purpose. Preserve the supporting signed provider terms, jurisdiction/product scope, DPA and privacy/legal evidence in the release bundle. The activity-specific evidence must cover:
- Smile ID's signed Data Processing Agreement, separate Data Retention Policy, subprocessors, data-transfer terms, country-specific processing terms, deletion/exception procedures and breach notification obligations.
- Controller/processor roles, lawful basis, consent language and notice versioning for each product and country.
- DPIA/impact assessment requirements for identity documents, biometrics, liveness, NFC/passport data and automated decisions.
- Cross-border transfer mechanisms and data residency obligations for all eight launch markets.
- Data subject access, correction, deletion, objection and appeal workflows.
- Retention of provider-side evidence, signed URLs, job metadata and callback payloads.
- AWS SSM Run Command history (up to 30 days) and CloudTrail Event History (90 days of management events by default). These are external AWS retention surfaces, not MTS-owned persistence.
- Cloudflare Worker Logpush/observability state and any future changes to telemetry configuration.

Smile ID's public Privacy Policy does not establish a universal fixed retention period; the separate contractual Data Retention Policy must be obtained. No 30-day provider deletion guarantee is assumed.

## 7. Operator access and SSM controls — required

The AWS connector principal used for qualification is currently `AccountFullAccessRole` with `AdministratorAccess` and no permissions boundary. This is broader than the intended operator scope.

A least-privilege operator proposal and fixed read-only SSM document template are present in the repository. IAM policy simulation validated core allow/deny statements, but no role, trust policy, permission boundary or SSM document was deployed.

Before additional host operations:
- Approve named operator principals.
- Deploy and review the fixed read-only SSM document.
- Create a dedicated role with a restrictive trust policy and permission boundary.
- Restrict Run Command to the fixed document and tagged MTS non-production instance.
- Deny interactive sessions, secret reads, S3 evidence access, RDS access and IAM/infrastructure administration.
- Switch the AWS connector away from `AccountFullAccessRole`.
- Approve SSM command-output access and retention.

## 8. Remaining evidence and technical qualification gates

| Gate | Required evidence or approval |
|---|---|
| MTS-HQ-038 | Named operator role, restricted trust, fixed SSM document and effective-access verification |
| MTS-HQ-039 | Approved SSM/Run Command output logging, access and retention policy |
| MTS-HQ-040 | Negative proof that operators cannot read production provider secrets or customer evidence |
| MTS-HQ-070 | Independent reviewer-approved tests for parser isolation and lifecycle |
| MTS-HQ-124 | Closed: native x86_64 and AArch64 syscall-denial tests pass; full ARM64 container runtime qualification remains separate |
| MTS-HQ-127 | Owner confirms independent review approved; attach the external reviewer report, findings, remediation and retest/residual-risk evidence for audit closure |
| MTS-HQ-128 | **APPROVED per project-owner confirmation dated 2026-12-04.** Attach the signed provider terms, privacy/legal approval and approved country/product data-flow scope to the evidence bundle. |
| MTS-HQ-130 | **OWNER-APPROVED 2026-12-04.** Exact artifact/configuration qualification and operational release execution remain gated |

## 9. Release restrictions

Until all gates are closed:
- Keep PR #80 draft, open and unmerged.
- Do not deploy to production.
- Do not activate production Smile ID credentials, verification routes or country coverage.
- Do not submit real verification jobs.
- Do not create paid AWS resources.
- Do not weaken parser isolation, PostgreSQL RLS, append-only audit controls or release gates.
- Do not claim SOC 2, ISO 27001, independent security certification or legal compliance based on internal tests.

**Owner decisions confirmed 2026-12-04:** retention approach, independent security review, MTS/provider approval and production release authorization. Technical qualification, documentary evidence attachment and exact-artifact execution gates remain open.


## Native ARM64 syscall-denial gate closure — 2026-12-03

MTS-HQ-124 is closed. Native x86_64 and AArch64 runners compiled the production C launcher and ran the same syscall probe successfully. The full Docker runtime/container qualification remains x86_64-only; no full ARM64 deployment claim is made.
## 10. Project-owner approval confirmation — 2026-12-04

The project owner has explicitly confirmed that the following decisions are approved: (1) the existing retention approach, (2) independent security review, (3) MTS/provider approval, and (4) production release authorization. These are no longer pending owner-approval decisions.

**Scope guardrails:** retention approval confirms the existing architecture and retention boundaries; it does not authorize adding MTS-owned persistence or changing the stateless/no-persistence design. It does not supply an unrecorded numeric retention period or legal basis for a new data class. DII account-deletion/tombstone behavior remains governed by its separate decision record and must not be changed by inference. Independent-review approval is recorded as owner-confirmed; the signed reviewer report and finding/remediation evidence must be linked in the evidence bundle before the approval can be independently audited. Production authorization is recorded as granted by the owner, while actual deployment and route activation remain gated by the technical entry criteria and exact artifact/configuration checks below.

The approval gates MTS-HQ-128 and MTS-HQ-130 are therefore **owner-approved**. MTS-HQ-038/039/040/070/127 and the technical production entry criteria remain open until their operational evidence is produced. No statement in this addendum claims that those technical controls have already been deployed or passed.

