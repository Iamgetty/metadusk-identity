# No-Persistence Qualification — Current Status

**Status date:** 2026-12-05  
**Current main baseline:** `af2b1cf17d37ee734a1d9bdc24d25c3e4c7ca547` (PR #111 merge)  
**Production decision:** **NOT APPROVED**

This document separates source-level controls that are present in the repository from operational evidence that cannot be established by GitHub CI alone. It supersedes the 2026-12-01 baseline in the earlier qualification index.

## Current repository position

- The verification service's bounded sensitive-memory traversal was hardened and merged in [PR #92](https://github.com/Iamgetty/metadusk-identity/pull/92). Its regression tests cover large Map/Set collections. This is source-level buffer/reference cleanup, not proof that JavaScript, native libraries, allocators, the kernel, or the host erase every copy.
- Current `main` contains the hardened parser process/socket path and native launcher qualification work. [PR #105](https://github.com/Iamgetty/metadusk-identity/pull/105) additionally rejects x32 syscall-number ABI values before native x86_64 syscall filtering; its native regression probe verifies that an x32-encoded socket syscall terminates with SIGSYS. Exact-head CI passed the x86_64 and AArch64 parser seccomp qualification jobs. This is source/CI evidence, not proof of the effective seccomp policy on a deployed host.
- The original [PR #40](https://github.com/Iamgetty/metadusk-identity/pull/40) remains open on an old base and must not be merged wholesale: its implementation overlaps code already present on `main`, and its remaining unique changes need a fresh diff review.
- PR #110 merged the dedicated-host-only systemd-coredump reference example and parser-profile assertions. The example has not been installed; host-level coredump, swap, snapshot and backup evidence remains unverified.
- PR #111 reconciled the NP-01 logging and telemetry qualification procedure. The synthetic-canary procedure is documented, but no actual host, Cloudflare, AWS, proxy or telemetry-vendor configuration was inspected; NP-01 remains operationally open.
- PR #109 merged the Smile ID callback result-code and job-specific evidence normalization hardening. This does not activate the provider or change the production approval decision.
- The original qualification PRs #34–#40 were opened against `cd2011a1babd439f3e0b7e62f9473045a46cf4aa`, which predates current `main`, and are not a ready-to-merge stack. Treat them as historical work branches. Reconcile any still-needed unique work onto a new branch from current `main`, one workstream at a time. PR #39 was superseded by PR #110 and closed after #110 merged.
- PRs #103 and #104 updated SDK tooling and refreshed this qualification record respectively; neither changes the no-persistence boundary or authorizes a release.

## Workstream acceptance status

| ID | Area | Repository status | Evidence still required |
|---|---|---|---|
| NP-01 | Logs and telemetry | Qualification procedure merged in [PR #111](https://github.com/Iamgetty/metadusk-identity/pull/111); deployment evidence not provided. | Inspect application, proxy, journald, Cloudflare, AWS, tracing, crash-reporting and vendor sinks. Run synthetic canary tests and prove sensitive request/evidence/token data is not retained. |
| NP-02 | Runtime no-persistence gate | Main snapshots the execution policy at server creation; regression coverage and consolidated qualification record are being added in [PR #112](https://github.com/Iamgetty/metadusk-identity/pull/112). | Verify every actual startup/bootstrap path and effective production configuration on the approved qualification host. |
| NP-03 | Sensitive memory lifecycle | [PR #36](https://github.com/Iamgetty/metadusk-identity/pull/36) is stale; [PR #92](https://github.com/Iamgetty/metadusk-identity/pull/92) delivered additional bounded cleanup on main. | Test failure/timeout/restart/resource-pressure paths; document unavoidable immutable strings, native allocations, allocator reuse and host-level limits. |
| NP-04 | Parser failure cleanup | [PR #37](https://github.com/Iamgetty/metadusk-identity/pull/37) is stale. | Reconcile unique changes against current parser implementation; exercise stream failure, premature close, timeout and restart behavior. |
| NP-05 | Startup configuration | Main standalone entrypoint forces production policy before runtime loading; hostile/missing environment child-process tests and launch inventory are being added in [PR #112](https://github.com/Iamgetty/metadusk-identity/pull/112). | Inventory all service-manager, container, embedded and custom launch paths; verify effective configuration and fail-closed behavior. |
| NP-06 | Host memory, swap and crash dumps | [PR #39](https://github.com/Iamgetty/metadusk-identity/pull/39) remains stale; the dedicated-host systemd-coredump example and source test merged in [PR #110](https://github.com/Iamgetty/metadusk-identity/pull/110). | Verify cgroup limits, swap, hibernation, core dumps, systemd-coredump, snapshots/backups and monitoring agents on the qualification host. |
| NP-07 | Parser process isolation | Current `main` includes the native launcher, socket restrictions, x32 ABI rejection and x86_64/AArch64 CI probes; [PR #40](https://github.com/Iamgetty/metadusk-identity/pull/40) remains a stale overlapping branch. | Review current-main implementation, then verify effective systemd/socket ownership, peer identity, seccomp, capabilities, inherited FDs, restart and overload behavior on a dedicated host. |

## Required evidence boundary

Repository tests, static checks, container builds and CI prove only the behavior exercised in those environments. They do not prove the configuration or behavior of a deployed host, Cloudflare account, AWS account, reverse proxy, telemetry vendor or customer environment.

No dedicated-host qualification evidence is recorded in this repository status. Host-only items therefore remain **unverified**, not passed. Do not use a shared TradeMate host, production/customer data or live identity documents as a substitute. Any dedicated non-production host or paid infrastructure requires explicit approval before provisioning or use.

## Release blockers

Production remains blocked until all of the following are satisfied:

1. Unique source changes are reconciled against current `main` and independently reviewed; stale stacked branches are not merged wholesale.
2. A dedicated non-production qualification host is explicitly approved.
3. NP-01 through NP-07 host evidence is collected with synthetic data only.
4. Findings are recorded, remediated and independently retested.
5. An independent production assessment is actually performed and its report accepted. The assessment protocol in [PR #52](https://github.com/Iamgetty/metadusk-identity/pull/52) is not itself an assessment.
6. Release owners explicitly authorize production qualification and deployment.

This status document does not authorize production deployment, provider activation, trust-anchor changes, production/customer data access, infrastructure provisioning or changes to production secrets.
