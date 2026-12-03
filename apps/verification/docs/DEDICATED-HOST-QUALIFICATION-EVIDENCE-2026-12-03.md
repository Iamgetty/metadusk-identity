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
- Exact source commit built on host: `d1b62ce3b0269a78010d4b9a3270b6db4ad1e185`
- Dockerfile: `apps/verification/Dockerfile`
- Build uses digest-pinned Node 24.22.3 Bookworm and Distroless Node 24 Debian 12 base images.
- The build stage copies the CA bundle from the pinned Distroless base and switches Debian package mirrors to HTTPS. This lets the image build on the host without opening outbound HTTP.
- Host-built image ID: `sha256:578c9661f066500d331d14088d0133077f42fab180ef2ea5f0483039c0d7b94f`
- Image size: 408,930,292 bytes.
- Runtime Node: `v24.22.3`.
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

The only shared mount is the Docker local volume `mts-parser-ipc-runtime`, configured as a 16 MiB tmpfs with UID/GID `65532:65532` and mode `0700`. The filesystem was checked **inside both container mount namespaces**: filesystem magic `0x01021994`, mountinfo type `tmpfs`, 16 MiB maximum. The host-side Docker volume directory itself is not a valid way to identify the container mount type.

The sidecar creates `/run/metadusk-evidence-parser/parser.sock` with owner UID 65532 and mode `0600`. The parent directory is UID 65532, mode `0700`, private and non-symlinked. No host filesystem bind mount or Docker socket is present. Docker inspection shows one volume mount and no bind mounts in either container.

The API's network is internal-only (`Internal=true`) and could not reach the public Internet. The parser container has no network namespace interfaces (`NetworkMode=none`). The parser's effective cgroup values were read from inside the running sidecar: memory max 536,870,912 bytes, memory swap max 0, CPU max 100000/100000, PIDs max 32, core limit 0. The parser's `/tmp` was empty after testing; the shared IPC volume contained only the live socket. Container-layer diff contained only Docker's expected mountpoint directory metadata, with no other writes. A final runtime-image path scan found no `.env`, private-key or PEM paths. This is a path scan, not a complete content-level secret scan; full image secret-content review remains open.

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

- [Verification Platform CI run 47136699340](https://github.com/Iamgetty/metadusk-identity/actions/runs/47136278181) completed successfully on commit `726b17c30693e7ed80f3fac4db2360ed9ffd678f`; all 8 jobs passed, including the MTS parser-sidecar integration and production release-boundary verification.
- The service suite passed all 62 tests. The parser-sidecar test covers private AF_UNIX socket ownership/mode, successful one-shot child response, nonzero child exit, socket permission mismatch, oversized input, API timeout, API cancellation and child-process reaping.
- The native x86_64 seccomp probe passed: IPv4 socket creation, connect, bind, listen, accept, accept4 and io_uring syscalls return `EPERM`; AF_UNIX socketpair remains available for internal IPC.
- CI sidecar integration verified real synthetic PDF parsing, malformed PDF rejection, API fail-closed behavior when the sidecar stops or is SIGKILLed, graceful and crash restart recovery, 16 MiB tmpfs inside the parser container, socket ownership/mode, no-network parser, internal-only API, no host bind mounts and no unexpected container-layer writes.
- Identity-core, SDK, CLI, security/SBOM, self-hosted Compose and release-boundary jobs also passed.
- CI generates a repository/dependency SBOM. An SBOM for the exact host image digest and an image vulnerability scan remain outstanding.

PR #80 remains open, draft and unmerged. No production deployment, provider activation, country activation or real identity verification has occurred.

## Open blockers and next actions

1. Generate an SBOM for the exact host image digest and scan that image for known vulnerabilities.
2. Complete Cloudflare/AWS/host telemetry, request-body, trace and retention review.
3. Obtain independent security review and privacy/legal acceptance.
4. Keep the production release gate closed until all required checks and explicit release approval are complete.

## Acceptance decision

**OPEN — partial host/container qualification only.** This evidence is not production approval, does not prove physical zeroization, and does not authorize provider activation, country enablement, production traffic, merge or deployment.
