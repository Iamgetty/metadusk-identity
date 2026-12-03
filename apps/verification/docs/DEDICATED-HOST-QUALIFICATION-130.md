# MTS Dedicated Non-Production Host Qualification — 130 Items

**Status: BLOCKED — no dedicated MTS host has been identified or authorized.**  
**Scope: MTS customer-installed runtime only.** This qualification does not introduce or require an MTS-owned database, durable cache, queue, object storage, evidence store, identity store or telemetry store. DII PostgreSQL backup/restore qualification remains separate.

## Current discovery baseline

- The only EC2 instance visible in the inspected AWS region `eu-north-1` is `trademate-staging-backend`; it is not an MTS target and must not be used for parser tests.
- AWS Organizations explicitly denies EC2 and Systems Manager inventory operations in other inspected regions. This means MTS host presence elsewhere is **unknown**, not absent.
- The Cloudflare account contains a `metadusk-identity` Worker with one fetch handler, no bindings, no scheduled triggers and Logpush disabled. This does not prove that an MTS container or parser host is deployed there.
- The repository contains an MTS Dockerfile, parser systemd reference units and a synthetic container qualification script. Reference files are not evidence of an installed or qualified host.
- No host provisioning, service installation, deployment, provider activation or production change is authorized by this document.

## Execution rules

- Run host checks only on a dedicated, approved, non-production MTS host; never use the shared TradeMate host.
- Use synthetic payloads only. Do not submit real identity documents, biometrics, customer records or provider credentials.
- Do not create infrastructure or incur new cloud spend without explicit approval.
- Keep production verification disabled until independent review and release approval.
- A CI container smoke test is useful source/build evidence but does not replace host, kernel, systemd, journald, swap, crash-dump or external telemetry qualification.

## Qualification checklist

### 01 — Target and authorization

- [ ] MTS-HQ-001: Identify the exact AWS account, region, VPC, subnet and non-production environment approved for MTS qualification.
- [ ] MTS-HQ-002: Obtain the exact MTS host or instance identifier from the service owner; do not infer it from a DII or TradeMate resource.
- [ ] MTS-HQ-003: Confirm in writing that the target is dedicated to MTS qualification and is not shared with TradeMate or customer workloads.
- [ ] MTS-HQ-004: Record the target hostname, private address, instance ID and environment label in the evidence register.
- [ ] MTS-HQ-005: Confirm the host contains synthetic-only data and no production identity evidence, biometrics or provider credentials.
- [ ] MTS-HQ-006: Confirm the qualification window and operational owner for the host.
- [ ] MTS-HQ-007: Confirm the test scope excludes production traffic, real provider jobs and live country routes.
- [ ] MTS-HQ-008: Confirm the target can be inspected without changing production infrastructure or incurring unapproved spend.
- [ ] MTS-HQ-009: Record explicit approval boundaries for host commands, service restarts, container replacement and log inspection.
- [ ] MTS-HQ-010: Reject the target if ownership, environment, isolation or authorization cannot be independently established.

### 02 — AWS account and network inventory

- [ ] MTS-HQ-011: Record the AWS caller identity and account ID used for the qualification.
- [ ] MTS-HQ-012: Verify the target region is enabled and record its availability zones.
- [ ] MTS-HQ-013: Inspect the target VPC CIDR and route tables without changing them.
- [ ] MTS-HQ-014: Inspect subnet route associations and determine whether the subnet has direct internet routing.
- [ ] MTS-HQ-015: Inspect security groups and record inbound and outbound rules.
- [ ] MTS-HQ-016: Inspect network ACLs and record stateless ingress and egress rules.
- [ ] MTS-HQ-017: Identify VPC endpoints used by the host and their permitted services.
- [ ] MTS-HQ-018: Verify no shared NAT, proxy or egress gateway grants unintended access to unrelated workloads.
- [ ] MTS-HQ-019: Record DNS resolver and private hosted-zone behavior relevant to the service.
- [ ] MTS-HQ-020: Capture the inventory timestamp and API permission errors so missing visibility is not mistaken for absence.

### 03 — Host identity and operating-system baseline

