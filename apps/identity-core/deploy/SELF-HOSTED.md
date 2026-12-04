# Self-hosted installation and operations

This guide describes a Linux/systemd **staging** installation of the headless identity service. It is not a production deployment approval. The runtime deliberately exits when `NODE_ENV=production` until the independent production release gate is approved.

## Runtime requirements

- Linux with systemd.
- Node.js 24 or later.
- A customer-owned identity provider module.
- A customer-owned durable metadata store implementing contract 1.1.0.
- A managed Ed25519 signing-key provider (KMS/HSM or approved remote signer).
- A distributed account-security rate limiter.
- TLS termination at an approved reverse proxy or load balancer.
- Customer-owned backups, recovery procedures and monitoring for the identity and metadata systems.

Metadusk Identity does not provision or own customer credential storage. In delegated mode, set `IDENTITY_PERSISTENCE=memory`: customer identity/session and metadata providers remain the durable systems of record. PostgreSQL is an optional development adapter and is not needed for this profile.

## Install a staging instance

1. Obtain a reviewed source snapshot or release artifact from the repository. Do not deploy an unreviewed branch or a developer working tree.
2. Install Node.js 24 from an approved distribution source and verify `node --version`.
3. Create the non-login service account: `sudo useradd --system --home-dir /var/lib/metadusk-identity --create-home --shell /usr/sbin/nologin metadusk-identity`.
4. Install the reviewed source under `/opt/metadusk-identity`, owned by root and readable but not writable by the service account. Create the directories with `sudo install -d -o root -g metadusk-identity -m 0750 /opt/metadusk-identity` and `sudo install -d -o metadusk-identity -g metadusk-identity -m 0750 /var/lib/metadusk-identity` before copying the artifact.
5. Create `/etc/metadusk-identity` with `sudo install -d -o root -g metadusk-identity -m 0750 /etc/metadusk-identity`.
6. Copy `deploy/identity.env.example` to `/etc/metadusk-identity/identity.env`. Replace all example values. Set file ownership to `root:metadusk-identity` and mode `0640`.
7. Install the four trusted provider modules at the absolute paths configured in the environment file. They must be readable by the service account and not group-writable or world-writable, and stored beneath non-writable directories. Keep secrets out of module source and load them from an approved secret manager or protected runtime environment.
8. From `/opt/metadusk-identity/apps/identity-core`, install the delegated-profile runtime set with `npm ci --omit=optional --omit=dev --no-audit --no-fund`. This profile has no required third-party runtime packages; the PostgreSQL driver is optional and is deliberately omitted. Do not run database migrations for this profile.
9. Run the self-hosted preflight as the service account with the same environment variables systemd will load:
   `node scripts/self-hosted-preflight.mjs`.
10. Install `deploy/systemd/metadusk-identity.service` as `/etc/systemd/system/metadusk-identity.service`.
11. Run `systemctl daemon-reload`, then `systemctl enable --now metadusk-identity`.
12. Run `npm run smoke` from `apps/identity-core` as the service account to verify local liveness and readiness. Then verify the public HTTPS endpoints through the TLS reverse proxy before registering clients.

The preflight validates Node version, staging-only mode, tenant ID, HTTPS issuer, audiences, bind address, persistence mode, required health-check mode, and trusted absolute provider-module paths. It does not execute provider modules or prove remote health; the service's readiness endpoint performs the configured health checks after startup.

## Configuration

The environment template uses these settings:

