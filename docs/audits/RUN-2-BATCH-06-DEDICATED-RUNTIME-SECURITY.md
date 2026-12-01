# Run 2 — Batch 06: Dedicated runtime and infrastructure security

## Status

In progress. This candidate hardens customer self-hosted systemd, container and reverse-proxy reference configurations. It does not provision or change a live AWS account, Cloudflare zone, firewall, host, or production service.

Candidate PR: pending creation; branch is stacked on Batch 05 PR #46.

## Finding B06-001 — Identity API systemd unit lacked explicit resource ceilings

**Severity:** Moderate (availability/resource exhaustion)

### Evidence
The existing service unit had process-count and file-descriptor limits, but did not set memory, swap or CPU ceilings, OOM handling, or a restricted /proc view. A runaway request, provider adapter or dependency could therefore consume more host resources than the intended service budget.

### Candidate remediation
- Add MemoryHigh=768M, MemoryMax=1G and MemorySwapMax=0.
- Add CPUQuota=200%, TasksMax=128 and LimitNPROC=128.
- Reduce LimitNOFILE to 4096 and retain LimitCORE=0.
- Add OOMPolicy=kill, ProtectProc=invisible, ProcSubset=pid and ProtectKernelLogs=true.
- Require systemd 252+ and unified cgroup v2 for the documented profile.

These are staging reference values. They must be measured against synthetic load and the actual customer hardware before production use.

## Finding B06-002 — Reverse-proxy configuration did not enforce request-rate limits or disable proxy disk buffering

**Severity:** Moderate (availability and transient data retention)

### Evidence
The original Nginx example disabled access logs and bounded request size/time, but had no per-client request/connection limit and did not explicitly disable proxy request/response buffering, proxy cache or temporary response files. It also lacked several defensive response headers.

### Candidate remediation
- Add a separate http-context rate/connection zone include with 30 requests/second, burst 60 and 30 concurrent connections as example defaults.
- Add 429 responses and suppress routine rate-limit error logs.
- Disable proxy cache, request/response buffering and proxy temporary files.
- Add CSP, frame, content-type, referrer and permissions headers.
- Keep TLS 1.2/1.3, HSTS, bounded headers/body/timeouts and disabled access logs.
- Forward only Nginx-verified client address values; document Cloudflare real-IP trust requirements.

These are example defaults and must be tuned for legitimate shared-IP/NAT traffic. Nginx syntax and behavior still require verification against the installed Nginx version and actual edge topology.

## Finding B06-003 — Container profile lacked explicit CPU, memory, swap and file-descriptor limits

**Severity:** Moderate (availability/resource exhaustion)

### Evidence
The Compose profile already used a read-only root filesystem, no-new-privileges, dropped capabilities, a bounded tmpfs, loopback-only port publishing, process limits and log rotation, but did not specify CPU/memory/swap or file-descriptor ceilings.

### Candidate remediation
- Add a 1 GiB memory limit and set memory+swap to the same 1 GiB.
- Add a two-CPU ceiling.
- Set nofile soft/hard limits to 4096 and core limit to zero.
- Preserve read-only root, dropped capabilities, no-new-privileges, loopback-only publish, noexec/nosuid tmpfs and pids limit.

Compose validation and synthetic load tests must be run on the target Docker Engine/Compose versions before deployment.

## Additional controls added

- A dedicated deployment-hardening test checks the systemd unit, Nginx proxy/rate-limit snippets and Compose resource settings.
- The self-hosted guide now requires systemd 252+, cgroup v2 and enabled memory/CPU controllers.
- The guide explains Cloudflare real-IP trust, origin ingress restriction, authenticated origin pulls/mTLS, WAF/DDoS/rate-limiting setup, and customer-controlled AWS security groups/egress controls.
- No Cloudflare IP ranges or provider egress ranges are hard-coded; those change and must be sourced from the customer/provider's current official data.

## Remaining qualification work

1. Install the reference systemd unit on a dedicated non-production host and run systemd-analyze verify/security against the effective unit.
2. Measure memory, CPU, threads, descriptors, swap and OOM behavior under approved synthetic load; tune limits with evidence.
3. Verify the actual Nginx version/configuration with nginx -t and exercise TLS, rate-limit, forwarding-header, timeout and no-temp-file behavior.
4. Validate Docker Compose against the deployed Docker Engine/Compose version and measure the container limits under synthetic load.
5. Configure and independently verify Cloudflare WAF/DDoS/bot/rate-limit/origin-authentication controls in the actual customer zone.
6. Configure and verify AWS security groups, network ACLs, host firewall, outbound egress policy, IAM/SSM and secret delivery in the actual customer account.
7. Verify host patching, kernel/cgroup settings, process visibility, syscall policy, audit logging, journald retention, swap, crash dumps and monitoring.
8. Obtain independent infrastructure/security review and retain signed host/edge qualification evidence.

No live host, customer data, production credentials, AWS account or Cloudflare zone was accessed or modified.

## Verification status

Candidate changes and static tests are in this branch. Exact-head CI has passed on the source head recorded below. No local test execution is claimed.

## Decision

Batch 06 remains OPEN. The unit and proxy files are reference configurations only; passing static tests does not prove effective runtime hardening.

**Production remains NOT APPROVED.**


## Candidate verification update — 2026-12-01

Exact source head `0ac61e8c6d71e30421f9a48c1a37b38bf4e06c17` passed all seven jobs in both push workflow run `46688469261` and PR workflow run `46688484363`. Both runs passed Identity Core/PostgreSQL tests (including the new systemd/Nginx/Compose hardening assertions), verification service typecheck/tests, SDK, CLI, self-hosted container/Compose validation, secret/dependency/SBOM checks and the production-release gate. The candidate is source/configuration validated only; no `systemd-analyze`, live Nginx deployment, host resource stress test, Cloudflare zone or AWS account was exercised. This report update is documentation-only; CI for the new head must complete before PR #47 is considered fully verified. No local test execution is claimed.

PR #47 remains draft and unmerged. Independent review and dedicated-host/edge qualification remain outstanding. Production remains NOT APPROVED.
