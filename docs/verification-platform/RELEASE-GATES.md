# Release gates

## Current state

The repository is an extraction/preflight snapshot. The production verification route must remain disabled and return HTTP 503 with `verification_disabled_by_no_persistence_policy`.

The successful CI workflow validates selected code and the disabled-release boundary. It is not an independent security assessment, privacy assessment, legal approval, parser qualification or production-readiness attestation.

## Gate 1 — repository and change governance

- [ ] Configure GitHub branch protection or a repository ruleset for `main`.
- [ ] Require pull requests; prohibit direct pushes and force pushes.
- [ ] Require all applicable CI checks before merge.
- [ ] Require at least one approval from a reviewer other than the pull request author.
- [ ] Require code-owner review where appropriate and dismiss stale approvals after new commits.
- [ ] Confirm repository administration and reviewer access are limited to authorized maintainers.
- [ ] Complete an independent review of this extraction, including the complete source and documentation diff.

A CODEOWNERS file routes review requests but does not enforce branch protection or make an owner review independent. The repository owner must configure the rules in GitHub settings; current integration access cannot verify or configure branch protection.

## Gate 2 — source and supply-chain security

- [ ] Run a full secret scanner (for example, Gitleaks) against the complete snapshot and its Git history.
- [ ] Review all dependencies, lockfiles, licences and package provenance.
- [ ] Enable dependency update review and resolve security advisories.
- [ ] Produce and review an SBOM for the service and SDK.
- [ ] Pin third-party GitHub Actions to verified commit SHAs.
- [ ] Review container base images, build inputs and runtime privileges.
- [ ] Complete independent application security testing and remediation.

The initial extraction scan used credential-pattern checks across the 96 committed files. This is not equivalent to a dedicated secret scanner or a complete security audit.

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

## Current release decision

**Not approved for production.** Passing CI does not waive any gate above. No provider activation, production deployment, issuer-key provisioning or production verification enablement is authorized by this repository.
