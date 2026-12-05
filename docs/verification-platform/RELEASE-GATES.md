# Release gates

## Current state

The repository is an extraction/preflight snapshot. The production verification route must remain disabled and return HTTP 503 with `verification_disabled_by_no_persistence_policy`.

The successful CI workflow validates selected code and the disabled-release boundary. It is not an independent security assessment, privacy assessment, legal approval, parser qualification or production-readiness attestation.

## Gate 1 — repository and change governance

- [x] Configure a GitHub ruleset for `main` requiring pull requests and one independent approval.
- [x] Dismiss stale approvals, require review-thread resolution and prevent non-fast-forward updates.
- [x] Require the existing `Verify production release remains gated` status check; it aggregates service, Identity Core, SDK, CLI, container/Compose and security/SBOM jobs and fails if any dependency does not succeed.
- [ ] Require code-owner review where appropriate; CODEOWNERS routes review but the active ruleset does not require code-owner approval.
- [ ] Confirm repository administration and reviewer access are limited to authorized maintainers.
- [x] Obtain fresh independent approval of the complete PR #1 head, including source, documentation, licensing and security boundary. PR #1 was squash-merged into `main` on 2026-12-01 as `cd2011a1babd439f3e0b7e62f9473045a46cf4aa`.

The active ruleset has one required approval and stale-review dismissal. The extraction PR's final approval was submitted by an independent collaborator on the exact merged head. A CODEOWNERS file does not itself enforce branch protection or make an owner review independent.

## Gate 2 — source and supply-chain security

- [x] Run Gitleaks against the complete repository history.
- [x] Commit the Identity Core dependency lockfile and use `npm ci` in CI, security scanning, container build and self-hosted installation instructions.
- [x] Run dependency audits for Identity Core, verification service, SDK and CLI.
- [x] Generate and retain an SPDX SBOM artifact with Syft.
- [x] Pin third-party GitHub Actions to verified commit SHAs.
- [x] Review container base image pinning and runtime privileges; container build and Compose validation pass in CI.
- [ ] Enable and test GitHub private vulnerability reporting and designate a verified security contact/response owner.
- [ ] Complete an independent human review of the SBOM, package provenance and licence inventory.
- [ ] Complete independent application security testing and remediation.

Dedicated scanning and automated dependency checks are complete for the current repository snapshot. They are not equivalent to a full independent security audit.

## Gate 3 — privacy and no-persistence

- [ ] Independently verify that identity evidence, biometrics, identifiers and provider responses are not persisted in databases, object storage, caches, queues, logs, traces, metrics, analytics, crash reports or backups.
- [ ] Verify transient processing and memory-handling controls in the actual runtime.
- [ ] Verify abuse controls do not introduce durable state.
- [ ] Review data flows, subprocess boundaries, crash behaviour and operational telemetry.
- [ ] Obtain documented privacy/legal review for each intended jurisdiction and processing purpose.

Strict no-persistence is mandatory. A future change that requires durable evidence or result storage is out of scope unless the product privacy decision is formally changed and re-approved.

## Gate 4 — parser and verification assurance

- [ ] Qualify full image/PDF decoding in an isolated runtime.
- [ ] Complete fuzzing, malformed/polyglot file testing and decompression-bomb testing.
- [ ] Independently qualify OCR/MRZ extraction and error handling.
- [ ] Integrate and qualify genuine document-authenticity, face-match and liveness engines where required.
- [ ] Complete provider security, contractual, jurisdiction and data-residency approvals.
- [ ] Complete issuer trust, key custody, rotation and compromise exercises.

## Gate 5 — operational and production approval

- [ ] Approve a dedicated isolated runtime and deployment architecture.
- [ ] Approve monitoring that does not retain identity evidence or sensitive verification results.
- [ ] Complete incident response, recovery and operational exercises.
- [ ] Approve production keys and provider credentials through an authorized secrets-management process.
- [ ] Obtain explicit release approval from authorized product, security, privacy/legal and operational owners.
- [ ] Verify the production-disabled state before any release and enable verification only through a separately approved change.

The incident-response and production-operations templates are available at [Security incident response](../security/INCIDENT-RESPONSE.md) and [Production operations](../operations/PRODUCTION-OPERATIONS.md). They are not operational evidence until named owners, on-call contacts, thresholds and exercises are approved.

## Current release decision

**Not approved for production.** Passing CI does not waive any gate above. No provider activation, production deployment, issuer-key provisioning or production verification enablement is authorized by this repository.


### Fail-closed verification runtime mode

The verification runtime is disabled unless it is explicitly running in `development` or `test`, or in `staging` with `METADUSK_VERIFICATION_STAGING_APPROVED=true`. An unset, unknown or production `NODE_ENV` is fail-closed and returns the no-persistence release block. The standalone production entry point also calls `enforceProductionLaunchPolicy()` before loading runtime configuration. The staging approval variable is only for a dedicated isolated non-production host and does not authorize production or live customer-provider activation.


### Privacy/legal evidence pack — Batch 10

Use the following controlled templates for every exact processing activity, customer, provider, product and jurisdiction:

- [Data-flow and retention register](../privacy/DATA-FLOW-AND-RETENTION-REGISTER.md): data categories, source, purpose, processing boundary, durable authority, logs/telemetry, retention/deletion and subprocessors.
- [Jurisdiction, privacy and legal acceptance record](../privacy/JURISDICTION-PRIVACY-LEGAL-ACCEPTANCE.md): roles, lawful basis, sensitive/biometric data conditions, rights, transfers, vendor contracts, retention and attributable approvals.
- [DPIA and transfer assessment checklist](../privacy/DPIA-AND-TRANSFER-ASSESSMENT-CHECKLIST.md): necessity/proportionality, risk, no-persistence runtime evidence, cross-border transfer impact and regulator consultation screening.

These are blank requirements, not completed legal assessments. Qualified counsel must identify applicable laws and jurisdictions; no generic global or country-specific compliance claim is inferred. A completed checklist does not replace a legal opinion, regulator filing, executed DPA, provider security evidence or signed customer approval. No sandbox or production transfer of identity evidence is authorized by these documents. The exact adapter, purpose, data categories, destination, subprocessor, retention terms and release/configuration must be covered by the approvals.


### Independent final assessment — Batch 11

Before production release planning, complete [the Batch 11 independent production assessment](../audits/RUN-3-BATCH-11-INDEPENDENT-PRODUCTION-ASSESSMENT.md) under the [independent assessment terms of reference](../security/INDEPENDENT-ASSESSMENT-TERMS-OF-REFERENCE.md). The assessor must be independent of implementation/remediation authors, review one exact integrated SHA and immutable artifact, use synthetic data and non-production keys, document scope exclusions, record findings and independently retest fixes. No unresolved Critical or High findings may remain for a proceed recommendation; Moderate findings require explicit authorized risk acceptance. A report or CI pass is not production authorization.


### Controlled production release — Batch 12

Use [Controlled production release and rollout](../operations/CONTROLLED-PRODUCTION-RELEASE.md) and [Production smoke-test plan](../operations/PRODUCTION-SMOKE-TEST-PLAN.md) only after Batches 01–11 are accepted. Deployment and verification-route activation are separate changes and require separate explicit authorization for the exact artifact, configuration, customer, provider, purpose and jurisdiction. This repository work has not deployed to production, enabled any provider, or activated a verification route. Keep the production startup and no-persistence release gates intact until all entry criteria and approvals are signed.
