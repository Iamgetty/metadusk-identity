# NP-04 — Parser input failure-path cleanup qualification

**Status:** SOURCE-LEVEL FAILURE CLEANUP PRESENT — RUNTIME/HOST QUALIFICATION OPEN  
**Status date:** 2026-12-05

## Finding

The disposable evidence parser accumulates owned stdin chunks before assembling the bounded input for validation. Every retained mutable chunk must be overwritten not only on successful completion, but also when the stream fails, closes prematurely or exceeds the parser's input ceiling.

## Source controls present on main

In `apps/verification/src/evidence-validation-child.ts`:

- `clearInputChunks()` overwrites each retained input buffer and empties the owned chunk array.
- Normal completion uses the same cleanup helper before the child returns its one-byte result.
- A stdin error clears retained chunks before process exit.
- A premature close after a failed/oversized stream clears retained chunks before process exit.
- The data handler overwrites the stream-delivered chunk after copying it into an owned buffer.
- The chunk that crosses the 14 MiB input ceiling is overwritten immediately; subsequent chunks received after failure are also overwritten.

The parent process independently bounds parser IPC input and output, caps concurrent parser work and enforces a deadline. Production uses the isolated parser socket path and fails closed if it is not configured.

## Qualification boundary

This closes a source-level cleanup gap for owned mutable input buffers. It does not prove:

- Physical memory erasure or zeroization of immutable JavaScript strings.
- Erasure of copies in V8, native parser allocations, allocator arenas or runtime internals.
- Clearing of kernel pipe/socket buffers or memory retained by external diagnostics.
- That the deployed host actually uses the native launcher, systemd socket activation, cgroup limits, namespace isolation or seccomp policy.
- That swap, hibernation, snapshots, crash dumps or backups cannot retain memory contents.

## Required runtime evidence

On a dedicated, explicitly approved non-production Metadusk Identity host, using synthetic non-sensitive fixtures only:

1. Verify the exact parser image, native launcher, service unit, socket activation and effective cgroup/resource limits.
2. Exercise valid input, malformed input, input over the size ceiling, stdin error, premature close, client disconnect, timeout, parser crash and host restart.
3. Confirm parser process termination and capacity recovery without relying on a request-level timeout alone.
4. Verify no sensitive canary appears in logs, telemetry, crash reporting, swap, snapshots or diagnostic artifacts.
5. Preserve effective unit files, kernel/runtime versions, launcher hash, image digest and test evidence for independent review.

No shared TradeMate host is an acceptable qualification environment. Do not use customer evidence, production credentials or live identity documents. Any paid infrastructure or host provisioning requires explicit approval.

## Decision

Owned mutable input buffers are cleared on normal completion and the reviewed failure paths. **NP-04 remains OPEN pending dedicated-host runtime evidence and independent review. Production remains NOT APPROVED.** No production infrastructure, customer evidence, provider activation or production credentials were accessed or changed.
