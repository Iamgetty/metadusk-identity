# NP-04 — Parser failure-path buffer cleanup

Status: **SOURCE FIX COMMITTED — HOST SANDBOX DEPLOYMENT QUALIFICATION OPEN**
Date: 2026-12-01

## Finding

The evidence parser child accumulated owned stdin chunks in memory. On normal completion, the chunks were overwritten. On malformed/oversized stream termination or stdin error, the child exited through failure handlers without clearing previously accumulated chunks first.

The parent limits IPC size, but a parser child can still receive a stream that crosses its own 14 MiB ceiling, and process/pipe errors can occur independently. Failure paths must release mutable input buffers before exit, not rely only on OS process teardown.

## Change

In `apps/verification/src/evidence-validation-child.ts`:

- Added one `clearInputChunks()` helper that overwrites every retained mutable input chunk and empties the array.
- Normal completion uses the same helper.
- Stdin error now clears retained chunks before exiting.
- Premature close after a failed/oversized stream also clears retained chunks before exiting.
- The current over-limit chunk is still overwritten immediately by the data handler.

## Qualification boundary

This closes a source-level cleanup gap for owned mutable buffers. It does not prove physical memory erasure, immutable string zeroization, kernel pipe-buffer clearing, native parser allocation cleanup, or host-level non-retention.

## Required runtime evidence

On a dedicated approved non-production Metadusk Identity host only:

1. Verify the exact parser service is launched by the native restricted launcher.
2. Verify systemd socket activation, service sandbox, per-process cgroup/resource limits, network namespace and seccomp behavior.
3. Exercise valid, malformed, oversized, interrupted, timed-out and abruptly disconnected parser input using synthetic non-sensitive fixtures.
4. Confirm process termination, no core dumps, no swap/snapshot/crash-agent retention, and no evidence data in logs or telemetry.
5. Preserve effective unit files, kernel/runtime versions, launcher hash, container digest and independent reviewer signoff.

No shared TradeMate host is an acceptable qualification environment.

## Decision

Source failure-path cleanup is improved. **NP-04 remains OPEN pending dedicated-host deployment and runtime evidence. Production remains NOT APPROVED.** No production infrastructure, customer evidence, provider activation or production credentials were accessed or changed.
