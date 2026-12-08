# MTS Dedicated Non-Production Host Qualification — 130 Items

**Status: PARTIAL — dedicated non-production host and isolated parser sidecar passed synthetic runtime qualification. Project owner confirms retention, independent security review, provider and production release approvals granted on 2026-12-04. Technical qualification remains incomplete: restricted operator access, SSM output policy, negative-access proof and independent parser lifecycle evidence remain open. Latest exact-head CI is tracked separately from host qualification.**  
**Scope: MTS customer-installed runtime only.** This qualification does not introduce or require an MTS-owned database, durable cache, queue, object storage, evidence store, identity store or telemetry store. DII PostgreSQL backup/restore qualification remains separate.

## Current discovery baseline

- A dedicated MTS non-production EC2 host is now provisioned in AWS account `661406600284`, region `eu-north-1`: `i-0ecdbd413082e2c08`. It is isolated in a new MTS VPC and is not the TradeMate staging host.
- The host runs Amazon Linux 2023 on `t3.small`, is SSM-managed, has no inbound security-group rules, and uses an HTTPS-only host egress rule. The subnet uses an Internet Gateway route; its default network ACL remains allow-all and is recorded in the evidence.
- The exact PR #80 MTS image has been built from the reviewed branch and exercised on this host using synthetic HTTP and PDF traffic. The API and parser sidecar run as separate containers, sharing only a 16 MiB tmpfs AF_UNIX socket volume. Container resource, filesystem, network, log and core-dump controls have been inspected at runtime.
- Host evidence is recorded in [DEDICATED-HOST-QUALIFICATION-EVIDENCE-2026-12-03.md](DEDICATED-HOST-QUALIFICATION-EVIDENCE-2026-12-03.md).
- AWS Organizations/SCP inventory permissions did not provide cross-region visibility in earlier discovery. Host absence in other regions remains unknown.
- The repository's systemd parser units remain reference-only and are **not installed**. The approved production-path candidate is the Docker parser sidecar in `apps/verification/deploy/docker-compose.parser-sidecar.yml`.
- No provider activation, country activation, production traffic, merge or production deployment is authorized by this qualification record.

## Execution rules

- Run host checks only on a dedicated, approved, non-production MTS host; never use the shared TradeMate host.
- Use synthetic payloads only. Do not submit real identity documents, biometrics, customer records or provider credentials.
- Do not create infrastructure or incur new cloud spend without explicit approval. The existing 22-hour host timer is not a hard AWS billing cap.
- Keep production verification disabled until the approved technical qualification gates, exact-artifact release checks and route-specific activation controls are satisfied. Owner approvals for retention, independent review, provider scope and production release were confirmed on 2026-12-04.
- CI and host sidecar smoke tests are source/build and synthetic runtime evidence. The latest run adds full x86_64 isolated-sidecar failure/recovery checks and native AArch64 syscall-denial checks; they do not replace independent security or privacy/legal qualification.

## Qualification checklist

### 01 — Target and authorization

- [x] MTS-HQ-001: Identify the exact AWS account, region, VPC, subnet and non-production environment approved for MTS qualification.
- [x] MTS-HQ-002: Obtain the exact MTS host or instance identifier from the service owner; do not infer it from a DII or TradeMate resource.
- [x] MTS-HQ-003: Confirm in writing that the target is dedicated to MTS qualification and is not shared with TradeMate or customer workloads.
- [x] MTS-HQ-004: Record the target hostname, private address, instance ID and environment label in the evidence register.
- [x] MTS-HQ-005: Confirm the host contains synthetic-only data and no production identity evidence, biometrics or provider credentials.
- [x] MTS-HQ-006: Confirm the qualification window and operational owner for the host. Qualification window: 2026-12-03 (non-production, read-only host inspection and synthetic tests). Operational owner: Metadusk Identity project owner; operator access is via the dedicated SSM-managed role. The existing 22-hour auto-stop timer remains in place.
- [x] MTS-HQ-007: Confirm the test scope excludes production traffic, real provider jobs and live country routes.
- [x] MTS-HQ-008: Confirm the target can be inspected without changing production infrastructure or incurring unapproved spend. The recorded AWS/SSM inspections were read-only; no infrastructure, IAM, network, secret or runtime configuration was changed and no new AWS resource was created.
- [x] MTS-HQ-009: Record explicit approval boundaries for host commands, service restarts, container replacement and log inspection.
- [x] MTS-HQ-010: Reject the target if ownership, environment, isolation or authorization cannot be independently established. AWS control-plane metadata confirms the dedicated target is tagged `Project=Metadusk Identity`, `Workload=MTS`, `Environment=non-production`, `CostLimit=USD-5-monthly`; its security group has zero inbound rules and one HTTPS-only egress rule; its instance role trusts only EC2 and has SSM core plus exact sandbox-secret read permission. No ownership or environment ambiguity remains for this non-production qualification target.