- [ ] MTS-HQ-021: Record the EC2 instance ID, instance type, architecture and launch timestamp.
- [ ] MTS-HQ-022: Record the AMI ID, AMI owner, image creation date and image provenance.
- [ ] MTS-HQ-023: Record the operating-system distribution, release and kernel version from the host.
- [ ] MTS-HQ-024: Record systemd version and effective manager configuration.
- [ ] MTS-HQ-025: Record CPU architecture and verify it matches the built parser launcher architecture.
- [ ] MTS-HQ-026: Record installed Node.js version and compare it with the pinned MTS runtime requirement.
- [ ] MTS-HQ-027: Record the container engine version and configured storage driver.
- [ ] MTS-HQ-028: Record host filesystem layout, mount points and filesystem types.
- [ ] MTS-HQ-029: Record host boot mode, virtualization type and instance metadata configuration.
- [ ] MTS-HQ-030: Capture package inventory and pending security updates without applying updates during qualification.

### 04 — Access, IAM and management plane

- [ ] MTS-HQ-031: Verify the host is registered as an SSM managed node in the expected account and region.
- [ ] MTS-HQ-032: Record SSM agent version, ping status and last successful ping time.
- [ ] MTS-HQ-033: Inspect the attached instance profile and effective role name.
- [ ] MTS-HQ-034: Review the instance role for least-privilege access to only required runtime resources.
- [ ] MTS-HQ-035: Verify no static AWS access keys or long-lived cloud credentials are stored on disk.
- [ ] MTS-HQ-036: Verify IMDSv2 is required and record the metadata hop limit.
- [ ] MTS-HQ-037: Confirm inbound SSH is not required for routine administration.
- [ ] MTS-HQ-038: Verify Session Manager access is restricted to named operators and approved roles.
- [ ] MTS-HQ-039: Confirm session logging policy without exposing sensitive command output or credentials.
- [ ] MTS-HQ-040: Ensure qualification operators cannot access production provider secrets or customer evidence.

### 05 — Image provenance and build integrity

- [ ] MTS-HQ-041: Build the MTS image from the exact reviewed Git commit and record its full SHA.
- [ ] MTS-HQ-042: Record the Dockerfile path, base-image digests and build tool versions.
- [ ] MTS-HQ-043: Verify the runtime base image is distroless and pinned by digest.
- [ ] MTS-HQ-044: Verify the Node build image is pinned by digest and matches the intended ABI.
- [ ] MTS-HQ-045: Verify package installation uses the committed lockfile and does not run unreviewed install scripts.
- [ ] MTS-HQ-046: Record the resulting image digest and archive the non-sensitive build metadata.
- [ ] MTS-HQ-047: Generate an SBOM for the exact image digest.
- [ ] MTS-HQ-048: Scan the image for known vulnerabilities and record findings without suppressing unresolved critical issues.
- [ ] MTS-HQ-049: Verify the image contains no `.env` files, private keys, provider credentials or test identity documents.
- [ ] MTS-HQ-050: Verify the deployed image digest equals the reviewed and qualified image digest.

### 06 — Container privilege and resource boundaries

- [ ] MTS-HQ-051: Verify the container runs as the configured non-root UID and GID.
- [ ] MTS-HQ-052: Verify the container has no Linux capabilities after launch.
- [ ] MTS-HQ-053: Verify `no-new-privileges` is enabled for the container process.
- [ ] MTS-HQ-054: Verify the container root filesystem is mounted read-only.
- [ ] MTS-HQ-055: Verify no host filesystem paths are bind-mounted into the MTS container.
- [ ] MTS-HQ-056: Verify no Docker socket or container-runtime control socket is mounted into the container.
- [ ] MTS-HQ-057: Verify only explicitly approved bounded tmpfs mounts exist.
- [ ] MTS-HQ-058: Verify tmpfs mounts use restrictive permissions and do not contain identity data after requests.
- [ ] MTS-HQ-059: Set and verify a memory limit appropriate to the parser and API workload.
- [ ] MTS-HQ-060: Set and verify CPU, PID, file-descriptor and process-count limits.

### 07 — Parser socket and systemd isolation

- [ ] MTS-HQ-061: Install the reference parser socket and service units only on the dedicated qualification host after approval.
- [ ] MTS-HQ-062: Record cryptographic hashes of the exact installed socket unit, service template and launcher binary.
- [ ] MTS-HQ-063: Capture `systemctl cat` output for the effective parser socket and service units.
- [ ] MTS-HQ-064: Capture `systemctl show` output for all security-relevant effective unit properties.
- [ ] MTS-HQ-065: Run `systemd-analyze security` and review every exposed or weakly sandboxed control.
- [ ] MTS-HQ-066: Verify `Accept=yes` creates one transient parser service instance per accepted connection.
- [ ] MTS-HQ-067: Verify the parser receives only the expected connected AF_UNIX socket descriptor.
- [ ] MTS-HQ-068: Verify the socket path is canonical, private, non-symlinked and owned by the expected API identity.
- [ ] MTS-HQ-069: Verify socket mode is exactly `0600` and the parent directory cannot be modified by untrusted users.
- [ ] MTS-HQ-070: Verify parser peer identity, socket lifecycle and path-race protections with independent reviewer-approved tests.

