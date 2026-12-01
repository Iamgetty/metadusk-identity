# NP-06 — Host memory, swap, crash-dump and native-process retention qualification

**Status: OPEN — repository controls are partial; effective host and cloud runtime evidence is required.**

## Scope

Assess whether sensitive verification evidence or derived identity data can survive in process memory, swap, crash dumps, container diagnostics, host snapshots or native parser processes after request completion or process termination.

This is a source/configuration review only. No host, cloud account, running container, production service, customer evidence or production credential was inspected or changed.

## Source observations

### Application and container memory ceilings

- The verification container sets Node.js `NODE_OPTIONS=--max-old-space-size=256`.
- The parser child is started with `--max-old-space-size=128`.
- Parent parser input is bounded to 14 MiB, parser output to 8 bytes, parser concurrency to two processes, and parser execution to a 3-second deadline.
- The disposable parser checks CPU, file-size, open-file and core-file resource limits before processing.
- The native launcher applies `RLIMIT_CPU=2s`, `RLIMIT_NOFILE=64`, `RLIMIT_FSIZE=0`, and `RLIMIT_CORE=0`; it also sets `PR_SET_DUMPABLE=0`, `PR_SET_NO_NEW_PRIVS=1`, closes inherited descriptors, and applies a network-denying seccomp filter.
- These application and process limits constrain selected allocations and behaviors. They do not establish a hard memory ceiling for the parser process or the service cgroup.

### Memory clearing limitations

- Mutable evidence buffers are overwritten at selected ownership boundaries.
- JavaScript strings, V8 heap pages, native PDF/image parser allocations, allocator arenas and kernel-managed copies cannot be reliably zeroized by the application.
- Process exit releases the process address space, but does not by itself prove that pages were never swapped, captured by a dump, copied to a snapshot or retained by a host diagnostic agent.

### Host controls not established

The repository review does not establish effective settings for:
- systemd `MemoryMax`, `MemoryHigh`, `MemorySwapMax`, `LimitAS`, `LimitCORE`, `OOMPolicy` or service restart behavior;
- host swap devices/files, swap encryption, hibernation or resume configuration;
- kernel core-dump policy (`kernel.core_pattern`, `fs.suid_dumpable`), systemd-coredump storage, crash collectors or kernel crash dumps;
- container runtime memory/swap limits, OOM handling, writable layer and diagnostic collection;
- EC2/EBS snapshots, AMI creation, backup copies, hypervisor-level capture or retention;
- native parser process memory/cgroup isolation under the effective socket-activated service unit;
- third-party agents that collect process memory, heap profiles, core files, traces or crash reports.

The journald example sets `Storage=none` and disables forwarding, but it is host-wide and only suitable for a dedicated Metadusk host. It does not configure swap, coredumps, memory limits or cloud snapshots.

## Required deployment controls

Apply only on a dedicated Metadusk Identity host or isolated runtime. Do not apply host-wide settings to a shared TradeMate machine.

1. **Service cgroups:** set explicit, reviewed memory ceilings for the API and parser separately. Use `MemoryHigh` and `MemoryMax` values sized from measured synthetic workload; do not guess limits from these source-level Node heap caps. Set `MemorySwapMax=0` where supported and verify the effective cgroup v2 value. Ensure parser instances have a strict per-instance ceiling and cannot escape their cgroup.
2. **Swap and hibernation:** disable swap and hibernation for the dedicated qualification host, or provide documented encrypted-swap controls with key lifecycle and non-persistence evidence. Confirm there is no resume image or hibernation file.
3. **Crash dumps:** set `LimitCORE=0`, verify effective process `Max core file size` is zero, configure kernel core-dump handling not to persist process memory, disable systemd-coredump storage and host/kernel crash dump collection, and verify no external crash agent captures memory.
4. **Native parser:** verify the exact launcher binary hash, effective `RLIMIT_CORE`, `PR_SET_DUMPABLE`, seccomp filter, no-network namespace, private temporary directory, read-only filesystem, cgroup memory/swap limits and timeout under the actual socket-activated service.
5. **Container runtime:** set explicit memory and swap limits, no core-dump capability, read-only root filesystem, bounded tmpfs, and no runtime log/diagnostic mode that captures process memory. Inspect actual runtime configuration, not just Dockerfile defaults.
6. **Cloud snapshots and backups:** inventory EBS snapshots, AMIs, volume backups, host images, crash artifacts and retention copies. Exclude ephemeral evidence-processing memory from any memory dump or diagnostic export; document storage encryption, access controls, retention and deletion.
7. **Monitoring agents:** inventory APM, tracing, profiling, crash reporting, EDR and support tooling. Disable heap dumps, memory snapshots, request-body capture and process-memory collection for the verification service and parser.

