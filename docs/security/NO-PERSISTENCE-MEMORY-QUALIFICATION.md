# NP-03 — Parser and evidence-buffer lifecycle qualification

Status: **OPEN — process/host memory guarantees require deployment evidence**
Date: 2026-12-01

## Scope

Review the parent verification process, disposable parser process and native parser launcher for avoidable copies of sensitive evidence in mutable buffers and references.

Reviewed:
- `apps/verification/src/evidence-validation-process.ts`
- `apps/verification/src/evidence-validation-child.ts`
- `apps/verification/scripts/evidence-parser-launcher.c`
- `apps/verification/src/sensitive-memory.ts`
- parser process tests and container build configuration

## Findings and changes

### NP03-01 — superseded output buffers were not overwritten

Both Unix-socket and child-process parser paths accumulated output with `Buffer.concat`. Each append created a new buffer while leaving the previous output buffer and the delivered stream chunk untouched until garbage collection.

**Change:** both output paths now use a shared append-and-wipe helper. It creates the bounded replacement buffer, then overwrites the superseded output buffer and incoming chunk. Existing output-size limits and rejection behavior remain in place.

### NP03-02 — parser stdin stream chunks were copied but not overwritten

The disposable parser copied each stdin chunk into an owned buffer array but did not overwrite the stream-delivered chunk. It also returned early on subsequent chunks after an oversize failure without clearing those chunks.

**Change:** the parser now overwrites each delivered stdin chunk after copying it, including chunks received after failure and the chunk that crosses the input ceiling.

### NP03-03 — parsed evidence references remained reachable until process exit/GC

After parsing the JSON envelope, the child retained base64 evidence and media-type string references until the request handler and process ended.

**Change:** after validation, the child now clears the parsed evidence object's `data` and `mediaType` properties before returning its one-byte result.

**Important limitation:** JavaScript strings are immutable. Replacing object properties only drops references; it cannot overwrite the original string storage or prove V8/native copies have been erased.

## Existing protections observed

- Parent IPC input is bounded to 14 MiB; output is bounded to 8 bytes.
- Parser concurrency is capped at two processes in the parent.
- The child validates process resource limits before parsing.
- The native launcher applies CPU, file-size, descriptor and core-dump limits, disables dumpability, sets no-new-privileges, closes inherited descriptors and installs a network-denying seccomp filter before exec.
- PDF parsing is isolated in the disposable child, with page/operator/text ceilings and explicit PDF.js worker teardown.
- Mutable PDF evidence buffers are overwritten in a `finally` block.

These are source observations. They do not prove the launcher was used by a deployed host or that the host kernel enforced the expected policy.

## Residual limitations — remain open

1. JSON serialization and UTF-8 decoding create immutable JavaScript strings that cannot be reliably zeroized.
2. V8 heap copies, garbage-collected pages, native PDF/image parser allocations and allocator arenas are outside application-level overwrite guarantees.
3. The launcher resource limits and seccomp policy have not been exercised on a dedicated qualification host in this review.
4. Swap, hibernation, hypervisor snapshots, host crash dumps, kernel dumps, container runtime diagnostics and storage-level remnants are not established by repository code.
5. The systemd socket activation path, cgroup limits, namespace isolation, effective service sandbox and host logging/telemetry configuration require live synthetic qualification.
6. Tests do not prove memory pages are overwritten after process exit or that no external diagnostic agent captured them.

## Required evidence

- Build and inspect the exact production image; verify the configured native launcher and parser socket path.
- On a dedicated approved non-production host, inspect effective systemd socket/service, cgroup, namespace, seccomp and resource-limit settings.
- Run synthetic canaries through valid, malformed, oversized, timeout, abort, parser crash and host restart paths.
- Verify core dumps, swap, hibernation, snapshots, crash reporting and diagnostic agents are disabled or demonstrably non-retaining.
- Obtain independent security/privacy review of the host evidence.

## Decision

The avoidable mutable-buffer retention paths identified in source have been reduced. **NP-03 remains OPEN; production remains NOT APPROVED.** No production host, shared TradeMate host, live provider, customer evidence or production credentials were accessed or changed.
