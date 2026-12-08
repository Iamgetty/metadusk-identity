# MTS Dedicated Host Qualification Evidence — 2026-12-03

**Status: PARTIAL — the dedicated non-production host and isolated parser sidecar passed synthetic runtime qualification; exact-image SBOM/vulnerability review, telemetry review, additional negative tests and independent acceptance remain open.**

## Scope and approval boundary

- Target: dedicated MTS non-production EC2 host only. It is not the TradeMate staging host and is not shared with customer workloads.
- Tests used synthetic HTTP traffic and a synthetic PDF fixture only. No real identity documents, biometrics, provider jobs, customer records or production secrets were used.
- Host provisioning and the parser-sidecar implementation/qualification were explicitly approved. The reference systemd parser units remain unused; the production path is the isolated Docker sidecar described below. Provider activation, country activation, production traffic, merge and production deployment remain unauthorized.
- This record does not claim physical zeroization. It records best-effort process/container isolation and host persistence controls.
- The EC2 instance is `t3.small` (2 vCPU, 2 GiB), not `t3.medium`. Qualification results apply only to this smaller host class.

## Host identity and AWS baseline

| Field | Observed value |
|---|---|
| AWS account | `661406600284` |
| Region / AZ | `eu-north-1` / `eu-north-1a` |
| Instance | `i-0ecdbd413082e2c08` |
| Instance type / architecture | `t3.small` / `x86_64` |
| Launch time | `2026-12-03 13:43:13 UTC` |
| AMI | `ami-07fc49651f62c2488` |
| AMI provenance | Amazon-owned AL2023 AMI, created 2026-11-27, HVM, UEFI-preferred |
| OS / kernel | Amazon Linux 2023; `6.18.62-127.181.amzn2023.x86_64` |
| systemd | `252.23-15.amzn2023` |
| Docker | Client `25.0.14`, server `25.0.18`, overlay2, cgroup v2 |
| Host memory / swap | 2 GiB class / no swap configured |
| Root filesystem | 16 GiB XFS |
| Root EBS volume | 16 GiB gp3, encrypted with customer-account KMS key |
| Private address | `10.80.1.64` |
| VPC / CIDR | `vpc-07d8cf9f4f9a6ea1f` / `10.80.0.0/16` |
| Subnet | `subnet-00cd6eedd1ae2dcbe` / `10.80.1.0/24` |
| Route table | `rtb-01a9f024579c3c363`, local route plus Internet Gateway default route |
| Security group | `sg-0cd149c7d254fdb7f`; no inbound rules; outbound TCP 443 only |
| Network ACL | Default ACL; allow-all rules remain. Security-group ingress is empty and is the effective stateful filter. |
| Instance profile | `MetaduskMTSNonProdSSMProfile` |
| IAM role | `MetaduskMTSNonProdSSMRole`; attached SSM managed policy only, no inline role policies observed |
| SSM agent | `3.3.5828.0`, latest at check time, PingStatus Online |
| SSH | No EC2 key pair; `sshd` disabled; root and ec2-user authorized_keys files are zero bytes |
| IMDS | IMDSv2 required; hop limit 2; metadata tags disabled |

The subnet has direct Internet Gateway routing because no NAT gateway or VPC endpoints were present in the inspected inventory. Host management and package/image retrieval use outbound HTTPS. The parser sidecar uses Docker network mode `none`; the API uses a separate internal-only Docker network. Neither container publishes a host port. No inbound public listener is exposed by the security group.

Cross-region AWS Organizations/SCP inventory permissions were not available in earlier discovery; this record certifies only the inspected `eu-north-1` resources, not resources in other regions.

## Host persistence and crash controls

- `/tmp` is a 16 MiB tmpfs with `noexec,nosuid,nodev`.
- No host swap is configured.
- Effective journald drop-in: `Storage=none`, forwarding disabled.
- Effective coredump configuration: `Storage=none`, `ProcessSizeMax=0`, `ExternalSizeMax=0`, `JournalSizeMax=0`.
- systemd manager default core limit is zero; `fs.suid_dumpable=0`; `kernel.core_pattern=|/bin/false`.
- `systemd-coredump.socket` and its service template are masked.
- The MTS container uses Docker `--log-driver none` and `--ulimit core=0:0`.
- The host auto-stop timer is enabled for a bounded 22-hour run. This timer is not a hard AWS billing cap; AWS charges for attached storage and any allocated public IPv4 while applicable.

No static AWS credentials, `.env` files, private-key files or provider credential files were found in the inspected `/root`, `/home` and `/opt` locations. The host's `.aws` credential directories are absent. The container environment contains configuration keys only; no provider credential variables were present.