- `NODE_ENV=staging`: production mode is intentionally blocked.
- `HOST=127.0.0.1`: bind only to loopback behind a local TLS reverse proxy. The self-hosted preflight accepts only `127.0.0.1` or `::1`; do not expose the Node listener directly to a network interface.
- `PORT=8788`: local HTTP listener.
- `IDENTITY_ISSUER`: canonical HTTPS issuer URL exposed to clients.
- `IDENTITY_TOKEN_AUDIENCES`: comma-separated, explicitly approved token audiences.
- `IDENTITY_PERSISTENCE=memory`: delegated customer providers own identity/session and metadata persistence.
- `IDENTITY_CUSTOMER_TENANT_ID`: same tenant identifier for identity and metadata providers.
- `IDENTITY_CUSTOMER_PROVIDER_MODULE`: absolute path to customer identity/session adapter.
- `IDENTITY_CUSTOMER_METADATA_STORE_MODULE`: absolute path to customer metadata/OAuth-state adapter.
- `IDENTITY_SIGNING_KEY_PROVIDER_MODULE`: absolute path to managed signing-key provider.
- `IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE`: absolute path to distributed rate-limit adapter.
- `IDENTITY_AUTO_MIGRATE=false`: no database migrations are run in this profile.
- `IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK=true`: the customer identity, metadata, managed signing-key and distributed rate-limit providers must each implement a live `healthCheck()` method; startup fails if any method is missing.

Do not put passwords, client secrets, private keys, access tokens, reset tokens, MFA secrets or recovery codes in this file. Use the approved secret manager and least-privilege access. Never commit a populated environment file.

## Health and readiness

- `GET /health/live` reports that the process and HTTP server are responding. It does not assert dependency health.
- The HTTP server applies bounded defaults: 10-second header timeout, 30-second request timeout, 5-second keep-alive timeout, 1,000 requests per socket and 64 headers.
- `GET /health/ready` requires every configured dependency health check to return exactly `true`.
- The self-hosted profile requires health checks from the customer identity provider, customer metadata store, managed signing-key provider and distributed rate limiter; startup fails if any adapter omits its required health-check method.
- When the optional PostgreSQL development adapter is configured, readiness also runs `SELECT 1`.
- Any false result, non-true result, or thrown dependency error returns HTTP 503. Do not expose dependency exception details in health responses.

The service handles SIGTERM and SIGINT by stopping the HTTP listener before closing the optional PostgreSQL pool. systemd uses SIGTERM and a 30-second stop window, throttles repeated startup failures and disables core dumps.

## Operations

- Inspect status: `systemctl status metadusk-identity`.
- Follow logs: `journalctl -u metadusk-identity -f`.
- Restart after a reviewed upgrade: `systemctl restart metadusk-identity`.
- Confirm readiness after restart before returning traffic.
- Use the example Nginx configuration at `deploy/nginx/metadusk-identity.conf.example` as a starting point for TLS termination, HTTP-to-HTTPS redirect, TLS 1.2/1.3, request-size/time limits, security headers, disabled URI-bearing access logs, fixed upstream Host header, unknown TLS-host rejection and a loopback-only upstream. Replace the example hostname and certificate paths, review it against the installed Nginx version and your certificate automation, and keep the service listener private. The example's 16 KiB request-body limit matches the API's bounded JSON parser. The current Identity Core API has no verification-evidence ingestion endpoint, so do not increase this limit for evidence metadata. Implement a separately authenticated, bounded upload/storage flow before supporting evidence files.
- The service emits newline-delimited JSON request-completion records containing only a generated request ID, method, status code and duration. Startup failures are logged using a constrained error code rather than provider exception text. It deliberately omits URL paths, query strings, headers, IP addresses, identity claims and request bodies.
- Monitor process restarts, readiness failures, provider health, signing failures, rate-limit failures, latency and 5xx rates. Do not log credentials, tokens, authorization headers, customer claims or provider payloads.
- Apply OS and Node.js security updates through the customer's normal change process. Keep provider modules and environment configuration root-controlled and review every change.
- Back up and test recovery of customer-owned identity data, metadata, signing-key configuration and provider-specific state using the customer's approved backup policy. Metadusk Identity does not back up customer databases or private signing keys. Follow the [customer-owned identity disaster-recovery requirements](../../../docs/identity/CUSTOMER-DISASTER-RECOVERY.md), including fail-closed recovery when revocation history may be missing.
- Test restore and key-rotation procedures in staging. Retain previous public signing keys until all tokens they signed have expired, including clock-skew allowance.
- For upgrades, preserve the previous reviewed artifact and environment file so the operator can roll back the code without rolling back customer data or weakening token/revocation state.

