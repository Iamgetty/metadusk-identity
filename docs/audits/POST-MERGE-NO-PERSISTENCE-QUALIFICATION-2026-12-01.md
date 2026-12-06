# Post-merge production qualification — no-persistence review

Date: 2026-12-01
Repository baseline: `main` at `cd2011a1babd439f3e0b7e62f9473045a46cf4aa`

## Scope

Static review of the verification HTTP boundary, request/evidence handling, sensitive-memory helpers, provider output handling, source-level architecture tests, container defaults and the reference systemd evidence-parser sandbox.

No production host, customer provider, customer data, production secret, issuer key or trust anchor was accessed or changed. No live deployment or runtime privacy test was performed.

## Confirmed controls

1. **Production route fails closed in the application.** In `apps/verification/src/server.ts`, `createVerification()` checks `NODE_ENV === 'production'` before token validation and before reading the request body. It closes the request and returns HTTP 503 with `verification_disabled_by_no_persistence_policy`.
2. **Container default sets production mode.** `apps/verification/Dockerfile` sets `NODE_ENV=production` in the final runtime image.
3. **No-persistence source tests exist.** `apps/verification/test/stateless-architecture.test.mjs` rejects selected database/cache/object-storage imports, direct Node filesystem write imports/calls, and persistence dependencies in the verification service manifest.
4. **Request buffers are best-effort cleared.** The HTTP request path overwrites mutable request buffers and calls `clearSensitiveMemory()`; the helper explicitly documents that JavaScript strings are immutable and managed runtimes may retain copies.
5. **Provider output is minimized.** `provider-execution.ts` validates an allowlisted result vocabulary, rebuilds a minimal response object, discards provider exception text and best-effort clears the adapter-owned output graph.
6. **Reference parser sandbox is restrictive.** The one-shot systemd parser unit uses a dedicated unprivileged account, no network, private temporary storage, read-only system paths, no core dumps, memory/CPU/task limits and a four-second runtime limit. The socket is AF_UNIX-only and bounded to two concurrent connections.

## Qualification gaps — remain release blockers

### NP-01 — host logging and telemetry are not proven
The journald configuration is an example file and explicitly says it is host-wide and must only be used on a dedicated Metadusk host. No deployed host configuration, system journal policy, reverse-proxy/access-log policy, crash reporter, tracing agent, metrics exporter, cloud log sink or backup policy was inspected. Therefore the repository cannot claim that real runtime logs and telemetry exclude sensitive request material.

**Required evidence:** dedicated-host configuration export; service manager and journal settings; reverse-proxy/access-log review; telemetry/agent inventory; crash-dump/core-dump policy; retention and backup settings; synthetic canary test proving request evidence and provider payloads do not appear in any sink.

### NP-02 — source-level no-persistence test has a limited threat model
The architecture test scans TypeScript files under `apps/verification/src` and matches a selected set of imports and filesystem APIs. It does not prove behaviour of native child processes, transitive dependencies, dynamically loaded modules, operating-system services, container writable layers, host agents or external infrastructure.

**Required evidence:** extend static review to all executable service inputs and dependency/runtime behaviour; inspect the complete image and SBOM; run filesystem/network syscall observation in an isolated qualification environment; verify writable mounts and container runtime policy.

### NP-03 — memory clearing is best effort, not secure erasure
JavaScript strings and garbage-collected runtime copies cannot be reliably zeroized by the current helper. Buffer overwrites are useful hygiene but do not establish absence of copies in V8, native OCR/PDF libraries, child processes, swap, crash dumps or host memory snapshots.

**Required evidence:** document residual-memory risk, disable swap/core dumps and memory snapshots for the isolated runtime, bound process lifetime and memory, and obtain independent review of native parser/OCR memory handling.

### NP-04 — parser sandbox is a template, not deployed evidence
The systemd socket/service files are reference-only and say to install on a dedicated approved host. Their presence and CI tests do not prove that a host has applied the sandbox or that the packaged parser behaves safely under real OS confinement.

**Required evidence:** dedicated non-production host deployment, systemd-analyze security review, syscall/filesystem/network confinement tests, hostile input/fuzz testing, resource-exhaustion exercises and teardown verification. No shared TradeMate host is permitted.

### NP-05 — production-disabled state depends on production runtime configuration
The request boundary uses `NODE_ENV === 'production'`. The supplied container sets this correctly, and the production release gate must keep that image/configuration invariant. Any alternative launch path that omits or changes this variable could bypass this particular production guard if a runtime and provider adapter are also supplied.

**Required evidence:** release/deployment policy that permits only the approved production image and enforces `NODE_ENV=production`; startup assertion or deployment admission control for any future production runtime; negative tests for misconfigured deployment manifests. Do not enable verification as part of this work.

## Decision

**No-persistence qualification is incomplete. Production remains NOT APPROVED.** The code-level 503 boundary and source-level architecture checks are positive controls, not proof of host-wide non-retention. No provider activation, issuer-key provisioning, trust-anchor activation or production verification enablement is authorized.

## Next qualification sequence

1. Close NP-01 with an isolated host logging/telemetry evidence pack.
2. Close NP-02 with full-image, dependency and syscall-level no-write qualification.
3. Close NP-03 with documented memory, swap, dump and native-process controls.
4. Close NP-04 on a dedicated non-production host only.
5. Close NP-05 with an enforced deployment invariant and negative configuration tests.
6. Obtain independent privacy/security review before any production-release decision.