### 02 — AWS account and network inventory

- [x] MTS-HQ-011: Record the AWS caller identity and account ID used for the qualification.
- [x] MTS-HQ-012: Verify the target region is enabled and record its availability zones.
- [x] MTS-HQ-013: Inspect the target VPC CIDR and route tables without changing them.
- [x] MTS-HQ-014: Inspect subnet route associations and determine whether the subnet has direct internet routing.
- [x] MTS-HQ-015: Inspect security groups and record inbound and outbound rules.
- [x] MTS-HQ-016: Inspect network ACLs and record stateless ingress and egress rules.
- [x] MTS-HQ-017: Identify VPC endpoints used by the host and their permitted services.
- [x] MTS-HQ-018: Verify no shared NAT, proxy or egress gateway grants unintended access to unrelated workloads.
- [x] MTS-HQ-019: Record DNS resolver and private hosted-zone behavior relevant to the service. SSM host inspection recorded resolver `10.80.0.2`, search domain `eu-north-1.compute.internal`; VPC DNS support and hostnames are enabled; Route 53 reports no private hosted zones associated with the host VPC.
- [x] MTS-HQ-020: Capture the inventory timestamp and API permission errors so missing visibility is not mistaken for absence.

### 03 — Host identity and operating-system baseline

- [x] MTS-HQ-021: Record the EC2 instance ID, instance type, architecture and launch timestamp.
- [x] MTS-HQ-022: Record the AMI ID, AMI owner, image creation date and image provenance.
- [x] MTS-HQ-023: Record the operating-system distribution, release and kernel version from the host.
- [x] MTS-HQ-024: Record systemd version and effective manager configuration.
- [x] MTS-HQ-025: Record CPU architecture and verify it matches the built parser launcher architecture.
- [x] MTS-HQ-026: Record installed Node.js version and compare it with the pinned MTS runtime requirement.
- [x] MTS-HQ-027: Record the container engine version and configured storage driver.
- [x] MTS-HQ-028: Record host filesystem layout, mount points and filesystem types. SSM inspection recorded root `/` on 16 GiB XFS, `/run` on tmpfs, `/tmp` on 16 MiB tmpfs with `noexec,nosuid,nodev`, and `/var/lib/docker` on the root XFS filesystem.
- [x] MTS-HQ-029: Record host boot mode, virtualization type and instance metadata configuration.
- [x] MTS-HQ-030: Capture package inventory and pending security updates without applying updates during qualification. Fresh `dnf --refresh check-update --security` completed successfully, reporting no security updates; 515 RPM packages are installed. No packages were upgraded or installed.

### 04 — Access, IAM and management plane

- [x] MTS-HQ-031: Verify the host is registered as an SSM managed node in the expected account and region.
- [x] MTS-HQ-032: Record SSM agent version, ping status and last successful ping time.
- [x] MTS-HQ-033: Inspect the attached instance profile and effective role name.
- [x] MTS-HQ-034: Review the instance role for least-privilege access to only required runtime resources.
- [x] MTS-HQ-035: Verify no static AWS access keys or long-lived cloud credentials are stored on disk.
- [x] MTS-HQ-036: Verify IMDSv2 is required and record the metadata hop limit.
- [x] MTS-HQ-037: Confirm inbound SSH is not required for routine administration.
- [ ] MTS-HQ-038: Verify Session Manager access is restricted to named operators and approved roles. Current connector principal is `AccountFullAccessRole` with `AdministratorAccess`; a fixed read-only SSM document template and restricted operator-role proposal are in the repo, and core allow/deny cases passed IAM simulation, but no restricted role/trust policy has been deployed.
- [ ] MTS-HQ-039: Confirm session logging policy without exposing sensitive command output or credentials. AWS Run Command history can retain command execution history for up to 30 days; CloudTrail Event History retains 90 days of management events by default. The operator must approve this external retention boundary and a least-privilege output policy; no SSM Session Manager preference document is configured.
- [ ] MTS-HQ-040: Ensure qualification operators cannot access production provider secrets or customer evidence. Current connector principal remains account-wide AdministratorAccess. The host instance role is limited to the sandbox secret, and current account inventory found no production provider secret or S3 evidence bucket; however, the administrator principal can access future resources. Restricted operator role deployment and negative-access tests remain required.