## Optional PostgreSQL development-state maintenance

The optional PostgreSQL adapter is for development and integration testing, not the delegated customer-provider production profile. Its expired session, pending-consent, authorization-code, issued-token and token-revocation rows can be pruned in bounded batches with the explicit maintenance command:

`IDENTITY_PERSISTENCE=postgres IDENTITY_ALLOW_EXPIRED_STATE_PRUNE=true npm run maintenance:prune`

The command refuses `NODE_ENV=production`, requires the explicit opt-in flag, and defaults to batches of 500 rows per table. Set `IDENTITY_MAINTENANCE_BATCH_SIZE` to a value from 1 to 5000 when needed. It does not delete consent records or append-only audit events. Review the target database and backup state before running it.

Customer-owned production providers must implement their own retention and cleanup policy for expired protocol state and revocation records. Do not run this optional-adapter command against a customer production database.

## Production status

This service unit is a staging reference. It enables `PrivateDevices=true`; if an approved local HSM requires a device node, explicitly allow only that device with a reviewed `DeviceAllow=` rule and re-qualify the unit. Production startup remains blocked in code. Do not remove that gate or use `NODE_ENV=production` until customer-store conformance, distributed concurrency and revocation tests, KMS/HSM signing verification, rate-limit enforcement, network isolation, monitoring, backups/restore, disaster recovery, privacy/legal review and independent security testing have been approved. Passing CI or completing this guide does not constitute production approval.


## Container staging profile

A Dockerfile and Compose profile are provided for a self-hosted staging container. Run the following commands from the `apps/identity-core` directory:

- Set the provider-module read group: `export METADUSK_IDENTITY_GID=$(getent group metadusk-identity | cut -d: -f3)`.
- Build: `docker compose -f deploy/docker-compose.yml build`.
- Start: `docker compose -f deploy/docker-compose.yml up -d`.
- Inspect health: `docker compose -f deploy/docker-compose.yml ps`.
- Follow logs: `docker compose -f deploy/docker-compose.yml logs -f identity`.
- Stop: `docker compose -f deploy/docker-compose.yml down`.

The image uses a digest-pinned Node.js 24 Debian slim base, runs as the unprivileged `node` user, omits the optional PostgreSQL driver, runs the same self-hosted preflight before starting, and defines a local readiness health check. The base image digest is intentionally pinned; update it only through a reviewed security update and successful container CI. Compose sets a read-only root filesystem, a small no-exec temporary filesystem, drops Linux capabilities, enables no-new-privileges, limits process count, rotates container logs and allows a 30-second graceful stop.

Compose deliberately publishes the service only on host loopback (`127.0.0.1:8788`) for a host reverse proxy. Inside the container, `HOST=0.0.0.0` is allowed only because `IDENTITY_SELF_HOSTED_NETWORK_MODE=container` is explicitly set. Do not expose the container port publicly. The systemd profile continues to require loopback binding.

The Compose file reads `/etc/metadusk-identity/identity.env` and mounts `/etc/metadusk-identity` read-only. Compose adds the host `metadusk-identity` group as a supplementary group using `METADUSK_IDENTITY_GID`; keep provider modules root-owned and group-readable (for example `0640`) and their directory root-owned and group-traversable (for example `0750`), without granting group/world write access. The preflight checks file and parent-directory permissions. The example environment file's systemd network mode is overridden by the Compose profile; do not reuse the container network mode in the systemd unit.


## Additional runtime hardening qualification (Batch 06 candidate)