## Reviewed source and image

- Repository: `Iamgetty/metadusk-identity`
- Branch: `implementation/complete-five-batch-launch`
- Exact source commit built on host: `fcfdc79b05537a1cab5c20f58a88f4a2edb2d269`
- Dockerfile: `apps/verification/Dockerfile`
- Build uses digest-pinned Node 24.22.3 Bookworm and Distroless Node 24 Debian 13 base images.
- The build stage copies the CA bundle from the pinned Distroless base and switches Debian package mirrors to HTTPS. This lets the image build on the host without opening outbound HTTP.
- Host-built image ID: `sha256:6d30f4b66fb688939556f9c4a577da7c3631bb0c69a17cddbdac94f3146fbf14`
- Image size: 411,805,939 bytes.
- Runtime Node: `v24.22.3`; runtime OpenSSL: `3.5.9`.
- Runtime base: `gcr.io/distroless/nodejs24-debian13:nonroot@sha256:8beef58914f2d015cc01f24e8b004761363b7613163049cb7b751eb475cfe5a7`.
- Parser supervisor: SHA-256 `7cc930a90b87f9289bfdef6dd87ab12eba8b694f334614774596304fb19cc92a`.
- Parser launcher: x86-64 statically linked ELF; SHA-256 `5c349983ca90eead1814e62e415dccaf38ed2e35e8a06c89b045559eed7f23b1`.

The host image was built from the exact reviewed source commit and committed Dockerfile, with a clean checkout after the build. The CI runner independently built the same source commit; its BuildKit image config digest differed from the host Docker image ID. No claim of byte-for-byte reproducibility between those two builders is made. No image was pushed to a registry.

## Actual host API and parser-sidecar configuration

The dedicated host now runs two containers built from the exact image above:

| Control | API container | Parser sidecar |
|---|---|---|
| Container | `mts-production-qualification` | `mts-parser-sidecar` |
| UID/GID | `65532:65532` | `65532:65532` |
| Network | Internal-only Docker network | `network_mode: none` |
| Root filesystem | Read-only | Read-only |
| Capabilities | All dropped | All dropped |
| `no-new-privileges` | Enabled | Enabled |
| Memory / memory+swap | 512 MiB / 512 MiB | 512 MiB / 512 MiB |
| Effective swap cgroup | `memory.swap.max=0` | `memory.swap.max=0` |
| CPU | 1 CPU (`cpu.max=100000 100000`) | 1 CPU (`cpu.max=100000 100000`) |
| PID limit | 32 | 32 |
| Core dumps | Disabled | Disabled |
| Docker logging | `none` | `none` |
| Writable temporary space | 16 MiB `/tmp` tmpfs, `noexec,nosuid,nodev` | 16 MiB `/tmp` tmpfs, `noexec,nosuid,nodev` |

The only shared mount is the Docker local volume `mts-parser-ipc-debian13-test`, configured as a 16 MiB tmpfs with UID/GID `65532:65532` and mode `0700`. The filesystem was checked **inside both container mount namespaces**: filesystem magic `0x01021994`, mountinfo type `tmpfs`, 16 MiB maximum. The host-side Docker volume directory itself is not a valid way to identify the container mount type.

The sidecar creates `/run/metadusk-evidence-parser/parser.sock` with owner UID 65532 and mode `0600`. The parent directory is UID 65532, mode `0700`, private and non-symlinked. No host filesystem bind mount or Docker socket is present. Docker inspection shows one volume mount and no bind mounts in either container.