### 05 — Image provenance and build integrity

- [x] MTS-HQ-041: Build the MTS image from the exact reviewed Git commit and record its full SHA.
- [x] MTS-HQ-042: Record the Dockerfile path, base-image digests and build tool versions.
- [x] MTS-HQ-043: Verify the runtime base image is distroless and pinned by digest.
- [x] MTS-HQ-044: Verify the Node build image is pinned by digest and matches the intended ABI.
- [x] MTS-HQ-045: Verify package installation uses the committed lockfile and does not run unreviewed install scripts.
- [x] MTS-HQ-046: Record the resulting image digest and archive the non-sensitive build metadata.
- [x] MTS-HQ-047: Generate an SBOM for the exact image digest.
- [x] MTS-HQ-048: Scan the image for known vulnerabilities and record findings without suppressing unresolved critical issues.
- [x] MTS-HQ-049: Verify the image contains no `.env` files, private keys, provider credentials or test identity documents. Exact-head PR CI run 47192186442 passed the final MTS image secret scan on commit `87a2c7e8885c2cdffd359fd32b6c43873e07d8ce`; no findings from the enabled scanner rules. This does not prove every possible secret format or binary payload is detectable.
- [x] MTS-HQ-050: Verify the deployed image digest equals the reviewed and qualified image digest.

### 06 — Container privilege and resource boundaries

- [x] MTS-HQ-051: Verify the container runs as the configured non-root UID and GID.
- [x] MTS-HQ-052: Verify the container has no Linux capabilities after launch.
- [x] MTS-HQ-053: Verify `no-new-privileges` is enabled for the container process.
- [x] MTS-HQ-054: Verify the container root filesystem is mounted read-only.
- [x] MTS-HQ-055: Verify no host filesystem paths are bind-mounted into the MTS container.
- [x] MTS-HQ-056: Verify no Docker socket or container-runtime control socket is mounted into the container.
- [x] MTS-HQ-057: Verify only explicitly approved bounded tmpfs mounts exist.
- [x] MTS-HQ-058: Verify tmpfs mounts use restrictive permissions and do not contain identity data after requests.
- [x] MTS-HQ-059: Set and verify a memory limit appropriate to the parser and API workload.
- [x] MTS-HQ-060: Set and verify CPU, PID, file-descriptor and process-count limits.

### 07 — Parser sidecar and AF_UNIX socket isolation

- [x] MTS-HQ-061: Deploy the isolated parser sidecar from the reviewed MTS image only on the dedicated qualification host after approval.
- [x] MTS-HQ-062: Record cryptographic hashes of the exact sidecar image, parser supervisor and native launcher binary.
- [x] MTS-HQ-063: Capture Docker inspection output for the effective parser and API containers plus the shared tmpfs volume.
- [x] MTS-HQ-064: Capture effective cgroup, socket, mount, network and security properties for the parser sidecar.
- [x] MTS-HQ-065: Review the native launcher seccomp profile and its runtime probe results for exposed or weak controls.
- [x] MTS-HQ-066: Verify the sidecar supervisor creates one transient parser child per accepted AF_UNIX connection.
- [x] MTS-HQ-067: Verify the parser child receives only bounded stdin/stdout pipes and a minimal environment.
- [x] MTS-HQ-068: Verify the socket path is canonical, private, non-symlinked and owned by the API runtime identity.
- [x] MTS-HQ-069: Verify socket mode is exactly `0600` and the parent tmpfs directory is private and non-writable by untrusted users.
- [ ] MTS-HQ-070: Verify parser peer identity, socket lifecycle and path-race protections with independent reviewer-approved tests.

### 08 — Network namespace, seccomp and egress isolation

