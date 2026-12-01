# No-Persistence Startup and Launch Qualification

**Status: OPEN — source-level launch hardening added; deployment inventory and runtime evidence are still required.**

## Scope

NP-05 checks whether every supported launch path for the verification service enforces the strict no-persistence production release policy before the service can accept requests.

This change is stacked on the NP-02 runtime-gate branch because both qualify the same startup boundary. It does not deploy or start the service.

## Finding

The Dockerfile sets `NODE_ENV=production`, but the executable entrypoint in `apps/verification/src/server.ts` previously trusted the inherited process environment. A direct `node dist/server.js` invocation, or a supervisor that omitted or mis-set `NODE_ENV`, could construct the server with a non-production policy snapshot. In that case, a configured runtime could pass the request boundary instead of receiving the production 503.

The npm `start` script (`node dist/server.js`) runs this same executable entrypoint; invoking `node dist/server.js` directly does too. The exported `createVerificationServer()` factory is also used by tests and can be embedded by other code; it is not itself a deployment launcher. Production deployment manifests must not replace the image command with a custom bootstrap that constructs the factory independently.

## Source-level changes

- Added `enforceProductionLaunchPolicy()`, which forces `NODE_ENV=production`.
- The standalone executable invokes it as its first action, before parsing launch configuration, loading the runtime, creating the server, or binding a listener.
- Added a helper unit test for inherited `development`, `test`, and unset environment values.
- Added a child-process integration test that executes the built `dist/server.js` entrypoint three times (inherited `development`, inherited `test`, and unset `NODE_ENV`), polls the loopback liveness endpoint, asserts readiness reports `blocked_no_persistence`, asserts a synthetic verification request receives HTTP 503 `verification_disabled_by_no_persistence_policy`, and shuts the child down with SIGTERM.
- With NP-02's immutable policy snapshot, the server captures the enforced production policy when it is constructed. Verification remains disabled with the strict no-persistence 503; health and catalogue endpoints remain available.

## Launch paths that still require inventory

The repository source change is not proof that every deployment path uses the executable entrypoint. Before any production approval, the service owner must inventory and verify:

1. Docker/container command and any image overrides.
2. systemd `ExecStart`, environment files, drop-ins and overrides.
3. Kubernetes/ECS/other orchestrator command, args, environment and init/sidecar processes, if used.
4. Any process manager, shell wrapper, custom Node bootstrap, `--import` / `--require` preload, or embedded server factory usage.
5. CI/CD release workflows and rollback paths.
6. The effective runtime process environment and actual executable/arguments on the dedicated qualification host.

All supported production paths must either invoke the hardened standalone entrypoint or independently enforce the same production policy before creating/binding the server. An embedded use of `createVerificationServer()` must not be treated as qualified merely because the factory is imported from this package.

## Required non-production evidence

On a dedicated, approved Metadusk Identity qualification host only:

- Inspect the effective unit/container/orchestrator configuration and process command line.
- Confirm the service starts with production policy even when the supervisor supplies `NODE_ENV=development`, `NODE_ENV=test`, or omits it.
- Exercise the verification endpoint with synthetic-only credentials and payloads; confirm HTTP 503 `verification_disabled_by_no_persistence_policy`.
- Confirm liveness/readiness/catalogue behavior remains available as designed.
- Repeat after restart and through the documented rollback path.
- Capture effective configuration, process environment with secrets redacted, service logs (without sensitive request content), and test results for independent review.

Do not use real identity documents, biometrics, customer tokens, production credentials, or live customer providers in this exercise.

## Acceptance criteria

- [ ] Every production launch and rollback path is inventoried.
- [ ] Every supported launch path enforces production no-persistence before binding.
- [ ] Synthetic negative tests prove verification remains blocked under hostile/missing inherited `NODE_ENV` values.
- [ ] Effective host/container/orchestrator configuration is reviewed independently.
- [ ] No alternate process, preload, sidecar, or embedded factory path can bypass the release policy.

## Decision

The standalone source entrypoint is hardened, but NP-05 remains **OPEN** until launch-path inventory and dedicated-host runtime evidence are independently reviewed. Production remains **NOT APPROVED**. No production or shared TradeMate infrastructure, customer data, provider, credential, issuer key, or trust anchor was accessed or changed.
