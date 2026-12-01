# No-Persistence Qualification — Consolidated Status

**Baseline:** `main` at `cd2011a1babd439f3e0b7e62f9473045a46cf4aa`  
**Review date:** 2026-12-01  
**Overall decision:** **NOT APPROVED FOR PRODUCTION**

This index consolidates the seven no-persistence qualification workstreams. It distinguishes repository/source work from evidence that can only be collected on an approved, dedicated non-production host or by an independent reviewer.

## Workstream status

| ID | Area | Repository work / current record | Remaining acceptance evidence |
|---|---|---|---|
| NP-01 | Logs and telemetry | PR #34 defines the qualification controls and evidence requirements. | Inspect every active application, proxy, journald, cloud, tracing, crash-reporting and vendor sink on the dedicated host. Demonstrate synthetic-only tests do not persist request bodies, evidence, tokens or identifiers. |
| NP-02 | Runtime no-persistence boundary | PR #35 hardens the server's production-policy snapshot; PR #38 also carries standalone-launch enforcement. | Exercise every actual launch path and deployed runtime configuration. Confirm production mode cannot be weakened by environment changes or alternate bootstrap paths. |
| NP-03 | Sensitive buffer lifecycle | PR #36 reduces retention in parent/child parser buffers. | Runtime memory, native allocations, immutable strings, allocator behavior and swap remain outside source-level proof. |
| NP-04 | Parser failure cleanup | PR #37 clears retained parser input chunks on stream failure/close paths. | Exercise deployed parser under failure, timeout, restart and resource-pressure conditions; collect host-level evidence. |
| NP-05 | Startup and launch configuration | PR #38 forces production policy in the standalone executable and includes the NP-02 hardening. | Inventory custom/embedded bootstraps, service managers, containers and all launch routes; verify effective configuration on host. |
| NP-06 | Host memory, swap and crash dumps | PR #39 documents the host qualification gaps. | Verify effective memory limits, swap policy, kernel/core dump settings, systemd-coredump, snapshots/backups and monitoring agents on the dedicated host. |
| NP-07 | Parser process isolation | PR #40 removes the production inline-child bypass and adds systemd/native-launcher regression checks. | Verify deployed socket permissions and peer identity, systemd socket/service isolation, effective seccomp, launcher provenance, inherited FDs/capabilities, restart and overload behavior. |

## Current pull requests

- [PR #34 — NP-01 logging and telemetry](https://github.com/Iamgetty/metadusk-identity/pull/34)
- [PR #35 — NP-02 runtime policy](https://github.com/Iamgetty/metadusk-identity/pull/35)
- [PR #36 — NP-03 parser buffer lifecycle](https://github.com/Iamgetty/metadusk-identity/pull/36)
- [PR #37 — NP-04 parser failure cleanup](https://github.com/Iamgetty/metadusk-identity/pull/37)
- [PR #38 — NP-05 standalone launch policy (also contains NP-02 changes)](https://github.com/Iamgetty/metadusk-identity/pull/38)
- [PR #39 — NP-06 host memory, swap and dumps](https://github.com/Iamgetty/metadusk-identity/pull/39)
- [PR #40 — NP-07 parser isolation](https://github.com/Iamgetty/metadusk-identity/pull/40)

All seven qualification PRs were open at the time this index was prepared. PR #40's last checked CI run (46641511417) completed successfully across all seven jobs. That result applies to its then-current head only; it is not evidence of deployed-host qualification or approval. No independent review was recorded for PR #40 at the last check.

## Evidence boundary

The user confirmed that no dedicated non-production EC2 qualification host is currently available. Therefore host-only checks are **blocked**, not passed. Do not use the shared TradeMate host or production/customer data as a substitute. Do not provision paid infrastructure without explicit approval.

Permitted repository work includes source hardening, automated tests, static configuration checks, documentation and CI. It does not establish real runtime behavior on a deployed host.

## Production release gates

Production remains blocked until all of the following are complete:

1. All seven PRs are reviewed and merged under repository branch protection.
2. A dedicated non-production host is explicitly approved and provisioned.
3. NP-01 through NP-07 host evidence is collected using synthetic data only.
4. Findings are remediated and independently reviewed.
5. Release owners explicitly approve production qualification.

No production deployment, provider activation, customer data test, trust-anchor change or production infrastructure modification is authorized by this document.
