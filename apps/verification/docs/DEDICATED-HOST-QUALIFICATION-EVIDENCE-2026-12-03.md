# MTS Dedicated Host Qualification Evidence — 2026-12-03

**Status: PARTIAL — dedicated non-production host and container runtime qualified for synthetic smoke testing; parser IPC/systemd, image SBOM/vulnerability review, telemetry review and independent acceptance remain open.**

## Scope and approval boundary

- Target: dedicated MTS non-production EC2 host only. It is not the TradeMate staging host and is not shared with customer workloads.
- Tests used synthetic HTTP traffic and a synthetic parser-unavailable request only. No real identity documents, biometrics, provider jobs, customer records or production secrets were used.
- Host provisioning was explicitly approved. The parser socket/service units are still reference-only and have **not** been installed. Provider activation, country activation, production traffic, merge and production deployment remain unauthorized.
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

The subnet has direct Internet Gateway routing because no NAT gateway or VPC endpoints were present in the inspected inventory. Host management and package/image retrieval use outbound HTTPS. The MTS runtime container itself is attached only to an internal Docker network. No inbound public listener is exposed by the security group.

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
- Exact source commit built on host: `c38bac6863d8aa44af7e16201ae925d723c54721`
- Dockerfile: `apps/verification/Dockerfile`
- Build uses digest-pinned Node 24.22.3 Bookworm and Distroless Node 24 Debian 12 base images.
- The build stage copies the CA bundle from the pinned Distroless base and switches Debian package mirrors to HTTPS. This lets the image build on the host without opening outbound HTTP.
- Host-built image ID: `sha256:80937ff9fd63062852fefe542e33c940578a31d16710ceba56248878ec0b2f47`
- Image size: 408,915,923 bytes.
- Runtime Node: `v24.22.3`.
- Parser launcher: x86-64 statically linked ELF; SHA-256 `5c349983ca90eead1814e62e415dccaf38ed2e35e8a06c89b045559eed7f23b1`.

The host image was built from the exact reviewed source commit and committed Dockerfile, with a clean checkout after the build. The CI runner independently built the same source commit; its BuildKit image config digest differed from the host Docker image ID. No claim of byte-for-byte reproducibility between those two builders is made. No image was pushed to a registry.

## Actual host container configuration

The running qualification container was inspected and its effective cgroups were read from inside the process:

- UID/GID `65532:65532`
- Read-only root filesystem
- No Linux capabilities (`CapEff=0`)
- `no-new-privileges`
- No host mounts and no Docker socket mount
- Internal-only Docker network `mts-isolated`
- `/tmp`: 16 MiB tmpfs, `noexec,nosuid,nodev`
- Memory limit: 512 MiB
- Memory plus swap limit: 512 MiB; effective cgroup `memory.swap.max=0`
- CPU limit: 1 CPU
- PID limit: 32
- Core limit: 0
- Docker log driver: `none`
- Effective open-file limit observed by the Node process: 65,536
- Two processes observed in the container during idle qualification
- `/tmp` was empty after synthetic requests
- No `.env`, private-key or PEM file paths found in the exported runtime container filesystem

The container could not reach the public Internet or the EC2 metadata endpoint. The host remains manageable through SSM; no SSH login is required.

## Host runtime test results

The exact host-built image was run on the dedicated EC2 host with the configuration above. The repository's official synthetic qualification script completed:

| Measure | Host result |
|---|---:|
| Requests | 256 |
| Concurrency | 16 |
| p95 latency | 72 ms |
| Maximum latency | 111 ms |
| Production verification POST | HTTP 503 |
| Liveness/readiness | HTTP 200 |
| External Internet from container | Blocked |
| EC2 IMDS from container | Unreachable |
| Container-layer changes | None |
| Health after container restart | Healthy |

A direct synthetic parser call without a configured parser socket returned `EvidenceParserUnavailableError`, confirming fail-closed behavior. This is expected until an approved parser IPC design is installed.

## CI evidence

- Latest CI run: [47126329978](https://github.com/Iamgetty/metadusk-identity/actions/runs/47126329978)
- CI was run on the documentation-updated PR head `d85a15435507e3b16180d9a1c049aeb28c86e40f`; the MTS runtime implementation is from source commit `c38bac6863d8aa44af7e16201ae925d723c54721`.
- All 8 jobs completed successfully, including MTS isolated runtime qualification and production release-boundary verification.
- CI MTS synthetic workload: 256 requests, concurrency 16, p95 28 ms, maximum 61 ms, verification POST HTTP 503, external egress blocked, no container-layer writes.
- CI asserts no host mounts, no capabilities, read-only rootfs, no-new-privileges, 512 MiB memory, 512 MiB memory+swap (zero swap), 1 CPU, 32 PIDs, core limit zero and Docker log driver none.
- CI also generates a repository/dependency SBOM. An SBOM for the exact built image digest and an image vulnerability scan remain outstanding.

PR #80 remains open, draft and unmerged. No production deployment, provider activation, country activation or real identity verification has occurred.

## AF_UNIX IPC feasibility experiment

A temporary, synthetic-only feasibility test was performed after the main host qualification:

- Created a Docker local volume backed by tmpfs with a 16 MiB limit, UID/GID `65532:65532` and mode `0700`.
- Mounted that named volume into two separate non-root containers. Both containers used `--network none`, read-only root filesystems, no capabilities, `no-new-privileges`, core limit zero and Docker log driver `none`.
- The containers exchanged a synthetic AF_UNIX message through the shared socket path. The volume mount was verified as tmpfs, not disk-backed storage or a host bind mount.
- The temporary sidecar and volume were removed after the test; no qualification volume remains.

A separate temporary attempt to place a host systemd `Accept=yes` socket on the Docker tmpfs volume did not start: systemd reported that the corresponding `metadusk-ipc-qual@.service` template was not loaded. The temporary units, test accounts, container and volume were removed; no persistent host unit was installed. Host systemd integration therefore remains unqualified.

This proves only that a bounded tmpfs-backed Docker volume can carry AF_UNIX IPC between isolated containers without a host path bind mount. It does **not** qualify the real parser supervisor, parser child, socket permissions under load, process lifecycle or systemd sandbox. A shared tmpfs volume plus a network-none parser sidecar is a candidate design to preserve the no-host-bind and no-persistent-state requirements; it has not been approved or implemented.

## Open blockers and next actions

1. **Parser IPC architecture:** the reference parser uses an AF_UNIX socket, while the API container is required to have zero host filesystem bind mounts. No socket is configured in the image, and the parser service units are not installed. A temporary tmpfs-volume IPC experiment passed between two network-none containers; a real parser sidecar/supervisor still needs design, review and explicit approval.
2. Install and qualify the parser socket/service only after the IPC design and separate approval are settled. Then run the full systemd sandbox, socket ownership, peer identity, namespace, syscall-denial, crash, timeout and overload tests.
3. Generate an SBOM for the exact host image digest and scan that image for known vulnerabilities.
4. Complete Cloudflare/AWS/host telemetry, request-body, trace and retention review.
5. Obtain independent security review and privacy/legal acceptance.
6. Keep the production release gate closed until all required checks and explicit release approval are complete.

## Acceptance decision

**OPEN — partial host/container qualification only.** This evidence is not production approval, does not prove physical zeroization, and does not authorize provider activation, country enablement, production traffic, merge or deployment.