The systemd reference now targets systemd 252 or later and applies process/memory/CPU bounds in addition to its existing filesystem, namespace and privilege restrictions: MemoryHigh=768M, MemoryMax=1G, MemorySwapMax=0, CPUQuota=200%, TasksMax=128, LimitNPROC=128, LimitNOFILE=4096, LimitCORE=0, OOMPolicy=kill, ProtectProc=invisible, ProcSubset=pid and ProtectKernelLogs=true. These values are starting limits for a dedicated staging host; measure representative synthetic load and adjust only through a reviewed change. Do not weaken the read-only filesystem, no-new-privileges, empty capability set or unprivileged service account.

The Nginx reference now includes per-client request/connection limits, 429 responses, bounded header/body sizes, strict security headers and disables proxy request/response buffering, proxy caching and temporary response files. Include `metadusk-identity-rate-limits.conf.example` inside the Nginx `http {}` context before the server configuration; it defines the shared-memory zones used by the server block. The 30 requests/second, 60-request burst and 30 concurrent connections are example defaults, not universal values; tune for legitimate shared-IP/NAT traffic and test the expected authentication bursts.

If Nginx is directly internet-facing, `$remote_addr` is the client address. If it is behind Cloudflare or another proxy, configure the real-IP module only with the current official provider IP ranges and the provider's documented client-IP header; never trust arbitrary `X-Forwarded-For` values. Keep `proxy_set_header X-Forwarded-For $remote_addr` so the application receives the address Nginx actually verified. Keep the origin restricted to the trusted proxy/network and do not expose the Node listener publicly.

The API service still needs outbound HTTPS to its configured issuer and customer providers, so this profile does not claim a complete outbound destination allowlist. Enforce egress restrictions at the host/network boundary using the customer's approved DNS-aware egress proxy or maintained provider IP allowlists. No static provider IP allowlist is invented here. The example does not configure Cloudflare WAF, AWS security groups, host firewall, kernel audit, journald retention or external monitoring; those remain separate infrastructure qualification items.


The Compose profile also caps memory at 1 GiB, sets memory+swap equal to 1 GiB (no additional swap), caps CPU at two cores, limits open descriptors to 4096 and disables core dumps. These limits should be load-tested with the customer's approved synthetic workload before changing them.


### Host and edge prerequisites

- Use systemd 252 or later on a Linux host with unified cgroup v2 and the memory/CPU controllers enabled; the service unit's memory, swap and CPU controls depend on those facilities.
- Confirm the effective unit with `systemd-analyze security metadusk-identity.service` and `systemd-analyze verify /etc/systemd/system/metadusk-identity.service`. Treat the score as a review aid, not an approval; document every exception and verify the actual runtime behavior after installation.
- If Cloudflare fronts the origin, configure the reverse proxy real-IP module using only the current Cloudflare-published IPv4/IPv6 ranges and the documented `CF-Connecting-IP` header. Do not copy a stale range list into this repository, and do not trust arbitrary client-supplied forwarding headers. Restrict origin ingress to Cloudflare or the approved private network and use authenticated origin pulls/mTLS where the customer plan and topology support it.
- Configure Cloudflare WAF managed rules, DDoS protections, bot controls and rate limits separately in the customer's zone. These repository examples do not modify a Cloudflare zone or prove that a rule is active.
- Configure AWS security groups, network ACLs, host firewall and outbound egress controls separately. The API requires outbound HTTPS to its configured issuer and customer providers; use a customer-managed egress proxy or maintained allowlist, not an invented static range. Keep inbound Node access loopback-only.


## Metadusk first-party authority profile

Metadusk's own ecosystem uses `IDENTITY_AUTHORITY=metadusk`. In this mode, Metadusk Identity is the system of record for first-party accounts, password hashes, identity lifecycle, sessions, application registrations, organisation records and durable OAuth/OIDC state. The service uses its native PostgreSQL persistence implementation; it must not load customer identity or metadata adapters and must not silently fall back to in-memory persistence.

For isolated staging only, configure:

