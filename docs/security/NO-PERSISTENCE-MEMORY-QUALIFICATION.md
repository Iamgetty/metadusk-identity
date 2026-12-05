# NP-03 — Parser and evidence-buffer lifecycle qualification

**Status:** SOURCE-LEVEL CLEANUP PRESENT — RUNTIME/HOST QUALIFICATION OPEN  
**Status date:** 2026-12-05

## Scope

This record covers avoidable retention of mutable evidence buffers and parsed evidence references in the verification parent process and disposable parser child.

Reviewed implementation:
- `apps/verification/src/evidence-validation-process.ts`
- `apps/verification/src/evidence-validation-child.ts`
- `apps/verification/src/sensitive-memory.ts`
- Parser process and sensitive-memory regression tests

## Source controls present on main

### Superseded parser output buffers

The parent process accumulates parser output from the isolated Unix socket or local child process. Both paths use `appendAndWipe`: a replacement buffer is created, then the superseded mutable buffer and incoming stream chunk are overwritten. Existing output-size limits and fail-closed behavior remain in place.

### Parser stdin stream chunks

The disposable parser retains owned copies of incoming stdin chunks. It overwrites each stream-delivered chunk after copying it. Chunks received after an oversize failure and the chunk that crosses the input ceiling are also overwritten. The owned chunk collection is cleared on normal completion and on the parser failure paths documented by NP-04.

### Parsed evidence references

After validation, the child clears the parsed evidence object's `data` and `mediaType` properties before returning its one-byte result. This drops object references; it does not zeroize the immutable JavaScript string storage.

### Existing bounds and isolation

- Parent IPC input is bounded to 14 MiB; output is bounded to 8 bytes.
- Concurrent parser work is capped at two processes.
- Parser requests have a maximum three-second deadline.
- The isolated parser path uses the configured private Unix socket; production fails closed when that socket is unavailable.
- The disposable child validates process resource limits before parsing.
- The native launcher applies CPU, file-size, descriptor and core-dump limits, disables dumpability, sets no-new-privileges, closes inherited descriptors and installs a network-denying seccomp filter before exec.
- PDF parsing runs in a disposable process with page/operator/text ceilings and worker teardown; mutable PDF evidence buffers are overwritten in a `finally` block.

These are source observations and repository-level controls. They do not prove that a deployed host uses the expected launcher or that its kernel enforces the expected policy.

## Residual limitations

1. JavaScript strings are immutable. JSON parsing and UTF-8 decoding can create strings that application code cannot reliably overwrite.
2. V8 heap copies, garbage-collected pages, native PDF/image parser allocations and allocator arenas are outside application-level overwrite guarantees.
3. Buffer overwrites do not establish that copies made by the runtime, kernel, pipe/socket implementation or native libraries were erased.
4. The launcher resource limits and seccomp policy have not been qualified on a dedicated approved host.
5. Swap, hibernation, hypervisor snapshots, host crash dumps, kernel dumps, container diagnostics and storage-level remnants are not established by repository code.
6. Tests cannot prove that an external diagnostic or monitoring agent did not capture sensitive process memory.

## Required qualification evidence

On a dedicated, explicitly approved non-production Metadusk Identity host, using synthetic fixtures only:

1. Verify the exact image digest, native launcher hash, parser socket path and runtime versions.
2. Verify effective systemd socket/service settings, cgroup limits, namespaces, seccomp, resource limits and inherited file descriptors.
3. Exercise valid, malformed, oversized, timeout, abort, parser crash, stream failure and host restart paths.
4. Verify core dumps, swap, hibernation, snapshots, crash reporting and diagnostic agents are disabled or demonstrably non-retaining.
5. Preserve effective configuration and runtime evidence, then obtain independent security/privacy review.

A shared TradeMate host, production/customer data or live identity documents are not acceptable qualification inputs. Provisioning or using a paid qualification host requires explicit approval.

## Decision

Avoidable mutable-buffer retention paths are reduced in source and regression coverage is present on main. **NP-03 remains OPEN pending runtime and dedicated-host evidence. Production remains NOT APPROVED.** No production host, shared TradeMate host, live provider, customer evidence or production credentials were accessed or changed.
