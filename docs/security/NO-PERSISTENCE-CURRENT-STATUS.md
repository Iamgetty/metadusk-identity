# No-Persistence Qualification — Current Status

**Status date:** 2026-12-05  
**Current main baseline:** `539799efaf367f75fc84713ff66e5304a4a3c578` (PR #112 merge)  
**Production decision:** **NOT APPROVED**

This record distinguishes repository-level implementation and CI evidence from effective deployment and host evidence. A passing test or container build is not proof that a deployed host, kernel, cloud account, proxy or telemetry vendor enforces the same controls.

## Current repository position

- [PR #111](https://github.com/Iamgetty/metadusk-identity/pull/111) reconciled the NP-01 logging and telemetry qualification procedure. Synthetic-canary instructions are documented, but no actual host, Cloudflare, AWS, proxy or telemetry-vendor configuration was inspected. NP-01 remains operationally open.
- [PR #112](https://github.com/Iamgetty/metadusk-identity/pull/112) merged the NP-02 runtime gate and NP-05 standalone startup qualification. It adds inherited-environment unit and child-process tests, explains the standalone executable versus reusable server factory, and documents the launch-path evidence inventory. All 12 exact-head checks passed and independent approval was recorded. This is source/CI evidence, not effective-host evidence.
- The parser implementation on current `main` includes the NP-03 mutable-buffer lifecycle changes and NP-04 parser input failure cleanup. The implementation is present in `apps/verification/src/evidence-validation-process.ts` and `apps/verification/src/evidence-validation-child.ts`; the corresponding qualification records are being reconciled separately. JavaScript immutable strings, V8/native allocations, allocator reuse and host-level copies cannot be proven erased by these source changes.
- [PR #92](https://github.com/Iamgetty/metadusk-identity/pull/92) bounded sensitive-memory traversal and added large Map/Set regression coverage. This is not proof of physical memory erasure.
- [PR #105](https://github.com/Iamgetty/metadusk-identity/pull/105) rejects x32 syscall-number ABI values before native x86_64 syscall filtering. Its native regression probe verifies an x32-encoded socket syscall terminates with SIGSYS; exact-head CI also exercised x86_64 and AArch64 parser seccomp qualification. This does not prove effective deployed seccomp policy.
- [PR #110](https://github.com/Iamgetty/metadusk-identity/pull/110) merged a dedicated-host-only systemd-coredump reference example and parser-profile assertions. The example has not been installed; host-level coredump, swap, snapshot and backup evidence remains unverified.
- [PR #109](https://github.com/Iamgetty/metadusk-identity/pull/109) hardened Smile ID callback result-code and job-specific evidence normalization. It did not activate the provider or change the production approval decision.
- Stale NP-02/NP-05 branches [#35](https://github.com/Iamgetty/metadusk-identity/pull/35) and [#38](https://github.com/Iamgetty/metadusk-identity/pull/38) were superseded by #112 and closed after its merge. Stale NP-03/NP-04 branches #36 and #37 are still open pending reconciliation of their unique documentation; do not merge those old branches wholesale.

## Workstream acceptance status

| ID | Area | Repository status | Evidence still required |
|---|---|---|---|
| NP-01 | Logs and telemetry | Qualification procedure merged in #111; deployment evidence not provided. | Inspect application, proxy, journald, Cloudflare, AWS, tracing, crash-reporting and vendor sinks. Run synthetic canaries and prove sensitive data is not retained. |
| NP-02 | Runtime no-persistence gate | Source gate and inherited-environment regression tests merged in #112. | Verify every actual startup/bootstrap path and effective production configuration on an explicitly approved qualification host. |
| NP-03 | Sensitive memory lifecycle | Mutable output-buffer and parser evidence-reference cleanup are present on main; qualification record is being added. | Exercise failure, timeout, abort, restart and resource-pressure paths. Document immutable strings, native allocations, allocator reuse and host-level limits. |
| NP-04 | Parser failure cleanup | Owned stdin chunks are cleared on normal completion, stdin error and premature failed close; qualification record is being added. | Exercise stream error, premature close, oversized input, timeout and restart using synthetic fixtures. |
| NP-05 | Startup configuration | Standalone executable enforces production policy before runtime configuration; inherited development/test/unset environment coverage merged in #112. | Inventory service-manager, container, embedded and custom launch paths; verify effective fail-closed behavior on the qualification host. |
| NP-06 | Host memory, swap and crash dumps | Dedicated-host systemd-coredump reference example and parser-profile test merged in #110; not installed. | Verify cgroup limits, swap, hibernation, core dumps, systemd-coredump, snapshots/backups and monitoring agents. |
| NP-07 | Parser process isolation | Native launcher, socket restrictions, x32 ABI rejection and x86_64/AArch64 CI probes are on main. | Verify effective systemd/socket ownership, peer identity, seccomp, capabilities, inherited FDs, restart and overload behavior on a dedicated host. |

## Required evidence boundary

Repository tests, static checks, container builds and CI prove only the behavior exercised in those environments. They do not prove the configuration or behavior of a deployed host, Cloudflare account, AWS account, reverse proxy, telemetry vendor or customer environment.

No dedicated-host qualification evidence is recorded here. Host-only items therefore remain **unverified**, not passed. Do not use a shared TradeMate host, production/customer data or live identity documents as a substitute. Any dedicated non-production host or paid infrastructure requires explicit approval before provisioning or use.

## Release blockers

Production remains blocked until all of the following are satisfied:

1. Unique source and documentation changes are reconciled against current `main` and independently reviewed; stale stacked branches are not merged wholesale.
2. A dedicated non-production qualification host is explicitly approved.
3. NP-01 through NP-07 host evidence is collected with synthetic data only.
4. Findings are recorded, remediated and independently retested.
5. An independent production assessment is actually performed and its report accepted. The assessment protocol in [PR #52](https://github.com/Iamgetty/metadusk-identity/pull/52) is not itself an assessment.
6. Release owners explicitly authorize production qualification and deployment.

This status document does not authorize production deployment, provider activation, trust-anchor changes, production/customer data access, infrastructure provisioning or changes to production secrets.
