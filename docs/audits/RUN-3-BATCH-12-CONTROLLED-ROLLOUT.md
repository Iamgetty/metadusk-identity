# Run 3 — Batch 12: Production release and controlled rollout

## Status

PREPARED / NOT AUTHORIZED. This batch creates a controlled-release procedure and smoke-test plan. No production deployment, production credential use, provider activation, route enablement or live customer test has occurred.

## Gap B12-001 — Production release needed explicit separate deployment and route-activation controls

**Severity:** Critical (unauthorized production processing risk)

### Evidence
The repository already blocks production Identity Core startup and keeps MCS verification disabled. A passing CI run, an independent assessment recommendation or deployment of an application artifact must not implicitly authorize production identity operations, external evidence transfer or verification route activation.

### Candidate remediation
- Add a controlled release runbook with exact SHA/artifact/configuration lock, entry criteria, approvals, isolated pre-production, deployment, route activation, canary, stop conditions, rollback and evidence requirements.
- Make deployment and verification-route activation separate approval decisions.
- Add a smoke-test plan that verifies the disabled route first and uses synthetic data only.
- Require rollback to preserve identity lifecycle, session/consent/token revocation, key compromise and other security-critical state.
- Add static tests that preserve separate authorization, disabled-route and rollback safeguards.
- Link the procedures into the production release gates.

## Authorization boundary

This PR does not authorize production. The production startup guard and MCS no-persistence route gate must remain intact. Any future deployment requires explicit written authorization from the authorized product owner and security, privacy/legal, operations and customer/controller owners for the exact artifact and configuration. Any route activation additionally requires separate authorization for the exact provider, country, product, evidence type, lawful basis, DPA/retention and transfer scope.

## Required pre-release evidence

- Batches 01–10 accepted and merged; exact integrated main SHA and immutable artifact identified.
- Exact-head CI, required checks, ruleset and independent approval verified.
- Batch 11 independent assessment signed; no unresolved Critical/High findings; Moderate risks accepted.
- Customer/provider/KMS/HSM/rate-limiter conformance and operational recovery evidence complete.
- Jurisdiction-specific privacy/legal/DPIA/TIA and provider DPA/subprocessor approval signed.
- Deployed no-persistence, edge/host isolation, monitoring and alerting independently verified.
- RTO/RPO, backup/restore, revocation recovery, incident response and on-call approved.
- Release/change record, canary, stop conditions and rollback signed.
- Separate explicit deployment and route-activation authorizations recorded.

## Verification status

Controlled release and smoke-test documents plus static safeguard tests are in this branch. Exact-head CI is pending. No local test execution is claimed. No production deployment or live customer test has been performed.

## Decision

Batch 12 remains OPEN. It cannot be completed until all preceding batches are accepted, an independent assessment is signed, all production entry gates are met and the authorized owners explicitly approve the exact production deployment and any separate route activation.

**Production remains NOT APPROVED.**


## Exact-head CI verification — 2026-12-01

Candidate source/documentation head `e2abd330edff39adb8fd2b197fe4e064483609a6` passed all seven jobs in both push workflow run `46698073396` and PR workflow run `46698107205`. Both runs passed identity-core/PostgreSQL tests, verification service typecheck/tests, SDK, CLI, container/Compose validation, secret/dependency/SBOM checks and the production-release gate. This confirms the repository release guard remains intact; it does not authorize deployment or route activation. This report update is documentation-only and needs its own CI. No local test execution is claimed.
