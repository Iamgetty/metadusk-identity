# NP-02 — Runtime no-persistence boundary qualification

Status: **OPEN — runtime/deployment evidence still required**
Date: 2026-12-01

## Scope

Review the verification HTTP boundary and its automated tests for gaps between source-level no-persistence intent and executable runtime behavior.

Reviewed:
- `apps/verification/src/server.ts`
- `apps/verification/test/server.test.mjs`
- `apps/verification/src/sensitive-memory.ts`
- `apps/verification/src/provider-execution.ts`
- verification service build/test scripts and production runtime configuration references

## Finding NP02-01 — mutable release gate

The verification handler previously evaluated `process.env.NODE_ENV` on each request. Since `process.env` is mutable, code running in the same process could change the environment value after server creation and weaken the production no-persistence guard. The readiness endpoint also derived its release-policy status from the mutable value.

### Change made

- Snapshot `NODE_ENV === 'production'` once in `createVerificationServer`.
- Pass that immutable boolean through the request-routing closure to the verification handler.
- Use the same snapshot for verification readiness and production engine qualification.
- Add a regression test that creates the server with production policy enabled, changes `NODE_ENV` to `test`, and confirms verification still returns the no-persistence 503 response.

This protects against later in-process environment mutation. It does not prove the deployment sets `NODE_ENV=production` before the server is created; that remains a launch/deployment qualification requirement.

## Existing source/test controls observed

- The production request gate executes before bearer-token validation and request-body parsing.
- Production verification readiness is blocked by the no-persistence policy.
- The request parser enforces a byte limit, strict UTF-8 JSON parsing and clears mutable input buffers best-effort.
- Provider output is rebuilt from an allowlisted vocabulary and provider-owned objects are best-effort scrubbed.
- The memory-clearing helper explicitly documents that immutable JavaScript strings and runtime-managed copies cannot be reliably zeroized.
- Server tests cover disabled production verification, oversized requests, malformed UTF-8 and several rejection paths.

## Residual limitations — remain open

1. A source-level test cannot prove the deployed entrypoint, process manager, container or orchestrator actually sets `NODE_ENV=production` before server creation.
2. JavaScript string copies, V8 heap pages, native library allocations, OCR/PDF parser buffers, swap, core dumps and host snapshots are not proven erased by these helpers.
3. Unit tests do not prove every transitive dependency, native addon, subprocess, crash reporter, profiler or telemetry agent avoids retaining evidence.
4. A server test process does not establish behavior under production container limits, host isolation, restart, crash or memory pressure.
5. Runtime/deployment evidence must be collected on a dedicated approved non-production host with synthetic data; no shared TradeMate host or production system is in scope.

## Required evidence

- Effective launch configuration showing production mode is set before application startup.
- Runtime inventory of all subprocesses, native modules, parsers, agents and crash/diagnostic handlers.
- Synthetic canary tests across success, validation failure, timeout, parser/provider failure, disconnect, restart and crash paths.
- Evidence for core dump, swap, snapshot and temporary storage policy.
- Independent security/privacy review.

## Decision

The mutable in-process release-gate weakness is fixed in this branch and has a regression test. **NP-02 remains OPEN; production remains NOT APPROVED** until deployment/runtime evidence and independent review are complete. No production host, provider, credential, issuer key, trust anchor or live customer data was accessed or changed.