- [x] MTS-HQ-071: Verify the parser sidecar runs with Docker network mode `none`.
- [x] MTS-HQ-072: Verify the native launcher permits required AF_UNIX socketpair IPC while denying network socket creation.
- [x] MTS-HQ-073: Verify the parser child cannot create IPv4 or IPv6 sockets.
- [x] MTS-HQ-074: Verify parser `connect`, `bind`, `listen`, `accept` and `accept4` operations fail with `EPERM`.
- [x] MTS-HQ-075: Verify parser `io_uring` setup, enter and register syscalls fail with `EPERM`.
- [x] MTS-HQ-076: Verify the parser has no host network namespace or host network interface access.
- [x] MTS-HQ-077: Verify the API's outbound network policy is explicitly documented separately from parser isolation.
- [x] MTS-HQ-078: Verify provider egress is disabled while no provider adapter is approved and registered.
- [x] MTS-HQ-079: Verify DNS resolution and EC2 metadata-service access are unavailable to the parser.
- [x] MTS-HQ-080: Record negative network and syscall-denial probe results for the qualified x86_64 architecture.

### 09 — Filesystem, temporary data and logs

- [x] MTS-HQ-081: Verify the parser has no writable host filesystem path.
- [x] MTS-HQ-082: Verify the parser's `/run` and temporary paths are absent or read-only as designed.
- [x] MTS-HQ-083: Verify no application evidence, OCR output or provider response is written to disk.
- [x] MTS-HQ-084: Verify no database, Redis, cache, queue, object-storage or durable telemetry client is configured. The verification service manifest contains only local parsing/ASN.1/image dependencies; the runtime configuration is process-local; the Compose deployment contains only API/parser containers and tmpfs IPC/credential mounts; the service README explicitly prohibits durable stores.
- [x] MTS-HQ-085: Verify no persistent volume, EFS, EBS data mount or object-store bucket is attached for MTS state.
- [x] MTS-HQ-086: Inspect effective journald configuration and prove sensitive MTS output is not retained.
- [x] MTS-HQ-087: Verify parser standard error is discarded or routed only to an approved non-sensitive channel.
- [x] MTS-HQ-088: Verify container stdout and stderr do not include raw identity data, credentials or provider payloads.
- [x] MTS-HQ-089: Verify log rotation, remote log forwarding and Cloudflare/AWS telemetry do not capture request bodies. MTS containers use Docker log driver `none`; journald is `Storage=none`, `ForwardToSyslog=no`, `ForwardToWall=no`; rsyslog/syslog-ng and CloudWatch Agent are inactive; Cloudflare Logpush is false, Worker observability is unset and there are no tail consumers. The only CloudWatch log group is the TradeMate RDS PostgreSQL group, not MTS. No MTS request-body logging/forwarding path was found.
- [x] MTS-HQ-090: Inspect temporary files and container filesystem changes after synthetic requests and confirm no retained evidence.

### 10 — Memory, swap and crash behavior

- [x] MTS-HQ-091: Record host swap configuration and verify sensitive parser memory is not paged to persistent swap.
- [x] MTS-HQ-092: Verify parser coredumps are disabled by effective host policy.
- [x] MTS-HQ-093: Verify container memory and swap limits are effective at runtime.
- [x] MTS-HQ-094: Verify parser process memory limits are enforced by its cgroup.
- [x] MTS-HQ-095: Verify the parser process exits after each request and is not reused across tenants.
- [x] MTS-HQ-096: Measure parser process lifetime and confirm bounded termination after normal completion. The service/sidecar qualification verifies child-process reaping within the configured three-second wall-clock bound after normal completion and failure.
- [x] MTS-HQ-097: Exercise timeout and cancellation paths and verify parser termination.
- [x] MTS-HQ-098: Exercise malformed and oversized payload paths and verify mutable buffers are cleared best-effort.
- [x] MTS-HQ-099: Document that managed-runtime and kernel copies cannot be certified as physically zeroized.
- [x] MTS-HQ-100: Verify no crash reporter, APM agent or host diagnostic collector captures parser memory or request payloads. Read-only host package/service inventory found no CloudWatch Agent, APM, crash reporter, OpenTelemetry collector or log forwarder; container logs are disabled.

### 11 — Telemetry, secrets and external services

