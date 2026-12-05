# NP-02 / NP-05 — Runtime gate and standalone launch qualification

**Status: OPEN — source-level controls and regression tests are present; deployment-path evidence is still required.**
**Reconciled against main:** `af2b1cf17d37ee734a1d9bdc24d25c3e4c7ca547` (PR #111 merge)

## Scope

This record combines the runtime no-persistence gate (NP-02) and standalone launch policy (NP-05). They share the same startup boundary but have distinct assurance questions:

- NP-02: once a server instance is created, can later in-process environment mutation weaken the no-persistence decision?
- NP-05: does the executable service entrypoint force production policy before loading runtime configuration or binding its listener?

## Current source controls

Current `apps/verification/src/server.ts` contains these controls:

1. `createVerificationServer()` snapshots the effective execution policy once during server construction. Request routing and readiness use that snapshot rather than rereading mutable `process.env.NODE_ENV` on every request.
2. Verification execution is allowed only for explicit `development` or `test` modes, or for `staging` when `METADUSK_VERIFICATION_STAGING_APPROVED=true`. Unknown, unset and production modes fail closed.
3. The standalone executable calls `enforceProductionLaunchPolicy()` before reading port/host configuration, loading provider/runtime configuration, constructing the server or binding the listener. The helper forces `NODE_ENV=production`.
4. Under the production policy, the verification POST endpoint returns HTTP 503 with `verification_disabled_by_no_persistence_policy`; the verification readiness endpoint reports `blocked_no_persistence`.
5. Existing server tests already exercise mutation of `NODE_ENV` after a production-policy server is created, and assert that the request remains blocked.

These are repository-level controls. They do not prove that every deployed command, wrapper or embedding uses the standalone executable.

## Regression coverage added in this reconciliation

- Unit coverage verifies that `enforceProductionLaunchPolicy()` overrides inherited `development`, `test` and unset values to `production`.
- A child-process integration test launches the built standalone `dist/server.js` executable with inherited `NODE_ENV=development`, `NODE_ENV=test` and unset `NODE_ENV`.
- For each inherited value, the test waits for loopback liveness, checks that verification readiness returns 503 with `blocked_no_persistence`, submits a synthetic verification request and checks for the strict no-persistence 503 error, then stops the child process.

The integration test uses only synthetic requests and loopback networking. It does not contact a provider or use customer data.

## Important boundary: embedded server factory

`createVerificationServer()` is also an exported factory and is used directly by tests. It intentionally allows explicit local development/test execution and explicitly approved isolated staging. The standalone executable hardens its own launch path, but an external/custom bootstrap that imports the factory can choose its own environment before construction.

Therefore, no custom bootstrap, preload, process manager wrapper or embedded factory invocation may be assumed production-qualified merely because it imports this module. Any approved production deployment must invoke the hardened standalone entrypoint or demonstrate an independently reviewed equivalent that establishes production policy before server construction.

## Deployment-path inventory still required

On a dedicated, approved non-production qualification host, the service owner must inventory and verify:

1. Container image command, entrypoint and command/argument overrides.
2. systemd `ExecStart`, environment files, drop-ins and overrides.
3. Kubernetes, ECS or other orchestrator command, args, environment, init containers and sidecars, if applicable.
4. Process managers, shell wrappers, custom Node bootstraps, `--import` / `--require` preloads and embedded factory usage.
5. CI/CD release, restart and rollback paths.
6. The effective process executable, arguments and environment on the running host, with secrets redacted.

For every supported production and rollback path, verify that the hardened standalone entrypoint or an independently reviewed equivalent establishes production policy before the server can accept requests.

## Required runtime evidence

- Effective container/service-manager/orchestrator configuration and actual process command line.
- Synthetic negative tests under hostile/missing inherited `NODE_ENV` values.
- Confirmation that readiness remains blocked and the verification POST route returns the no-persistence 503.
- Repetition after restart and through the documented rollback path.
- Independent security review of any custom launcher, embedded factory or preload.
- Evidence collected only on a dedicated approved non-production host; no shared TradeMate host or production system.

## Residual limitations

- Source tests do not prove deployed launch configuration or the absence of an alternate bootstrap.
- The server factory can intentionally run in local development/test and approved staging; production qualification must establish how the factory is reached.
- Runtime memory, native allocations, parser buffers, swap, core dumps, snapshots and telemetry retention are separate qualification workstreams (NP-01, NP-03, NP-04, NP-06 and NP-07).
- No host-level runtime evidence is established by this change.

## Decision

The mutable in-process gate and standalone entrypoint source controls are present, with regression coverage added by this reconciliation. **NP-02 and NP-05 remain OPEN** until all deployed launch paths and effective runtime configuration are independently verified on the dedicated qualification host. **Production remains NOT APPROVED.**

No production host, shared TradeMate infrastructure, provider, credential, issuer key, trust anchor or live customer data was accessed or changed.
