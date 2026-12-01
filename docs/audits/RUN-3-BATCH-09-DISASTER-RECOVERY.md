# Run 3 — Batch 09: Disaster recovery and operational resilience

## Status

In progress. This candidate improves bounded HTTP shutdown behavior and removes a duplicate systemd directive. It does not configure or test a customer database backup, customer KMS/HSM, production host, external provider, or live recovery environment.

Candidate PR: #50; stacked on Batch 08 PR #49.

## Finding B09-001 — Graceful shutdown could wait indefinitely for HTTP connections

**Severity:** Moderate (availability / recovery)

### Evidence
The HTTP shutdown helper stopped accepting new requests and waited for the server close callback before releasing the optional database pool. It had no bounded connection-drain interval or forced-close path. A stuck keep-alive or long-running request could therefore prevent the process from completing graceful shutdown; the systemd unit has a finite stop timeout.

### Candidate remediation
- Add a validated configurable drain timeout, defaulting to 25 seconds.
- Stop accepting new requests through server.close().
- Close idle keep-alive connections immediately where supported.
- Allow active requests a bounded drain period, then invoke Node's closeAllConnections() as a best-effort forced close.
- Release the optional database pool only after the HTTP close callback completes.
- Preserve one shared shutdown promise for repeated SIGINT/SIGTERM notifications.
- Add tests for forced close, idle connection cleanup, pool ordering and invalid timeout values.

The systemd unit has a 30-second stop timeout; the default application drain is 25 seconds, leaving a short interval for pool cleanup. The actual customer host and workload must be tested. A force-closed HTTP request may still leave underlying asynchronous work running; this helper is not a substitute for request cancellation or bounded database/provider operations.

## Finding B09-002 — Duplicate systemd hardening directive obscured effective unit review

**Severity:** Low (configuration clarity / assurance)

### Evidence
The systemd unit contained the ProtectKernelLogs directive twice. Duplicate settings can obscure effective-unit review and may lead to drift when one occurrence is later edited.

### Candidate remediation
- Remove the duplicate directive.
- Add a static test rejecting duplicate systemd directive keys.

## Existing recovery and operations controls reviewed

The repository already defines customer-owned recovery boundaries and a fail-closed restore procedure covering customer identity, metadata/OAuth state, revocation tombstones, signing-key custody, distributed rate limiting, provider versions and network policy. It explicitly states that a database backup alone is not a complete identity recovery plan.

The production operations and incident response documents define:
- Liveness versus readiness semantics and no sensitive telemetry.
- Required ownership, on-call, SLO/alert and escalation decisions.
- Backup age, replication lag, KMS/HSM, revocation and provider outage alert requirements.
- Change control, immutable releases, rollback constraints and explicit approval.
- Incident containment for compromised providers/keys, stale revocation state and accidental sensitive-data persistence.
- Fail-closed restoration, synthetic conformance and independent release approval.

These are documented requirements, not proof that a customer has operationalized them.

## Required external recovery evidence

1. Customer-approved RTO/RPO and loss policy for identity, metadata, OAuth/OIDC state and revocation history.
2. Encrypted immutable backups, point-in-time recovery/WAL, retention, access control and monitored backup completion.
3. Consistent restore points across identity, metadata, revocation, rate-limiter and signing authorities.
4. Demonstrated restore after account/application/service-identity revocation and after consent/token revocation.
5. KMS/HSM recovery, signing-key overlap/revocation and IAM/dual-control evidence without exporting private keys.
6. Distributed rate limiter and provider outage recovery.
7. Measured RTO/RPO, fail-closed behavior with missing revocation history and signed customer/operations acceptance.
8. Assigned incident commander, security/privacy/legal contacts, customer/provider escalation channels and exercised incident-response procedures.

No live restore, backup operation, production account or customer system has been accessed.

## Verification status

Candidate source/configuration and regression tests are in this branch. Exact-head CI is pending. No local test execution is claimed. Target-host shutdown timing, systemd effective-unit verification and customer recovery exercises remain outstanding.

## Decision

Batch 09 remains OPEN pending exact-head CI, independent operational review, synthetic shutdown/termination exercise, customer-owned backup/restore evidence, measured recovery objectives and incident-response tabletop/exercise evidence.

**Production remains NOT APPROVED.**


## Exact-head CI verification — 2026-12-01

Candidate head `3ef3608c09b2396633073cfead4e294ac76be8fe` passed all seven jobs in push workflow run `46695480287` and PR workflow run `46695510468`. Both runs passed identity-core/PostgreSQL tests, verification service typecheck/tests, SDK, CLI, self-hosted container/Compose validation, secret/dependency/SBOM checks and the production-release gate. This verifies repository code/configuration tests only; no actual host shutdown, live HTTP connection drain, customer backup/restore or incident-response exercise was performed. This report update is documentation-only and needs its own CI. No local test execution is claimed.

PR #50 remains draft and unmerged. Customer recovery objectives, backup/restore, KMS/HSM recovery, monitoring, on-call and incident exercises remain outstanding. Production remains NOT APPROVED.