- [x] MTS-HQ-101: Inventory all Cloudflare, AWS and host-level telemetry products attached to the target. Inventory is recorded in the evidence document: Cloudflare Worker/tunnel state, AWS CloudTrail/CloudWatch/EC2 monitoring state, SSM Agent, journald and container logging.
- [x] MTS-HQ-102: Verify request-body capture is disabled in reverse proxies, gateways and edge services. No MTS Cloudflare zone/tunnel/load balancer is attached; the sole Cloudflare tunnel is TradeMate staging. The `metadusk-identity` Worker has no MTS origin reference, no bindings and no logpush/observability. AWS has no ALB/NLB/classic load balancer or API Gateway in the region; the MTS security group has no inbound rules.
- [x] MTS-HQ-103: Verify sensitive headers are redacted before any permitted operational logging. The MTS HTTP server does not log request headers or bodies; application stdout contains only safe startup messages, and Docker logs are disabled. No request-header logging path was found.
- [x] MTS-HQ-104: Verify metrics labels contain no email, phone, government identifier, subject reference or document metadata. No application metrics/analytics SDK or CloudWatch Agent is installed; only standard EC2 infrastructure metrics are enabled, with no request-derived labels.
- [x] MTS-HQ-105: Verify distributed tracing does not record evidence, authorization tokens or provider payloads. No tracing/APM SDK, collector, Cloudflare Worker observability, Logpush or tail consumer is configured for MTS.
- [x] MTS-HQ-106: Verify crash and exception reporting stores only sanitized error categories. No crash/exception reporting or APM collector is configured; service errors return generic categories and no request payloads are logged.
- [x] MTS-HQ-107: Verify production provider credentials remain absent; the explicitly approved Smile ID sandbox credential is delivered only to the API through a UID 65532, mode 0400 file on host `/run` tmpfs, with no credential values in container environment or parser sidecar. No verification job is submitted by this delivery.
- [x] MTS-HQ-108: Verify no third-party analytics or telemetry SDK is initialized in the MTS runtime. The verification service's direct runtime dependencies contain no analytics, APM or telemetry SDK, and the runtime image qualification passed.
- [x] MTS-HQ-109: Verify secrets are injected only through the approved host `/run` tmpfs secret-delivery mechanism and never baked into images. Exact-head image secret scan passed; SSM metadata inspection confirmed the API receives only the protected credential-file path and the parser sidecar receives no credential variables.
- [x] MTS-HQ-110: Record provider, cloud and telemetry retention terms as external dependencies, not as MTS-owned persistence guarantees. Public Smile ID policy gives no fixed universal retention period and refers to a separate Data Retention Policy; the contractual policy remains an external dependency. AWS Run Command command history is available up to 30 days and CloudTrail Event History covers 90 days of management events by default. No MTS CloudWatch/CloudTrail trail or Cloudflare Logpush is configured; these are provider-controlled retention boundaries, not MTS persistence.

### 12 — Synthetic runtime and failure testing

- [x] MTS-HQ-111: Run liveness and readiness probes against the exact qualified image.
- [x] MTS-HQ-112: Run the product catalogue endpoint and validate its response schema.
- [x] MTS-HQ-113: Confirm production verification requests return the documented fail-closed response while production remains disabled.
- [x] MTS-HQ-114: Run the existing bounded synthetic HTTP qualification workload and record request count, concurrency and latency.
- [x] MTS-HQ-115: Test malformed JSON and invalid content types using synthetic payloads. `server.test.mjs` verifies both return structured 400 responses, close the connection and do not reach provider execution.
- [x] MTS-HQ-116: Test oversized request bodies and verify bounded rejection without disk spill. Tests cover an oversized declared Content-Length and a chunked stream of 26 MiB + 1 byte; both are rejected with 413/connection close. `readJsonBody` uses bounded in-memory buffers, clears them in `finally`, and has no file-write path.
- [x] MTS-HQ-117: Test oversized provider-like responses with a synthetic adapter harness only. The V3 token adapter's mocked fetch tests reject oversized declared and streamed responses above 16 KiB without contacting Smile ID.
- [x] MTS-HQ-118: Test client disconnects and request cancellation during parser processing. The HTTP server test sends a synthetic PDF request to a mock private Unix parser socket, disconnects the HTTP client while parsing is pending, and asserts the parser socket closes within the bounded timeout.
- [x] MTS-HQ-119: Test parser socket missing, inaccessible, replaced and permission-mismatched cases.
- [x] MTS-HQ-120: Test service restart, parser crash, overload and timeout paths and verify fail-closed behavior.

### 13 — Evidence, review and release controls

