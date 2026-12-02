# Run 1 — Batch 05: No-persistence qualification

## Status

In progress. This is source-level hardening and synthetic CI evidence. It is not proof that deployed hosts, Cloudflare, AWS, external providers, telemetry, journaling, backups or operating-system crash facilities retain no sensitive data.

Candidate PR: https://github.com/Iamgetty/metadusk-identity/pull/46  
Stacked on Batch 04 PR #45 and dependent on the earlier Batch 03/02/01 candidate chain.

## Finding B05-001 — Unset or unknown runtime mode could enable verification

**Severity:** High (release-gate fail-open)

### Evidence
The verification server previously enabled request processing whenever NODE_ENV was not exactly production. An unset, misspelled or unexpected environment value therefore did not trigger the production no-persistence guard. The standalone entry point enforced production mode, but library consumers could construct the server without invoking that entry-point guard.

### Candidate remediation
- Default to verification disabled.
- Permit local development/test only when NODE_ENV is explicitly development or test.
- Permit staging only when NODE_ENV=staging and METADUSK_VERIFICATION_STAGING_APPROVED=true.
- Keep production and all unknown/unset modes fail-closed.
- Snapshot the mode once during server creation.
- Add readiness tests for unset, staging-unapproved, production, approved staging and development.

The staging flag is not production approval and does not activate a customer provider.

## Finding B05-002 — Parsed OIDC claims and raw JWKS objects were not explicitly cleared

**Severity:** Moderate (sensitive transient object minimization)

### Evidence
The OIDC validator copied only selected identity claims and public RSA key fields into its return value/cache, but parsed JWT header/claims objects and the original JWKS JSON document remained reachable until garbage collection. Base64url decode, signing-input and signature buffers were also transient mutable buffers.

### Candidate remediation
- Clear base64url decode buffers after UTF-8/JSON parsing.
- Clear parsed JWT header and claims objects in finally blocks after constructing the validated identity.
- Clear signing-input and signature buffers after RSA signature verification.
- Clear each streamed JWKS chunk after copying it into a bounded mutable buffer.
- Clear the raw JWKS JSON object after extracting only the public RSA fields used by the verifier.
- Clear the validated identity and authorization objects after retaining the minimum tenant identifier needed by the request.

The JWKS cache still retains only public RSA key fields needed for signature verification.

## Finding B05-003 — Provider HTTP authentication headers remained in mutable objects after use

**Severity:** Moderate (credential lifetime minimization)

### Evidence
The provider HTTP transport copied authentication headers into a mutable Headers object but did not explicitly clear its values after the request. The adapter also retained the provider-supplied header object until garbage collection.

### Candidate remediation
- Clear all transport Headers values in a finally block after successful or failed fetch.
- Clear a partially constructed Headers object if validation fails partway through header processing.
- Best-effort clear the provider-supplied header object in the HTTP adapter after use.
- Add success, network-failure and cancellation regression coverage.

This cannot clear copies held inside the runtime, fetch implementation, TLS stack, provider or operating system.

## Finding B05-004 — Static no-persistence checks did not cover enough storage surfaces

**Severity:** Moderate (assurance coverage gap)

### Evidence
The architecture test previously checked a narrow set of database/object-storage imports and filesystem write calls. It did not cover several common databases, cache engines, cloud storage clients, telemetry/logging SDKs, browser storage APIs, dynamic imports or several filesystem mutation methods. It also scanned TypeScript files only.

### Candidate remediation
- Expand prohibited dependency checks to common relational/document databases, cache engines, object stores, telemetry and logging SDKs.
- Scan TypeScript, JavaScript, MJS, CJS, MTS and CTS source modules.
- Detect static/dynamic storage imports, filesystem mutation APIs, browser persistence APIs and common sensitive-data logging patterns.
- Add self-tests proving the static guards recognize representative prohibited patterns.

Static source scanning is a regression gate, not a proof of no persistence or a substitute for independent code review and runtime inspection.

## Existing no-persistence controls reviewed

- No application database, durable cache, object-storage or queue client is configured in the verification service.
- Verification request/result/evidence objects are not written to a database or filesystem by the service.
- Provider transport uses fixed HTTPS endpoints, exact hostname allowlists, POST only, no redirects, no retries, bounded request/response bytes, no-store cache mode and omitted credentials.
- Provider results are reconstructed into a minimal allowlisted vocabulary and raw provider payloads are best-effort cleared.
- Request body chunks, evidence buffers, parser IPC payloads, parser output and native-stage outputs are best-effort cleared.
- Tenant rate limiting and concurrency controls are process-local bounded maps; they are not distributed or durable.
- Production verification is release-gated; parser production path requires the isolated systemd socket.
- HTTP errors are normalized and do not return provider exception text or raw payloads.

## Remaining NP-01–NP-07 qualification work

1. Independently prove request/result/evidence data are not persisted by every application code path, including failure, timeout, cancellation and process-crash paths.
2. Inspect every deployment launch path and environment to prove the release guard cannot be bypassed by a wrapper, worker, alternate entry point or misconfigured NODE_ENV.
3. Inspect host journald, syslog, reverse-proxy logs, load balancer logs, Cloudflare logs, AWS logs, metrics, traces, APM, crash dumps, swap, snapshots and backups.
4. Verify provider adapters and actual provider contracts prohibit logging, caching, training use, retention and onward transfer beyond approved terms.
5. Verify runtime secret injection, memory exposure, crash/core-dump policy and process isolation on a dedicated host.
6. Test cancellation, timeouts, client disconnects, provider errors, parser failures and OOM/termination with synthetic data and inspect every output channel.
7. Obtain independent privacy/security sign-off and retain signed evidence per jurisdiction and data flow.

No production host or connected logging/telemetry system has been inspected in this batch. No customer provider has been activated.

## Verification status

The candidate includes new regression tests for the fail-closed runtime mode, OIDC object/buffer cleanup, provider header cleanup and static no-persistence detectors. Exact-head CI has passed on the source head recorded below. No local test execution is claimed.

## Decision

Batch 05 remains OPEN. No customer records, production evidence, production credentials, trust anchors or live provider endpoints were used or modified.

**Production remains NOT APPROVED.**


## Candidate verification update — 2026-12-01

Exact source head `d9346967481c26307ed8a4640c60e8d4874f11a2` passed all seven jobs in both the push-triggered workflow run #1030 (`46687099361`) and PR-triggered workflow run #1031 (`46687116979`). All jobs passed: service typecheck/tests, Identity Core/PostgreSQL tests, SDK, CLI, self-hosted container/Compose validation, secret/dependency/SBOM checks, and the production-release gate. The service test run includes the fail-closed runtime modes, OIDC transient object cleanup, provider-header cleanup, and expanded no-persistence detector tests. The latest commit after this source head updates this audit report only; CI for that documentation-only head must complete before PR #46 is considered fully verified. No local test execution is claimed.

PR #46 remains draft and unmerged. Independent review remains outstanding. Source-level checks do not establish that Cloudflare/AWS/host logs, journald, reverse proxies, telemetry, backups, crash dumps, swap, third-party providers or kernel buffers retain no sensitive data. No customer provider or production host has been activated or inspected. Production remains NOT APPROVED.