### 08 — Network isolation and egress

- [ ] MTS-HQ-071: Verify the parser service runs in a private network namespace.
- [ ] MTS-HQ-072: Verify parser address-family restrictions permit only the required AF_UNIX IPC.
- [ ] MTS-HQ-073: Verify the parser cannot create IPv4 or IPv6 sockets.
- [ ] MTS-HQ-074: Verify parser `connect`, `bind`, `listen`, `accept` and `accept4` operations fail closed.
- [ ] MTS-HQ-075: Verify the parser cannot use `io_uring` networking or asynchronous syscall paths.
- [ ] MTS-HQ-076: Verify the parser cannot access host network interfaces or host network namespaces.
- [ ] MTS-HQ-077: Verify the API's outbound network policy is explicitly documented separately from parser isolation.
- [ ] MTS-HQ-078: Verify provider egress is disabled while no provider adapter is approved and registered.
- [ ] MTS-HQ-079: Verify DNS resolution and metadata-service access are unavailable to the parser.
- [ ] MTS-HQ-080: Record negative network tests, syscall traces and their architecture-specific results.

### 09 — Filesystem, temporary data and logs

- [ ] MTS-HQ-081: Verify the parser has no writable host filesystem path.
- [ ] MTS-HQ-082: Verify the parser's `/run` and temporary paths are absent or read-only as designed.
- [ ] MTS-HQ-083: Verify no application evidence, OCR output or provider response is written to disk.
- [ ] MTS-HQ-084: Verify no database, Redis, cache, queue, object-storage or durable telemetry client is configured.
- [ ] MTS-HQ-085: Verify no persistent volume, EFS, EBS data mount or object-store bucket is attached for MTS state.
- [ ] MTS-HQ-086: Inspect effective journald configuration and prove sensitive MTS output is not retained.
- [ ] MTS-HQ-087: Verify parser standard error is discarded or routed only to an approved non-sensitive channel.
- [ ] MTS-HQ-088: Verify container stdout and stderr do not include raw identity data, credentials or provider payloads.
- [ ] MTS-HQ-089: Verify log rotation, remote log forwarding and Cloudflare/AWS telemetry do not capture request bodies.
- [ ] MTS-HQ-090: Inspect temporary files and container filesystem changes after synthetic requests and confirm no retained evidence.

### 10 — Memory, swap and crash behavior

- [ ] MTS-HQ-091: Record host swap configuration and verify sensitive parser memory is not paged to persistent swap.
- [ ] MTS-HQ-092: Verify parser coredumps are disabled by effective host policy.
- [ ] MTS-HQ-093: Verify container memory and swap limits are effective at runtime.
- [ ] MTS-HQ-094: Verify parser process memory limits are enforced by its cgroup.
- [ ] MTS-HQ-095: Verify the parser process exits after each request and is not reused across tenants.
- [ ] MTS-HQ-096: Measure parser process lifetime and confirm bounded termination after normal completion.
- [ ] MTS-HQ-097: Exercise timeout and cancellation paths and verify parser termination.
- [ ] MTS-HQ-098: Exercise malformed and oversized payload paths and verify mutable buffers are cleared best-effort.
- [ ] MTS-HQ-099: Document that managed-runtime and kernel copies cannot be certified as physically zeroized.
- [ ] MTS-HQ-100: Verify no crash reporter, APM agent or host diagnostic collector captures parser memory or request payloads.

### 11 — Telemetry, secrets and external services