The API's network is internal-only (`Internal=true`) and could not reach the public Internet. The parser container has no network namespace interfaces (`NetworkMode=none`). The manual host-run parser container disables the image's API-only default Docker healthcheck; its socket health is verified externally through SSM. The supported Compose file defines a dedicated parser socket healthcheck and a separate API HTTP healthcheck. The parser's effective cgroup values were read from inside the running sidecar: memory max 536,870,912 bytes, memory swap max 0, CPU max 100000/100000, PIDs max 32, core limit 0. The parser's `/tmp` was empty after testing; the shared IPC volume contained only the live socket. Container-layer diff contained only Docker's expected mountpoint directory metadata, with no other writes. A final runtime-image path scan found no `.env`, private-key or PEM paths. This is a path scan, not a complete content-level secret scan; full image secret-content review remains open. A content-level image scan is now passing in CI. The workflow exports the exact built runtime image as an archive and runs digest-pinned Trivy 0.69.3 with the `secret` scanner only, scanner networking disabled, no Docker socket, and a read-only archive mount. The scanner's built-in rules and default path exclusions apply; a clean result is evidence from those rules, not proof that every possible secret format or binary payload is absent. The first attempt failed because the non-root scanner UID could not traverse the root-owned archive path; after correcting ephemeral directory/archive permissions, the next attempt exhausted its 64 MiB scanner `/tmp` while unpacking the image. Increasing scanner scratch space to 512 MiB resolved both execution issues. Exact-head CI run [47175788006](https://github.com/Iamgetty/metadusk-identity/actions/runs/47175788006) passed and logged: `Trivy reported no findings from its enabled secret rules in the scanned image layers.` This closes the CI execution item for the enabled Trivy rules; it does not prove that every possible secret format or binary payload is absent.

## Actual host parser-sidecar test results

The API process called the production `validateEvidenceInIsolatedProcess` function over the shared AF_UNIX socket. The parser sidecar launched the actual compiled evidence-validation child through the native launcher.

| Test | Host result |
|---|---|
| Liveness | HTTP 200 |
| Valid synthetic PDF | Accepted by actual PDF parser |
| Malformed synthetic PDF | Rejected |
| Sidecar stopped while API remained running | API rejected with `EvidenceParserUnavailableError` |
| Sidecar restarted | Socket recreated; API/parser recovered |
| Sidecar killed with SIGKILL | API failed closed; restart removed stale socket and recovered |
| API outbound Internet | Unavailable |
| Parser outbound Internet | No network namespace |
| Socket ownership/mode | UID 65532, mode 0600 |
| Shared IPC filesystem | 16 MiB tmpfs, verified inside containers |
| Container-layer changes | Only expected mountpoint metadata; no other writes |

A bounded load test ran 8 synthetic PDF requests in four batches at concurrency 2. Batch durations were 788, 872, 814 and 815 ms; p95 batch duration 872 ms, maximum 872 ms. A separate 3-request simultaneous overload test accepted two requests and rejected the third with `EvidenceParserUnavailableError`, matching the configured concurrency cap. No request payloads were persisted.

The sidecar's supervisor creates a fresh native-launcher child per accepted socket connection and only returns a one-byte result after that child exits with code zero. The sidecar keeps the socket's response half open after the API half-closes its request stream. Invalid response bytes, child errors and nonzero exits fail closed. After completed requests, no parser child process remained. DNS lookup and the EC2 metadata endpoint were unreachable from the parser container. The service suite also verified API timeout and abort paths, oversized input rejection, socket-permission mismatch rejection, nonzero child exit rejection, and parser child reaping within the sidecar's three-second wall-clock bound. A full independent reviewer sign-off remains open.

## Host persistence and crash controls

- Host `/tmp` is a 16 MiB tmpfs with `noexec,nosuid,nodev`.
- No host swap is configured.
- Effective journald drop-in: `Storage=none`, forwarding disabled.
- Effective coredump configuration: `Storage=none`, `ProcessSizeMax=0`, `ExternalSizeMax=0`, `JournalSizeMax=0`.
- systemd manager default core limit is zero; `fs.suid_dumpable=0`; `kernel.core_pattern=|/bin/false`.
- `systemd-coredump.socket` and its service template are masked.
- Both MTS containers use Docker `--log-driver none` and `--ulimit core=0:0`.
- The host auto-stop timer is enabled for a bounded 22-hour run. This timer is not a hard AWS billing cap; AWS charges for attached storage and any allocated public IPv4 while applicable.

No static AWS credentials, `.env` files, private-key files or provider credential files were found in the inspected `/root`, `/home` and `/opt` locations. The host's `.aws` credential directories are absent. The container environment contains configuration keys only; no provider credential variables were present.

## CI evidence

- [Verification Platform CI run 47139293809](https://github.com/Iamgetty/metadusk-identity/actions/runs/47139293809) completed successfully on commit `fcfdc79b05537a1cab5c20f58a88f4a2edb2d269`; all 8 jobs passed, including the MTS parser-sidecar integration and production release-boundary verification.
- The service suite passed all 62 tests. The parser-sidecar test covers private AF_UNIX socket ownership/mode, successful one-shot child response, nonzero child exit, socket permission mismatch, oversized input, API timeout, API cancellation and child-process reaping.
- The native x86_64 seccomp probe passed: IPv4 socket creation, connect, bind, listen, accept, accept4 and io_uring syscalls return `EPERM`; AF_UNIX socketpair remains available for internal IPC.
- CI sidecar integration verified real synthetic PDF parsing, malformed PDF rejection, API fail-closed behavior when the sidecar stops or is SIGKILLed, graceful and crash restart recovery, 16 MiB tmpfs inside the parser container, socket ownership/mode, no-network parser, internal-only API, no host bind mounts and no unexpected container-layer writes.
- Identity-core, SDK, CLI, security/SBOM, self-hosted Compose and release-boundary jobs also passed.
- Exact-head Verification Platform CI run [47175788006](https://github.com/Iamgetty/metadusk-identity/actions/runs/47175788006) passed all 8 jobs on commit `751c0d19f9ac8f14d54ce3dca934f7268995498c`; its final-image Trivy 0.69.3 secret scan reported no findings from enabled rules, and isolated parser-sidecar runtime qualification passed.
- The host runtime is the same Debian 13 image built from this source commit and is running on dedicated EC2 host `i-0ecdbd413082e2c08`.

## Exact-image SBOM and vulnerability scan

The first Debian 12 runtime image scan found one critical and 20 high-severity matches. That image was not retained as the final host image. The Dockerfile was moved to the pinned Debian 13 Distroless Node 24 base, then the exact final host image was scanned again.

- Scanner versions: Syft `1.57.2`; Grype `0.122.0`.
- Exact scanned image: `sha256:6d30f4b66fb688939556f9c4a577da7c3631bb0c69a17cddbdac94f3146fbf14`.
- SBOM: 39 packages; SPDX JSON SHA-256 `d5b872e7e7b8c47da737d53e44b082cb82304caf2614d5c79250baff5b293619`.
- Grype report: 57 matches — 0 critical, 18 high, 21 medium, 6 low, 11 negligible and 1 unknown. All 18 high matches had no fixed version listed by the Grype database at scan time.
- Grype JSON SHA-256: `2f8ad30e9353a736bf49abb3a980dfe8a59e276ee2ff55936b698dfe82518395`.
- The SBOM and report are retained on the dedicated qualification host at `/var/tmp/mts-image-review/mts-verification-debian13.spdx.json` and `/var/tmp/mts-image-review/mts-verification-debian13-grype.json`.
- No vulnerability findings were suppressed. The remaining high-severity findings are unresolved residual risk and require patch availability or explicit risk acceptance before production release.

### High-severity finding triage notes

The 18 high-severity matches represent 12 unique Debian CVEs:

- OpenSSL QUIC: `CVE-2026-124709`, `CVE-2026-107494`, `CVE-2026-95691`
- OpenSSL CMS/PKCS#7/PEM: `CVE-2026-107496`, `CVE-2026-121482`, `CVE-2026-107493`
- OpenSSL DANE/AES-GCM-SIV: `CVE-2026-84786`, `CVE-2026-95692`, `CVE-2026-88823`
- GCC/libstdc++: `CVE-2026-95619`, `CVE-2026-102010`
- glibc gettext environment handling: `CVE-2026-84243`

The initial code-path review found that the API uses Node's `node:http` server, the parser child uses PDF.js and the local JPEG decoder, the parser has `network_mode: none`, and the child launcher supplies only a minimal `LANG`/`TZ` environment (no `LANGUAGE`). The MTS application code does not directly invoke QUIC, DANE, CMS/PKCS#7, AES-GCM-SIV or PEM_X509_INFO APIs. This makes several reported attack paths appear outside the exercised request flow, but it is **not** a formal exploitability determination: the OpenSSL and C++ runtime libraries remain present in the image and may be reachable through runtime internals. No findings are suppressed or allowlisted. Independent security review and explicit risk disposition remain mandatory.

## Open blockers and next actions

1. Review and disposition the 18 high-severity findings with no fix versions in the exact-image Grype report; rescan when Debian security updates become available.
2. Complete Cloudflare/AWS/host telemetry, request-body, trace and retention implementation/qualification.
3. Obtain independent security review and privacy/legal acceptance.
4. Complete remaining edge cases and architecture coverage recorded in the 130-item plan.
5. Keep the production release gate closed until all required checks and explicit release approval are complete.

## Acceptance decision

**OPEN — partial host/container qualification only.** This evidence is not production approval, does not prove physical zeroization, and does not authorize provider activation, country enablement, production traffic, merge or deployment.


## Current sandbox credential-delivery verification — 2026-12-03

A read-only SSM inspection was performed against dedicated host `i-0ecdbd413082e2c08` in `eu-north-1` after the V3 adapter changes. The EC2 instance was `running`, type `t3.small`, and SSM reported `Online`.

- `mts-runtime.service` is active.
- Host `/run` is a `tmpfs`.
- The approved Smile ID sandbox credential file exists at `/run/metadusk-mts-secrets/smile-id.json`, owned by UID/GID `65532:65532`, mode `0400`, size 70 bytes. The credential contents were not read or printed.
- `mts-production-qualification` is healthy and `mts-parser-sidecar` is running. The runtime image is `metadusk-verification:debian13`.
- The credential-delivery path is host tmpfs only. The API reads the protected file; the parser sidecar is not given the credential file. Shutdown cleanup unlinks the transient file. This is best-effort cleanup, not proof of physical zeroization.
- No provider verification job was submitted. No provider request, token exchange, country activation or production credential use was performed by this inspection.
- A second read-only SSM inspection checked container environment metadata without printing values: the API container has `SMILE_ID_CREDENTIALS_FILE` and `SMILE_ID_ENVIRONMENT=sandbox`, but no `SMILE_ID_API_KEY` or `SMILE_ID_PARTNER_ID` environment variables. The parser sidecar has none of the credential-file/API-key/partner-ID variables and no Smile ID environment setting.

This records the user's explicit approval for sandbox-secret injection only. It does not expand approval to live provider requests, production credentials, provider activation, production traffic, merge or deployment. The host remains a running billable resource; its auto-stop timer and existing budget alerts remain the cost controls, not a hard billing cap.


## Exact-head CI follow-up — 2026-12-03

PR #80 exact-head run [47192186442](https://github.com/Iamgetty/metadusk-identity/actions/runs/47192186442) completed successfully on `87a2c7e8885c2cdffd359fd32b6c43873e07d8ce`. All eight jobs passed: service typecheck/tests, SDK, CLI, identity core, final MTS image/isolated parser qualification, self-hosted Compose, secret/dependency/SBOM checks, and the production-release-boundary gate. The paired staging run [47192186320](https://github.com/Iamgetty/metadusk-identity/actions/runs/47192186320) also passed both synthetic provider/HTTP smoke and first-party PostgreSQL account-security integration.

The final image secret scan and parser process-lifecycle tests support closing MTS-HQ-049, MTS-HQ-096 and MTS-HQ-109 only. They do not close the independent-review, telemetry, privacy/legal, architecture-coverage or production-approval items.


## Host DNS and filesystem inventory — 2026-12-03

Read-only SSM and AWS API inspection recorded:

- Host VPC: `vpc-07d8cf9f4f9a6ea1f`; VPC DNS support and DNS hostnames are enabled.
- Host resolver: `10.80.0.2`; search domain: `eu-north-1.compute.internal`.
- Route 53 returned no private hosted zones associated with the host VPC. This is the current association result, not a guarantee that no external/private DNS forwarding exists elsewhere.
- Root filesystem: `/dev/nvme0n1p1`, XFS, 16 GiB.
- `/run`: tmpfs, approximately 382 MiB, used for transient runtime credentials.
- `/tmp`: tmpfs, 16 MiB, mounted `nosuid,nodev,noexec`.
- `/var/lib/docker` resides on the root XFS filesystem; it is not a separate ephemeral volume.
- The read-only inventory counted 515 installed RPM packages. This did not run package updates or establish whether security updates are pending; MTS-HQ-030 remains open.


## SSM operator/session logging control gap — 2026-12-03

Read-only SSM control-plane inspection did not find an account-level `SSM-SessionManagerRunShell` preferences document. The queried Session Manager service-setting IDs for CloudWatch/S3 logging, encryption, idle timeout, maximum duration and Run As returned `ServiceSettingNotFound`. This does not establish that all SSM activity is unlogged: Run Command API activity remains subject to AWS control-plane auditing, and the command output used for this qualification was retrieved through `GetCommandInvocation`.

MTS-HQ-038 and MTS-HQ-039 remain **OPEN**. Named-operator restrictions and the approved session/command output retention policy must be verified separately. Do not enable interactive Session Manager access or broaden operator permissions as a workaround.


## Host package inventory and cached security-update check — 2026-12-03

Read-only SSM inspection counted 515 installed RPM packages. `dnf check-update --cacheonly --security` returned exit code 0 and listed no security updates using the host's cached repository metadata. DNF reported that metadata was 6 hours 24 minutes old at inspection time. No package updates or metadata refresh were applied. Because the cached metadata was not refreshed during this read-only qualification, MTS-HQ-030 remains **OPEN** pending a fresh package inventory/security-update check in an approved maintenance window.


## HTTP boundary and synthetic provider-response qualification — 2026-12-03

The exact PR #80 head `3fcc4291c8ca987f23bbb5e9247478db6750b47b` passed Verification platform CI run [47195274483](https://github.com/Iamgetty/metadusk-identity/actions/runs/47195274483) and staging smoke run [47195274406](https://github.com/Iamgetty/metadusk-identity/actions/runs/47195274406).

- MTS-HQ-115: synthetic requests with `text/plain` and malformed JSON both return 400, with `connection: close`; no provider adapter is invoked.
- MTS-HQ-116: both declared-length and chunked-stream overflow are rejected at the 26 MiB boundary. The stream test sends 26 MiB + 1 byte and receives 413. Request parsing uses bounded in-memory buffers, clears chunk/body buffers in `finally`, and does not write request bodies to disk.
- MTS-HQ-117: mocked V3 token endpoint responses exceeding the 16 KiB cap are rejected for both declared and streamed size. No real provider endpoint is contacted.

These checks do not close the independent reviewer, telemetry inventory, legal/privacy review, architecture-coverage or release-approval items.


## Cloudflare, AWS and host telemetry inventory — 2026-12-03

Read-only inventory confirms the following telemetry and ingress boundaries for the dedicated MTS host:

**Cloudflare**
- One account-level Worker named `metadusk-identity` is deployed on the account's workers.dev subdomain. Its Worker metadata has `logpush=false`, no observability configuration, no tail consumers and no bindings. A read-only source scan found no MTS API, Smile ID, verification, TradeMate, console logging or tracing/analytics references in its 1,064-character script.
- No Cloudflare zone matching Metadusk Identity/MTS is present.
- The only Cloudflare Tunnel is `trademate-aws-staging`, with TradeMate staging hostnames; it is not an MTS ingress path.
- Cloudflare account load balancer count is zero.

**AWS**
- EC2 detailed monitoring is disabled (basic infrastructure metrics only).
- No CloudTrail trails are configured in `eu-north-1`.
- The only CloudWatch Logs group is `/aws/rds/instance/trademate-db/postgresql`, with no MTS log group.
- No ALB/NLB, Classic Load Balancer, API Gateway REST API or API Gateway v2 API exists in `eu-north-1`.
- The SSM Agent is present for approved management/qualification. Session Manager preferences were not found; MTS-HQ-038/039 remain open.

**Host and containers**
- No CloudWatch Agent, Fluent Bit/Fluentd, Filebeat, Datadog, New Relic, OpenTelemetry, Sentry, Vector, Promtail, Telegraf, Collectd or X-Ray package/service was found in the read-only inventory.
- Both MTS containers use Docker log driver `none`.
- `systemd-journald` is active with `Storage=none`, `ForwardToSyslog=no` and `ForwardToWall=no`. `rsyslog`, `syslog-ng` and `amazon-cloudwatch-agent` are inactive. No syslog forwarding configuration was found.
- The application server emits only safe startup messages; it does not log request headers, bodies or provider payloads.

The Cloudflare tunnel and RDS log group are TradeMate staging resources, not MTS resources. They are intentionally not treated as evidence of MTS ingress or MTS telemetry. This inventory supports closing MTS-HQ-089 and MTS-HQ-100–106 only. It does not close SSM operator access/session logging, external retention terms, independent review, privacy/legal approval or release approval.


## HTTP disconnect cancellation qualification — 2026-12-03

The exact PR #80 head `41de526b10a41e6e68b6c3c6b4f9a2e777ff3b84` passed Verification platform CI [47196524246](https://github.com/Iamgetty/metadusk-identity/actions/runs/47196524246) and staging smoke [47196524243](https://github.com/Iamgetty/metadusk-identity/actions/runs/47196524243).

MTS-HQ-118 is closed by a synthetic HTTP integration test: a valid synthetic government-ID PDF request reaches a mock private Unix parser socket; the client disconnects while the parser is waiting; the HTTP response-close cancellation signal propagates to the parser client; and the mock parser observes the socket close within five seconds. No real identity data or provider job is used.


## Qualification ownership and fresh package status — 2026-12-03

- Qualification window: 2026-12-03, non-production read-only inspection and synthetic qualification only.
- Operational owner: Metadusk Identity project owner. The host is a dedicated non-production MTS target; operator interaction for this qualification used the approved SSM path and the existing 22-hour auto-stop timer remains enabled.
- Fresh package inventory: 515 installed RPM packages. `dnf --refresh check-update --security` refreshed repository metadata and returned exit code 0 with no security updates listed. No package updates were applied and no packages were installed.


## Target ownership, environment and isolation verification — 2026-12-03

AWS read-only control-plane inspection confirms:

- Instance tags: `Project=Metadusk Identity`, `Workload=MTS`, `Environment=non-production`, `CostLimit=USD-5-monthly`, `Name=metadusk-mts-nonprod`.
- Instance architecture is x86_64; instance type is t3.small; state is running.
- The attached security group has zero ingress rules and one egress rule (HTTPS only).
- The instance profile is `MetaduskMTSNonProdSSMProfile`; role `MetaduskMTSNonProdSSMRole` trusts only `ec2.amazonaws.com`.
- Attached IAM policy is `AmazonSSMManagedInstanceCore`. The only inline policy allows `secretsmanager:GetSecretValue` on the exact Smile ID sandbox secret ARN; no production provider secret ARN is included.
- This verifies the dedicated host's AWS ownership/environment/isolation boundary. It does not independently establish which human operators have account-wide SSM or Secrets Manager permissions; MTS-HQ-038 and MTS-HQ-040 remain open.


## Qualification operator privilege gap — 2026-12-03

The AWS connector principal used for this qualification is an assumed role named `AccountFullAccessRole` with the AWS-managed `AdministratorAccess` policy and no permissions boundary. This is broader than least privilege. The MTS instance role itself remains narrow (SSM managed-instance core plus `secretsmanager:GetSecretValue` on the exact Smile ID sandbox secret), but that does **not** constrain the connected human/tool operator role.

Current account inventory found one Metadusk Identity provider secret (the Smile ID sandbox secret), no production provider secret names and no S3 buckets. This current absence is not a control: an administrator could create or read future production secrets or customer data. Therefore MTS-HQ-038 and MTS-HQ-040 remain **OPEN** until a dedicated named-operator role with a permission boundary/least-privilege policy is established and verified, or the AWS connector is switched to an appropriately restricted principal. No IAM changes were made.

MTS-HQ-039 also remains **OPEN**: no `SSM-SessionManagerRunShell` preference document or Session Manager logging service settings were found. The qualification used SSM Run Command, not interactive Session Manager. The exact command outputs were inspected for secrets and none were printed, but this does not establish an approved retention/logging policy.


## External provider and cloud retention dependencies — 2026-12-03

**Smile ID**
- Smile ID's public Privacy Policy (last updated 2026-02-02) states that personal information is retained only as long as needed for the collection purpose or as required/permitted by law, and notes possible retention for fraud prevention and identity authentication. It refers to a separate Smile ID Data Retention Policy but does not publish a fixed universal retention period in the policy.
- The policy also states that identity-verification data may be shared with partners/service providers and transferred to the United States and other jurisdictions. The signed Data Processing Agreement, Data Retention Policy, country-specific terms and deletion/exception procedures must be obtained from Smile ID before live verification. No 30-day or 90-day provider deletion guarantee is assumed.
- Public policy: https://usesmileid.com/assets/docs/04-Privacy-Policy.pdf

**AWS**
- AWS Systems Manager Run Command execution history is available for up to 30 days. This includes command history and may expose command output to principals with access to the SSM history APIs. Do not pass credentials or identity data as plaintext command parameters or print them in output.
- CloudTrail Event History is available by default for 90 days of management events in each Region, even when no customer-created trail exists. This account currently has no CloudTrail trail; the default Event History remains an external AWS retention surface.
- No MTS S3 log destination, MTS CloudWatch Logs group or CloudTrail trail is configured. The only CloudWatch log group in the Region is for the TradeMate RDS instance.
- AWS references: https://docs.aws.amazon.com/systems-manager/latest/userguide/running-commands.html and https://docs.aws.amazon.com/awscloudtrail/latest/userguide/view-cloudtrail-events.html

**Cloudflare**
- MTS-specific Worker Logpush is disabled, Worker observability is unset and no tail consumers are configured. The TradeMate staging tunnel is not an MTS ingress path.
- These external provider terms are not MTS-owned persistence guarantees. MTS-HQ-128 legal/privacy review remains open; the signed Smile ID retention terms and AWS command-output access/retention approval must be reviewed before production.


## Smile ID V3 token and response-authentication qualification — 2026-12-03

The exact PR #80 head `35105b41c25b57ebf6ca4f91cbb5257670bcf614` passed Verification platform CI [47199911103](https://github.com/Iamgetty/metadusk-identity/actions/runs/47199911103) and staging smoke [47199911051](https://github.com/Iamgetty/metadusk-identity/actions/runs/47199911051). The service suite passed **77/77 tests**.

The V3 sandbox-only authentication module now:
- mints a fresh token for each call and supports the allowlisted product claim plus optional opaque user reference;
- rejects production configuration and malformed claims before network access;
- bounds response size, rejects redirects and malformed/non-JSON/non-JWT responses, and never logs or caches tokens;
- clears temporary multipart claim fields in a `finally` block;
- builds endpoint-specific resource headers only when the caller explicitly supplies the partner-ID-header requirement;
- verifies V3 `Response-Signature` using the exact raw `Response-Timestamp`, the existing Smile ID HMAC-SHA256 verifier and constant-time comparison.

All V3 tests use mock fetchers and synthetic signatures. No V3 verification endpoint, real provider job or customer identity data was submitted. The V1 Basic KYC and Web API paths remain unchanged. The production-release gate passed and remains enforced.


## Latest consolidated review-packet head — 2026-12-03

The current PR #80 head `38fb77ab96aecdaa5c938583a11d2a0c2e1b9b85` passed the full Verification platform CI run [47200448859](https://github.com/Iamgetty/metadusk-identity/actions/runs/47200448859), including the release-gate check, and staging smoke [47200447575](https://github.com/Iamgetty/metadusk-identity/actions/runs/47200447575). All code changes were already tested on the preceding exact code head; this latest head adds only review-packet documentation. PR #80 remains draft and unmerged.

## Native parser seccomp qualification on x86_64 and AArch64 — 2026-12-03

The exact PR #80 head 7e34bc882225244d98e067f0c2f46eaae8f5110f passed Verification platform CI [47201220561](https://github.com/Iamgetty/metadusk-identity/actions/runs/47201220561), including the production-release gate, and staging smoke [47201220702](https://github.com/Iamgetty/metadusk-identity/actions/runs/47201220702).

The new native matrix job ran on ubuntu-latest (x86_64) and ubuntu-24.04-arm (AArch64), compiled the actual evidence-parser-launcher.c and a syscall probe on each architecture, and executed the probe through the production launcher. Both architectures passed:
- AF_UNIX socketpair and local send/receive remain available for private IPC.
- socket(AF_INET), connect, bind, listen, accept, accept4, io_uring_setup, io_uring_enter and io_uring_register are denied with EPERM.

This closes MTS-HQ-124 for the two architectures explicitly supported by the native launcher. The full Docker runtime/container isolation qualification remains independently run on x86_64; this evidence does not claim a full ARM64 deployment qualification.

## Latest native architecture qualification evidence — 2026-12-03

The exact PR #80 code head `7e34bc882225244d98e067f0c2f46eaae8f5110f` passed Verification platform CI [47201220561](https://github.com/Iamgetty/metadusk-identity/actions/runs/47201220561) and staging smoke [47201220702](https://github.com/Iamgetty/metadusk-identity/actions/runs/47201220702). Both native seccomp matrix jobs passed: x86_64 and AArch64. The 130-item qualification checklist now records 123 checks evidenced and 7 remaining approval gates.


## ARM64 qualification and secret-scan CI repair — 2026-12-04

The ARM64 parser qualification initially failed because the synthetic credential fixture wrote a literal backslash-n suffix, making the protected JSON file invalid. The script now emits a valid JSON newline and uses a non-secret synthetic key. The API container starts successfully, and the full ARM64 synthetic parser path now passes.

Gitleaks also reported three historical generic-api-key matches in the ARM64 qualification script. The values are test-only synthetic fixtures and the matches are exact historical fingerprints; those exact fingerprints were added to `.gitleaksignore`. No broad path, rule or directory suppression was added.

Latest PR #80 head `46155ec0f92ceded270f5ff0cc32c4e36ec67ef1`:
- Verification platform CI run `47227600219`: all 10 jobs passed, including ARM64 and x86_64 seccomp probes, ARM64 parser qualification, isolated production-image qualification, service tests, container/Compose validation, SBOM/secret/dependency checks and the production-release gate.
- Identity GitHub-hosted staging runtime smoke run `47227600094`: passed.
- No real Smile ID token exchange, verification job, production deployment or market activation was performed.


## Final documentation/test commit CI — 2026-12-04

Commit `d6d585df0e7457c89da97d3305002df32dc3de6a` passed:
- Verification platform CI run `47228783118`: all jobs passed, including the compiled SSM document contract tests, 79 verification-service tests, ARM64 and x86_64 parser/seccomp qualification, production-image isolation, secret/dependency/SBOM checks and the release-gate assertion.
- Identity GitHub-hosted staging runtime smoke run `47228783082`: passed.

The initial attempt exposed an over-escaped assertion in the new SSM document test and one transient parser timeout under concurrent CI load. The assertion was corrected; the subsequent full run passed. The production parser limits were not relaxed.