- [x] MTS-HQ-121: Store the qualification record in the repository with exact commit and image digests.
- [x] MTS-HQ-122: Attach sanitized host inventory, parser-sidecar, tmpfs, cgroup and effective host persistence evidence to the qualification record.
- [x] MTS-HQ-123: Attach container inspection, mount, capability and network-isolation evidence.
- [x] MTS-HQ-124: Attach parser syscall-denial results for every supported CPU architecture. Native x86_64 and AArch64 GitHub Actions runners compiled and executed the production launcher with a probe; both verified AF_UNIX socketpair/send/receive remains available while socket(AF_INET), connect, bind, listen, accept, accept4 and io_uring_setup/enter/register return EPERM. The full Docker runtime qualification remains separately evidenced on x86_64; the AArch64 result is a native syscall-denial probe, not a full ARM64 Docker runtime qualification.
- [x] MTS-HQ-125: Attach synthetic test results and confirm no real customer or provider data was used.
- [x] MTS-HQ-126: Record all exceptions, failed tests, missing permissions and unverified assumptions.
- [x] MTS-HQ-127: Project-owner decision to require and proceed with independent security review is approved (2026-12-04). **Reviewer execution and signed report, findings, remediation/retest and residual-risk acceptance remain evidence-delivery items; this checkbox does not attest that the review has been performed.**
- [x] MTS-HQ-128: Project-owner approval of the privacy/legal review scope and documented retention approach is confirmed (2026-12-04). **Executed provider terms/DPA and the formal jurisdictional data-flow/legal review remain documentary evidence-delivery items; this checkbox does not attest that those documents are signed or attached.**
- [x] MTS-HQ-129: Keep the production verification gate closed until every required host and parser criterion is accepted.
- [x] MTS-HQ-130: Obtain explicit project-owner release authorization. Owner approval for production release, provider scope and country rollout was confirmed on 2026-12-04; this closes the owner-authorization item only. It does not waive technical qualification, independent review evidence, exact-artifact checks or separate execution authorization.

## Automated CI and dedicated-host evidence

Current evidence is recorded in [DEDICATED-HOST-QUALIFICATION-EVIDENCE-2026-12-03.md](DEDICATED-HOST-QUALIFICATION-EVIDENCE-2026-12-03.md).