## Dedicated non-production qualification procedure

Use synthetic data only. Do not use real identity documents, biometrics, production credentials, customer tokens or live customer providers.

- Capture effective cgroup values for both service and parser, including `memory.max`, `memory.high`, `memory.swap.max`, `memory.events` and process membership.
- Capture effective `/proc/<pid>/limits`, `/proc/<pid>/status` dumpability, namespace membership, seccomp mode and process command line with secrets redacted.
- Verify swap is absent or encrypted according to the approved design; inspect host hibernation/resume configuration.
- Verify core dump limits and systemd-coredump/kernel crash-dump settings; trigger a harmless synthetic crash in a disposable test process and confirm no dump is retained or exported.
- Exercise parser success, malformed input, oversize, timeout, abort, forced termination, OOM and host restart using synthetic payloads.
- Inspect container runtime events, host logs, APM/EDR/crash tooling, snapshot and backup inventories for canary markers or memory artifacts.
- Repeat after service restart and image rollback. Have an independent reviewer attest to the effective configuration and observed results.

## Additional host coredump policy template

Added `apps/verification/deploy/systemd/90-metadusk-no-coredump.conf.example` as a dedicated-host-only systemd-coredump profile. It sets `Storage=none`, disables processing of process and external dumps, disables journal dump storage, and sets the coredump disk-use limit to zero. A source test checks all directives. This is a configuration artifact and automated text assertion only; it does not prove the host has installed or loaded the drop-in, that systemd-coredump is the only dump path, or that kernel crash dumps, hypervisor snapshots, cloud-volume snapshots, swap, and external agents are disabled.

## Evidence register

| Evidence | Current state |
|---|---|
| Node and parser V8 heap ceilings in source | Observed |
| Native launcher CPU/file/core limits in source | Observed |
| Effective API/parser cgroup memory ceilings | Not provided |
| Effective swap/hibernation configuration | Not provided |
| Effective kernel/systemd crash-dump policy | Not provided |
| Parser service cgroup and namespace enforcement | Not provided |
| Container memory/swap runtime configuration | Not provided |
| Cloud snapshot/backup inventory and retention | Not provided |
| APM/EDR/profiling/crash-agent inventory | Not provided |
| Synthetic crash/OOM/restart canary evidence | Not provided |
| Independent host evidence review | Not provided |

## Acceptance criteria

- [ ] API and parser have separately bounded, measured cgroup memory limits.
- [ ] Swap and hibernation are disabled or independently proven encrypted and non-persistent under the approved threat model.
- [ ] Core dumps, kernel dumps, systemd-coredump and external memory capture are disabled or proven non-retaining.
- [ ] Native parser limits, namespaces, seccomp and cgroup controls are verified on the actual dedicated host.
- [ ] Container runtime and cloud snapshot/backup settings are inspected and approved.
- [ ] Synthetic canary tests show no retained memory artifacts across normal, failure, OOM and restart paths.
- [ ] Independent security/privacy reviewer signs off on evidence.

## Decision

Source code contains useful heap, parser-input, CPU, file-size and core-dump controls, but no repository change can prove host swap, cgroup, crash-dump, container-runtime or cloud-snapshot behavior. **NP-06 remains OPEN; production remains NOT APPROVED.** No production or shared TradeMate infrastructure was accessed or changed.