- `IDENTITY_AUTHORITY=metadusk`
- `IDENTITY_PERSISTENCE=postgres`
- `IDENTITY_AUTO_MIGRATE=true` (explicit staging-only migration opt-in)
- `IDENTITY_SIGNING_KEY_PROVIDER_MODULE` for a managed Ed25519 signer
- `IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE` for a distributed limiter
- `IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK=true`

The signing and rate-limiter modules remain externally operated dependencies; no AWS, Cloudflare storage, or paid infrastructure is provisioned by this profile. PostgreSQL must be an already approved, dedicated Metadusk identity database with TLS, restricted network access, backups and tested restore. Do not reuse TradeMate databases or credentials.

The existing first-party account service stores password hashes and session token digests in PostgreSQL. Native first-party MFA enrollment, encrypted authenticator-secret storage, recovery-token delivery and account-security workflows are not yet qualified by this profile. Until those capabilities are implemented and tested, do not claim first-party MFA/recovery readiness or expose this profile as a production identity service. The production startup gate remains in force.


### First-party account security dependencies

Metadusk authority requires an approved email delivery adapter exporting `createEmailDeliveryProvider()` with `sendPasswordReset`, `sendEmailVerification` and `healthCheck` methods. It also requires `IDENTITY_MFA_ENCRYPTION_KEY`, a base64url-encoded 32-byte secret supplied at runtime from an approved secret manager. Never commit the key or include it in logs.

The first-party account-security implementation stores only token digests, encrypts TOTP seeds with AES-256-GCM, expires enrollment and sign-in challenges, limits challenge attempts, and returns recovery codes only once. Password reset revokes active sessions. Email verification updates the first-party identity record. TOTP is currently supported; WebAuthn/passkeys are not yet implemented. The email adapter is an integration contract and must be connected to an approved Metadusk mail service before reset and verification flows are operational.


## First-party Metadusk DII staging container

The delegated customer-provider Compose profile above intentionally omits the optional PostgreSQL driver. Do not use it for Metadusk's first-party PostgreSQL-backed authority.

For the first-party staging authority, use the separate `Dockerfile.metadusk` and `deploy/docker-compose.metadusk.yml` profile:

1. Create `/var/lib/metadusk-identity` on the existing host, owned by UID/GID 1000 with mode `0700`; this is local disk on the already-approved non-production host, not a new AWS resource.
2. Prepare `/etc/metadusk-identity/identity.env` from `deploy/identity-metadusk.env.example`. It contains non-secret staging settings only.
3. The isolated `staging-bootstrap` container creates a dedicated random database password, MFA encryption key and Ed25519 staging signing key in that local directory. It runs without network access, emits no secret values, and refuses to run outside staging. The files are owner-only and persist across container restarts.
4. The DII PostgreSQL container reads its password from the protected local file. The DII identity container reads the MFA and signing keys from the same read-only mount. The database and Mailpit services share only the private internal Docker network with DII. No DII, database or mail-catcher port is published on the host.
5. From `apps/identity-core`, build with `docker compose -f deploy/docker-compose.metadusk.yml build`.
6. Start the isolated staging service with `docker compose -f deploy/docker-compose.metadusk.yml up -d`.
7. Confirm readiness with `docker compose -f deploy/docker-compose.metadusk.yml ps`, then run synthetic account, password-reset, email-verification and OIDC smoke tests. Mailpit is a local staging sink; it does not deliver real email.

This profile includes the optional `pg` driver required by first-party DII, explicitly selects `IDENTITY_AUTHORITY=metadusk`, and runs only in staging. It publishes the service on host loopback, uses a read-only root filesystem, drops Linux capabilities, disables additional swap, and retains bounded CPU, memory, process and descriptor limits. It does not provision PostgreSQL, create cloud resources, configure production secrets or remove the production startup gate. Use only a dedicated approved DII database; never use TradeMate infrastructure.