- [ ] MTS-HQ-101: Inventory all Cloudflare, AWS and host-level telemetry products attached to the target.
- [ ] MTS-HQ-102: Verify request-body capture is disabled in reverse proxies, gateways and edge services.
- [ ] MTS-HQ-103: Verify sensitive headers are redacted before any permitted operational logging.
- [ ] MTS-HQ-104: Verify metrics labels contain no email, phone, government identifier, subject reference or document metadata.
- [ ] MTS-HQ-105: Verify distributed tracing does not record evidence, authorization tokens or provider payloads.
- [ ] MTS-HQ-106: Verify crash and exception reporting stores only sanitized error categories.
- [ ] MTS-HQ-107: Verify provider credentials are absent from the host until an approved provider integration is explicitly authorized.
- [ ] MTS-HQ-108: Verify no third-party analytics or telemetry SDK is initialized in the MTS runtime.
- [ ] MTS-HQ-109: Verify secrets are injected only through an approved secret-delivery mechanism and never baked into images.
- [ ] MTS-HQ-110: Record provider, cloud and telemetry retention terms as external dependencies, not as MTS-owned persistence guarantees.

### 12 — Synthetic runtime and failure testing

- [ ] MTS-HQ-111: Run liveness and readiness probes against the exact qualified image.
- [ ] MTS-HQ-112: Run the product catalogue endpoint and validate its response schema.
- [ ] MTS-HQ-113: Confirm production verification requests return the documented fail-closed response while production remains disabled.
- [ ] MTS-HQ-114: Run the existing bounded synthetic HTTP qualification workload and record request count, concurrency and latency.
- [ ] MTS-HQ-115: Test malformed JSON and invalid content types using synthetic payloads.
- [ ] MTS-HQ-116: Test oversized request bodies and verify bounded rejection without disk spill.
- [ ] MTS-HQ-117: Test oversized provider-like responses with a synthetic adapter harness only.
- [ ] MTS-HQ-118: Test client disconnects and request cancellation during parser processing.
- [ ] MTS-HQ-119: Test parser socket missing, inaccessible, replaced and permission-mismatched cases.
- [ ] MTS-HQ-120: Test service restart, parser crash, overload and timeout paths and verify fail-closed behavior.

### 13 — Evidence, review and release controls

- [ ] MTS-HQ-121: Store the qualification record in the repository with exact commit and image digests.
- [ ] MTS-HQ-122: Attach sanitized host inventory and effective systemd evidence to the qualification record.
- [ ] MTS-HQ-123: Attach container inspection, mount, capability and network-isolation evidence.
- [ ] MTS-HQ-124: Attach parser syscall-denial results for every supported CPU architecture.
- [ ] MTS-HQ-125: Attach synthetic test results and confirm no real customer or provider data was used.
- [ ] MTS-HQ-126: Record all exceptions, failed tests, missing permissions and unverified assumptions.
- [ ] MTS-HQ-127: Require an independent security reviewer to inspect the host and parser evidence.
- [ ] MTS-HQ-128: Require privacy and legal review of any remaining logging, crash, swap or provider-retention exposure.
- [ ] MTS-HQ-129: Keep the production verification gate closed until every required host and parser criterion is accepted.
- [ ] MTS-HQ-130: Require explicit release approval before any provider activation, country enablement or production deployment.

## Automated CI evidence — container-level only

The following evidence was recorded on **2026-12-03** for commit `b6113ca8a96f7d98bfe4f8030c8ca768922fb2c7`:

- [Verification Platform CI run 47112807860](https://github.com/Iamgetty/metadusk-identity/actions/runs/47112807860) completed successfully, including the MTS production-image isolated runtime qualification and the production release-boundary check.
- The production MTS Docker image built successfully. The corrected Debian package-version guard read the installed `libssl3` version without the previous malformed-version warning.
- Runtime inspection confirmed UID/GID `65532:65532`, read-only root filesystem, all Linux capabilities dropped, `no-new-privileges`, no host mounts, an internal-only container network and bounded `/tmp` tmpfs.
- The synthetic harness completed 256 requests at concurrency 16; p95 was 34 ms and maximum latency was 66 ms.
- The production verification POST returned HTTP 503 as required while the release gate remains closed.
- An outbound HTTPS attempt from the MTS container failed as expected, and `docker diff` reported no container-layer filesystem changes after the test.
- No provider, customer identity, document, biometric or persistent operational data was used.

**Qualification boundary:** this is ephemeral GitHub-hosted container evidence, not evidence from a dedicated AWS host. It does not close any of the 130 host-specific checklist items, prove the effective systemd parser service, qualify the host kernel, journald, swap, crash dumps or external telemetry, or authorize production verification.

## Acceptance decision

The host qualification remains **OPEN** until all applicable items are evidenced on the exact reviewed host and image, all unresolved exceptions are accepted by the independent reviewer, and the release authority approves the result. Passing GitHub Actions or an ephemeral container run alone cannot close this qualification.
