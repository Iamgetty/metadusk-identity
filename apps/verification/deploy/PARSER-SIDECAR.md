# MTS parser sidecar deployment

The production API process and evidence parser run in separate containers. The parser container has no network, no persistent storage and no host filesystem bind mounts. The only shared path is a Docker named volume backed by a 16 MiB tmpfs mount.

## Runtime contract

- Both containers run as UID/GID `65532:65532`.
- The tmpfs volume is owned by UID/GID 65532 and mode 0700. The sidecar creates an AF_UNIX socket at `/run/metadusk-evidence-parser/parser.sock`, owned by UID 65532 and mode 0600.
- The API connects to that socket and sends only the minimal evidence envelope (media type and base64 bytes). Subject, tenant, consent, provider credentials and identity context do not cross IPC.
- The sidecar accepts at most two concurrent parser children. Each child is launched by the native launcher with a clean environment, 2-second CPU limit, 3-second wall-clock supervisor timeout, 64 file descriptors, zero file growth, zero core dumps, no-new-privileges and seccomp network-syscall denial.
- The parser sidecar itself uses `network_mode: none`, read-only root filesystem, no capabilities, no-new-privileges, 512 MiB memory, zero swap, one CPU, 32 PIDs, 16 MiB noexec/nosuid/nodev `/tmp`, and disabled Docker logs.
- The API container is on an internal-only Docker network and shares the tmpfs socket volume with the parser. Its only additional host mount is the documented read-only `/run` tmpfs credential directory; the parser receives no host bind mounts.
- If the socket is absent, has unsafe ownership/mode, or the parser fails/times out, the API fails closed. An API-side cancellation after the request stream has been half-closed may leave the child running briefly; the sidecar's independent 3-second wall-clock cap kills and reaps it. It does not fall back to inline parsing in production.
- The volume is memory-backed and not an MTS-owned durable store. It is transient IPC only; it is not evidence storage or a physical-zeroization guarantee.

## Deploy

1. Build and review the MTS image from the approved source commit. Do not use a floating tag in production.
2. Set `METADUSK_VERIFICATION_IMAGE` to the reviewed immutable image reference.
3. Validate the Compose file with `docker compose -f apps/verification/deploy/docker-compose.parser-sidecar.yml config --quiet`.
4. Start with `docker compose -f apps/verification/deploy/docker-compose.parser-sidecar.yml up -d`.
5. Confirm the parser is healthy before enabling any verification traffic. Run synthetic parser conformance and fail-closed tests first.

This Compose file is a deployment reference. It does not authorize production deployment, provider activation, country activation or production traffic. Do not mount host directories or Docker sockets into the parser. The API may receive only the documented read-only `/run` tmpfs credential bind; do not mount other host directories or Docker sockets. Do not replace the parser IPC tmpfs volume with a disk-backed volume.

The Compose deployment defines a dedicated parser socket healthcheck and a separate API HTTP healthcheck. For manual `docker run` qualification, disable the image's API-only default healthcheck on the parser container and verify its socket separately; otherwise Docker will incorrectly mark the parser unhealthy because it does not expose the API HTTP endpoint.


## Smile ID sandbox credential injection

The dedicated non-production API container reads credentials from `/run/metadusk-secrets/smile-id.json`. This path is a read-only bind mount from `/run/metadusk-mts-secrets` on the host. Amazon Linux keeps `/run` on tmpfs; the directory is owned by UID/GID 65532 with mode 0700 and the credential file is owned by UID 65532 with mode 0400. Only the API container receives this mount. The parser sidecar never receives provider credentials or the secret mount.

Before starting the API, `deploy/prepare-smileid-secret-runtime.sh` retrieves only `metadusk/identity/providers/smileid/sandbox` from Secrets Manager and pipes the response directly to a Python process on the host. It writes the validated `partner_id` / `api_key` JSON into `/run` tmpfs. Secret values are not written to persistent host storage, Docker environment metadata, command arguments, CI variables or logs.

The API loads the file at startup, validates owner-only permissions and schema, and rejects non-sandbox configuration on this dedicated host. The host systemd unit retrieves the secret again before starting containers after reboot. The file disappears when the host stops because `/run` is volatile memory-backed storage.

This configures sandbox credentials only. It does not enable verification routes, activate countries or submit provider jobs. Production remains blocked by the strict no-persistence release policy.


For the dedicated EC2 host, install `deploy/mts-runtime.service` as `/etc/systemd/system/mts-runtime.service`, then run `systemctl daemon-reload` and `systemctl enable --now mts-runtime.service`. The unit prepares `/run` tmpfs credentials before recreating the API and parser containers. It is intended for the dedicated non-production host only.