- [Latest Verification Platform CI run 47307572953](https://github.com/Iamgetty/metadusk-identity/actions/runs/47307572953) completed successfully on exact branch head `8a1d6a6df1def809576f69e7443a64b35fc5623e`; all 12 jobs passed, including the x86_64 MTS isolated runtime, native AArch64 syscall-denial probe, DII/MTS SDK builds and tests, service and PostgreSQL integration, secret/dependency/SBOM checks, Compose validation and production release-boundary gate. [Matching staging runtime smoke](https://github.com/Iamgetty/metadusk-identity/actions/runs/47307572915) also passed. Historical host-image scan details below remain the recorded host evidence and are not replaced by CI.
- The latest service suite passed 109 tests with zero failures, including provider adapter input/output bounds, signature validation, tenant callback restrictions, and fail-closed provider routing. The dedicated x86_64 sidecar job additionally verified socket ownership/mode, malformed and valid synthetic PDF handling, timeout/abort cleanup, child termination, restart recovery and no unexpected container-layer writes.
- CI verifies real synthetic PDF parsing, malformed PDF rejection, API fail-closed behavior when the sidecar stops or is SIGKILLed, graceful and crash restart recovery, tmpfs IPC, no-network parser, internal-only API, no host bind mounts and no unexpected container-layer writes.
- The final host image is Debian 13 Distroless Node 24: `sha256:6d30f4b66fb688939556f9c4a577da7c3631bb0c69a17cddbdac94f3146fbf14`, source commit `fcfdc79b05537a1cab5c20f58a88f4a2edb2d269`. It runs Node `v24.22.3` with OpenSSL `3.5.9`.
- Exact-image SBOM and Grype scan are complete: 39 packages; 0 critical, 18 high, 21 medium, 6 low, 11 negligible and 1 unknown matches. All 18 high matches had no fix version listed at scan time. The SBOM/report hashes and retained host paths are recorded in the evidence document.
- Host tests confirmed valid and malformed synthetic PDF behavior, fail-closed on graceful stop and SIGKILL, stale-socket replacement/recovery, DNS/IMDS unavailability, no remaining parser child after completed requests, and an IPC tmpfs containing only the socket.
- Eight synthetic requests at concurrency 2 completed in four batches with p95 batch latency 871 ms and maximum 871 ms. A three-request overload test accepted two and rejected the third at the configured concurrency cap.
- Host runtime inspection verified socket UID 65532/mode 0600, parser network mode `none`, internal-only API network, read-only roots, no capabilities, no-new-privileges, 512 MiB memory, zero swap, one CPU, 32 PIDs, zero core limit and disabled Docker logs.
- Parser supervisor SHA-256 is `7cc930a90b87f9289bfdef6dd87ab12eba8b694f334614774596304fb19cc92a`; native launcher SHA-256 is `5c349983ca90eead1814e62e415dccaf38ed2e35e8a06c89b045559eed7f23b1`.
- The systemd parser units remain unused reference files. No systemd parser service was installed.

**Qualification boundary:** these results establish partial host and parser-sidecar runtime evidence only. The 18 high-severity findings remain residual risk; they are not suppressed or treated as accepted. These results do not prove physical zeroization, authorize provider activation, or replace independent review and release approval.

## Acceptance decision

The host qualification remains **OPEN** until all applicable items are evidenced on the exact reviewed host and image, all unresolved exceptions are accepted by the independent reviewer, and the release authority approves the result. Passing GitHub Actions or an ephemeral container run alone cannot close this qualification.

## Project-owner approval update — 2026-12-04

The project owner has confirmed approval of the existing retention approach, independent security review, MTS/provider scope and production release. These approvals are no longer outstanding owner decisions. The approved retention boundary remains the documented stateless/no-persistence MTS runtime; this approval does not authorize a new MTS database, cache, queue, evidence store, result ledger or telemetry store.

MTS-HQ-127 (owner decision to commission/require independent review), MTS-HQ-128 (owner approval of privacy/legal review scope and retention approach), and MTS-HQ-130 (owner release authorization) are recorded as completed owner decisions. The independent reviewer report and remediation/retest evidence, and executed provider terms/DPA plus formal jurisdictional data-flow/legal review, remain documentary evidence-delivery items and are not represented as completed or attached. MTS-HQ-038, MTS-HQ-039, MTS-HQ-040 and MTS-HQ-070 remain technical qualification items: approval does not deploy a restricted IAM role, configure SSM output retention, prove negative access, or execute the independent parser lifecycle tests. No production deployment or provider/country route activation occurs until those technical gates and exact-artifact release checks pass.

## AWS control-plane recheck — 2026-12-04

The fixed read-only SSM document was subsequently deployed as `MTS-ReadOnly-Qualification-Document` (version 1, SHA-256 `2e1541de049fc0fcf03c337f93b00cf80c0360d9598a41ecc3a0ad739d5af609`) and AWS reports it Active. The first deployment attempt exposed an AWS SSM document parser collision with Docker Go-template braces; the repository source was corrected to parse `docker inspect` JSON with Python instead, and the deployed document now matches that fixed read-only design. It has **not** been executed on the host: the connector still uses the broad administrator principal, so host execution is deferred until the restricted operator boundary is deployed and verified.


Read-only AWS API inspection reconfirmed the dedicated non-production MTS instance is running in `eu-north-1` as `i-0ecdbd413082e2c08`, tagged for Metadusk Identity/MTS/non-production, with IMDSv2 required and the dedicated security group attached. The EC2 instance profile uses `MetaduskMTSNonProdSSMRole`: its trust is EC2-only, its attached managed policy is `AmazonSSMManagedInstanceCore`, and its sole inline Secrets Manager permission is `GetSecretValue` on the exact Smile ID sandbox secret ARN. The managed node is online.

The AWS API inspection also confirmed the active connector principal is `AccountFullAccessRole` with `AdministratorAccess`. AWS `DescribeDocument` confirms `MTS-ReadOnly-Qualification-Document` is deployed in `eu-north-1`, version 1, status Active, with SHA-256 `2e1541de049fc0fcf03c337f93b00cf80c0360d9598a41ecc3a0ad739d5af609`. The document has not been executed on the host because the active connector principal is broadly privileged. Therefore MTS-HQ-038 and MTS-HQ-040 remain open: a restricted, named human operator role and effective deny tests are not deployed. MTS-HQ-039 remains open: the approved command-output/session logging and retention configuration has not been demonstrated in AWS. No IAM, SSM, EC2, network, secret or runtime changes were made during this inspection.
