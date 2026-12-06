# DII shared-host staging deployment record

**Recorded:** 2026-12-04  
**Status:** Staging deployed and smoke-tested; not a production release  
**Repository:** `Iamgetty/metadusk-identity`  
**Runtime application commit:** `b360ce07c7a10d7ba6c48b3ff827bdb9839af0fc`  
**Pull request:** [#80](https://github.com/Iamgetty/metadusk-identity/pull/80) — open, draft, unmerged

## Deployment

DII is running as a separate first-party service on the existing `metadusk-mts-nonprod` EC2 host in `eu-north-1`. The host is shared at the VM level only; the MTS containers were not replaced or reconfigured.

The DII staging stack contains:

- `metadusk-dii-identity`: first-party DII Node 24 service, 512 MiB memory limit
- `metadusk-dii-postgres`: dedicated PostgreSQL 17 container and local Docker data volume, 256 MiB memory limit
- `metadusk-dii-mailpit`: private staging-only email sink, 96 MiB memory limit
- `metadusk-dii-staging-bootstrap`: one-shot, network-disabled bootstrap that creates local staging-only database, MFA and Ed25519 signing secrets without emitting their values

The DII services use the `metadusk-dii-private` Docker network (`internal=true)). No service port is published on the host. The database is not shared with TradeMate or MTS. Mailpit does not deliver real email. The DII staging providers and local signing key are not approved production dependencies.

## Verification completed

- First-party DII image build and Docker Compose validation passed.
- Full verification-platform CI passed on the recorded branch head (workflow run `47292439390`).
- GitHub-hosted staging runtime smoke passed (workflow run `47292439241`).
- Host dependency qualification passed for PostgreSQL connection and migrations, Ed25519 signing, PostgreSQL rate-limit writes, and Mailpit SMTP health.
- Host API smoke passed for synthetic account registration, email verification, login, password recovery, re-login, TOTP MFA enrollment, account-deletion grace-period request and cancellation.
- DII identity, PostgreSQL and Mailpit containers reported healthy after deployment.
- Existing MTS production-qualification and parser-sidecar containers remained running; the MTS qualification container remained healthy.
- AWS NAT Gateway inventory in `eu-north-1` returned zero active/pending/deleting NAT Gateways.

All smoke identities and messages were synthetic. No live Smile ID jobs were submitted.

## Cost and isolation controls

No new EC2 instance, RDS instance, NAT Gateway, load balancer, EBS volume or other AWS infrastructure was provisioned. PostgreSQL uses a Docker volume on the existing host disk. Container memory and CPU are bounded. The DII network has no published ports and no external container egress.

## Production blockers — still open

1. **Cloudflare origin:** the connected Cloudflare account currently exposes only the `trademate.cfd` zone and TradeMate Worker domains. The `metadusk-identity` Worker has no bindings. No Metadusk domain or verified DII origin is connected. Do not route DII through the TradeMate zone.
2. **Production signing and MFA keys:** the current local file-backed Ed25519 key and generated MFA key are staging-only. Production key custody/rotation and approved provider modules remain unqualified.
3. **Email delivery:** Mailpit is a non-delivering staging sink. A production email provider and deliverability qualification remain outstanding.
4. **Recovery:** the PostgreSQL Docker volume survives container restart but is on the same host. No off-host backup, point-in-time recovery or independent restore exercise has been qualified. This staging arrangement is not disaster recovery.
5. **MTS independent review:** CI image-isolation qualification passed, but the independent parser-isolation/lifecycle and external security reviews remain open.
6. **Smile ID evidence:** project-owner confirmation that approval was granted is recorded. The signed approval artifact and exact country/product scope still need to be attached to the evidence bundle. No live provider activation has occurred.
7. **Release authorization:** PR #80 remains draft and unmerged. No production deployment or customer traffic cutover occurred.

The existing MTS host has an automatic shutdown policy and is a non-production, single-host environment. This deployment must not be described as production-ready or used for real identity data.


## Cloudflare private-origin integration progress (2026-12-04)

The Cloudflare Workers VPC path has now been provisioned for the existing account
subdomain `metadusk.workers.dev`; a custom domain is not required for this
Worker-to-private-service path.

- Public edge: `https://metadusk-identity.metadusk.workers.dev`.
- Dedicated Cloudflare Tunnel: `metadusk-identity-vpc`
  (`2223bd35-8b99-424b-961b-7c1e32d46ffb`).
- DII VPC Service: `metadusk-dii-identity-api`
  (`01a24093-3777-7cd0-9dc0-e818b99174e2`), HTTP
  `172.22.0.4:8788`.
- MTS VPC Service: `metadusk-mts-verification-api`
  (`01a24093-3b3f-7492-8339-6ad95914c235`), HTTP
  `172.21.0.2:8080`.
- Worker bindings `DII_BACKEND` and `MTS_BACKEND` are configured as VPC
  Service bindings. The Worker was redeployed with HTTP origin URLs matching
  the registered private HTTP ports.
- The live read-only host qualification confirmed DII identity/PostgreSQL/Mailpit
  are healthy on `metadusk-dii-private`; MTS API is healthy on
  `mts-parser-api-debian13-test`. Neither API has a host-published port.
- The two VPC Services target only the DII API and MTS API. PostgreSQL, Mailpit,
  and the network-none parser sidecar are not exposed.

**Connector activation remains outstanding:** the new named tunnel is currently
inactive and has no connections. The existing `metadusk-dii-cloudflared`
container is still a Quick Tunnel targeting DII only; it is not the new named
connector and must not be mistaken for a stable connection. The new connector
must be installed on the host and given network reachability to the two API
containers only. Until that happens, Worker `/health/ready` remains not ready
and API requests fail closed with 503.

This does not change the production blockers above. The runtime remains
non-production; MTS verification activation remains blocked by the
no-persistence release policy and independent qualification requirements.


## Secure connector bootstrap

The dedicated tunnel's token is intentionally not placed in a shell command, Docker
environment, source control, or SSM command output. A Standard-tier SSM Parameter
Store SecureString has been created at:

`/metadusk/nonprod/cloudflare/metadusk-identity-vpc-token`

It currently contains a setup placeholder, not the live tunnel token. The EC2 role
`MetaduskMTSNonProdSSMRole` has a separate least-privilege inline policy that allows
`ssm:GetParameter` and KMS decrypt only for this exact parameter and the AWS-managed
SSM key.

The fixed SSM Command document
`Metadusk-Install-Cloudflare-VPC-Connector-Document` is deployed. It reads the
SecureString to a root-only token file, rejects the placeholder, starts a restricted
`cloudflare/cloudflared` connector with `--token-file`, and attaches that connector
to only `metadusk-dii-private` and `mts-parser-api-debian13-test`. It publishes no
host ports and does not expose the database, Mailpit, or parser sidecar.

The document was executed once as a fail-closed validation. It correctly stopped
with exit code 42 because the parameter still contains the placeholder; no connector
container was created. Once the real token is securely entered into that parameter,
the same fixed document can be run to activate the tunnel. The token itself must
never be committed or printed in command output.


## Dedicated Cloudflare connector activation and live gateway verification (2026-12-04)

The setup placeholder was replaced directly from the Cloudflare API response; the tunnel
token was not exposed to the user, written to source control, or printed in command
output. It was stored as SecureString version 2 at
`/metadusk/nonprod/cloudflare/metadusk-identity-vpc-token`.

Fixed SSM installer execution succeeded:

- Command ID: `2f166675-5b95-49e7-bb41-d470ee654c21`.
- Connector container: `metadusk-identity-vpc-cloudflared`.
- Connector state: running.
- Docker networks: `metadusk-dii-private` and
  `mts-parser-api-debian13-test`, plus the default bridge.
- Published host ports: none.
- Cloudflare tunnel `metadusk-identity-vpc`: healthy, four active Cloudflare
  connections.
- Worker bindings: both `DII_BACKEND` and `MTS_BACKEND` are VPC Service bindings.

The live public gateway smoke test ran from the AWS host against
`https://metadusk-identity.metadusk.workers.dev`:

| Route | HTTP | Result |
|---|---:|---|
| `/health/live` | 200 | edge alive |
| `/health/edge` | 200 | both backend bindings present |
| `/health/ready` | 200 | DII ready and MTS ready |
| `/mts/health/ready` | 200 | MTS API ready; verification runtime explicitly disabled |

The MTS response's `verificationRuntime: disabled` is intentional and remains a
separate production activation gate. This test establishes network and API
readiness, not permission to run live identity-verification jobs.

The retired temporary DII Quick Tunnel container
`metadusk-dii-cloudflared` was stopped after the new path passed. Verification
confirmed it is stopped while the dedicated connector remains running. The
TradeMate tunnel and infrastructure were not used or changed.

This completes the DII/MTS private backend connectivity milestone for the
non-production environment. It does not by itself clear production signing-key,
email delivery, backup/recovery, independent review, provider evidence, retention,
or production release gates.


## Explicit MTS staging execution path — implementation added 2026-12-06

An explicit non-production entrypoint has been added to the release candidate: `npm run start:staging` (`dist/staging-server.js`). It requires `NODE_ENV=staging` and `METADUSK_VERIFICATION_STAGING_APPROVED=true`, rejects production Smile ID credentials, and requires explicit OIDC issuer plus country-coverage configuration. It uses the same reviewed runtime-composition function as the production entrypoint; the production `npm start` path remains forced to `NODE_ENV=production` and fail-closed.

This is a source-code milestone only. It has **not** been deployed or activated on the shared non-production backend. Before any host change, run the exact-head CI and staging smoke, review the generated image/command, confirm sandbox-only protected configuration and tenant/country approval metadata, then separately authorize the non-production rollout. The current MTS runtime must continue to report verification disabled until that rollout and its sandbox route qualification are complete.
