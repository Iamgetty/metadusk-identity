# Metadusk Identity — Current Launch Evidence (2026-12-05)

## Executive state

The DII/MTS implementation foundation is integrated into `main` through PR #80 (merge commit `cd2b630dbeded47bcb0a4bbeddabc258fd3273de`). This does not mean the services are production-launched.

The existing shared Metadusk Workers hostname is:

`https://metadusk-identity.metadusk.workers.dev`

DII serves at the root. MTS serves under `/mts/`. No TradeMate hostname is used for this shared entry point.

## Live non-production smoke evidence

The existing non-production host and Cloudflare gateway were checked on 2026-12-05:

| Endpoint | Result |
|---|---|
| `/.well-known/openid-configuration` | HTTP 200; issuer and endpoints use the shared Metadusk hostname |
| `/oauth2/jwks` | HTTP 200; key identifier is staging-prefixed |
| `/health/live` | HTTP 200 |
| `/health/ready` | HTTP 200; DII and MTS backends ready |
| `/mts/health/live` | HTTP 200 |
| `/mts/health/ready` | HTTP 200; product catalogue ready, verification runtime disabled |

The DII staging issuer was corrected to the shared hostname in the existing non-production environment. The old environment file was backed up with root ownership and mode 0600. Only the DII identity container was recreated; it returned healthy. The configuration change is tracked in PR #126 and must be reviewed before merging its repository templates.

The JWKS key identifier remains staging-prefixed. These checks are staging evidence only, not production signing-key, database, backup or recovery qualification.

## AWS production resource inventory — eu-north-1

A fresh read-only inventory on 2026-12-05 found:

| Resource | Current result | Launch implication |
|---|---|---|
| EC2 | `metadusk-mts-nonprod` and a separate TradeMate staging host | No dedicated Metadusk production DII/MTS runtime identified |
| RDS | `trademate-db`, PostgreSQL 18.1, available, private, encrypted and tagged TradeMate / Staging | Explicitly selected by the user as the customer-owned DII first-customer staging integration target; not a Metadusk-owned database and never used by MTS |
| S3 | No buckets | No Metadusk backup/evidence bucket available |
| AWS Backup | No backup plans | No qualified automated backup plan |
| KMS aliases | TradeMate DB alias and AWS-managed aliases; no Metadusk production alias | No qualified DII production key alias |
| SES identities | Only `founder@trademate.cfd` | Not a Metadusk sender identity; do not reuse |
| CloudWatch alarms | No metric, composite or log alarms | No production alert qualification |

The inspection was limited to `eu-north-1`. It does not assert that no resources exist in other regions. Some Lambda and CloudFormation inventory operations in other regions are denied by an AWS Organizations service-control policy.

## Smile ID

- The production secret's structure was validated previously without displaying credential values.
- No successful authenticated production V3 token or ID-status response has been recorded.
- A prior production authentication attempt returned HTTP 403. The exact cause is unresolved.
- The currently identified non-production EC2 host egresses through an automatically assigned public IPv4 address, not an Elastic IP. It is not a durable production allowlist address.
- The V3 token API specification documents 400/401/415/500 responses, not 403. The V3 Basic KYC synchronous endpoint documents 403 for product/ID-type authorization, source-IP allowlisting and production access. Provider confirmation is required before activation.
- PR #125 adds environment-aware V3 token support and an authenticated ID-status client, with synthetic tests. It does not submit a live token request, ID-status query or verification job.

## DII email relay domain boundary

The DII email relay still has an outstanding Metadusk-domain issue:

- `apps/identity-core/cloudflare/metadusk-dii-email-relay.mjs` hardcodes the AWS workload OIDC issuer as `https://dii-aws-oidc.trademate.cfd/aws-email-oidc` and derives its JWKS URL from that issuer.
- The dedicated Cloudflare tunnel currently has separate `dii-aws-oidc.trademate.cfd` and `dii-aws-oidc-token.trademate.cfd` ingress rules; the token route has an Access audience restriction.
- This is not the DII/MTS shared application hostname, but it still uses a TradeMate domain for Metadusk infrastructure and must be migrated before DII launch.
- The shared-host path shape is confirmed by the live DII backend router: `/aws-email-oidc/.well-known/openid-configuration`, `/aws-email-oidc/jwks` and `/aws-email-oidc/token` route to DII at the existing shared hostname. The live edge Worker forwards `Cf-Access-Jwt-Assertion` because it copies incoming headers and does not strip that header.
- Cloudflare documents path-based Access protection for a specific `workers.dev` hostname/path. A new self-hosted Access application can therefore protect only `metadusk-identity.metadusk.workers.dev/aws-email-oidc/token`, preserving public DII root/JWKS and MTS `/mts/` paths.
- [PR #128](https://github.com/Iamgetty/metadusk-identity/pull/128) implements the code/template side of this migration and fails closed unless the exact shared Metadusk issuer is configured. It is stacked on PR #126 and remains open, unmerged and awaiting independent review.
- The new Access application/audience and runtime configuration have not been created. Do not remove the existing tunnel routes or Access application until the shared-host JWKS, Access denial and authorized service-token token request are verified end to end.
- No tunnel, Access application, DNS, relay Worker deployment or email configuration was changed during this work.

The relay remains test-only: the Worker source fixes the sender to `onboarding@resend.dev` and the recipient to `delivered@resend.dev`. This is not production email delivery.

## MTS

- The customer-owned source resolver and sandbox Basic KYC adapter are in PR #124, open and unmerged, with independent review requested.
- The MTS executable forces production launch policy and leaves production verification disabled under the current no-persistence release gate.
- MTS remains stateless and database-free. No bypass of the release gate is approved.
- The asynchronous callback relay is also disabled in production under the current gate. Do not enable it until the exact production stateless callback path and independent qualification are approved.
- The existing host is non-production and carries sandbox Smile ID credentials only.

## DII

- The running DII service is staging, with a local PostgreSQL container and staging signing keys.
- The shared issuer correction is in PR #126; its CI passed, but the PR is open and unmerged.
- Production DII database, signing-key custody, MFA encryption-key custody, email delivery, backup/restore and recovery evidence remain outstanding.

## AWS operator boundary

- The active connector principal is `AccountFullAccessRole` with `AdministratorAccess`.
- No IAM Identity Center instance and no named restricted operator principal were found.
- `MTS-ReadOnly-Qualification-Document` exists in `eu-north-1`, version 1, status Active, with SHA-256 `2e1541de049fc0fcf03c337f93b00cf80c0360d9598a41ecc3a0ad739d5af609`.
- The document has not been executed on the host. Do not run it through the broad administrator principal.
- MTS-HQ-038 and MTS-HQ-040 remain open until a named restricted role, trust policy, permissions boundary, connector switch and live negative-access tests exist.
- MTS-HQ-039 remains open pending explicit approval of Run Command output access/retention and Session Manager logging policy.
- The staging issuer correction was executed through SSM using the broad administrator principal. This is an operational exception recorded in PR #126. No further host commands should run until the restricted operator boundary is established.

## Current implementation PRs

- PR #121 — public Smile ID catalogue qualification; open.
- PR #122 — Basic KYC result-normalization tests; open.
- PR #123 — customer-owned source-resolution boundary; open.
- PR #124 — customer source resolver and sandbox Basic KYC adapter; open, independent review requested.
- PR #125 — production-capable V3 authentication and ID-status client; CI passed, open, independent review requested.
- PR #126 — DII shared issuer correction; CI passed, open, independent review requested.

## Release decision

**Not production-ready.** Do not enable provider routes, submit real verification jobs, route customer traffic or deploy production services until:

1. Smile ID confirms the 403 cause, production access and exact product/ID-type entitlements.
2. A secure, approved production egress and credential-execution path exists.
3. MTS customer resolver/provider code receives independent review and exact-head qualification.
4. MTS no-persistence, callback and abuse-control release gates are independently accepted.
5. DII production database, keys, email, backups and recovery are qualified.
6. The named AWS operator boundary and output-retention policy are deployed and tested.
7. Exact-artifact release and rollback evidence is complete.

No new paid infrastructure was created for this evidence refresh.

## 2026-12-06 — TradeMate first-customer update

The prior statement that TradeMate RDS must not be reused for DII is superseded by the user's explicit decision to use TradeMate as DII's first customer. The existing TradeMate staging RDS instance is the customer-owned integration target; DII must connect only through the reviewed customer adapters and a dedicated least-privilege database principal. DII remains database-free when this optional integration is not configured. MTS remains zero-database and must never connect to TradeMate PostgreSQL.

Fresh read-only AWS observations:
- `trademate-db` is PostgreSQL 18.1, `available`, private, encrypted, 20 GiB, with one-day backup retention and deletion protection enabled.
- TradeMate staging backend EC2 and MTS non-production EC2 are running; both SSM agents report online.
- Five KMS keys were discovered and described; all are symmetric encryption keys. No Ed25519 `ECC_NIST_EDWARDS25519` / `SIGN_VERIFY` key was identified.
- No ElastiCache cache cluster was returned. The existing TradeMate PostgreSQL distributed rate-limiter adapter is the selected first-customer path; Redis/Valkey is not an additional prerequisite.

The TradeMate repository contains customer-controlled migrations 063 (authentication adapter functions), 064 (distributed rate-limit counters) and 065 (metadata/OAuth state). Their presence in GitHub does not prove they are applied to the live staging RDS database. The live schema, role grants, DII-to-RDS network path and TLS/secret injection remain unverified. Do not run migrations from DII or access TradeMate production data.

The DII candidate adds `npm run conformance:trademate-auth` for the TradeMate authentication adapter, guarded to staging/test and reserved synthetic `.invalid` accounts. It complements the existing metadata and rate-limiter conformance runners. These commands have not yet been run against the actual RDS instance.

PR #141 is open, not draft and unmerged at head `54c71e37781f0d22409844eda3fb443540eccd6a`. Exact-head Verification platform CI run `47692617695` and Identity staging runtime smoke run `47692617693` passed. No submitted reviews or inline review threads are recorded.

No AWS or Cloudflare resources, secrets, DNS, tunnels or Worker bindings were changed. No database migration or host command was run. No deployment or production activation occurred.


### TradeMate RDS private-network reachability — 2026-12-06

The DII/MTS tunnel connector originates from the MTS non-production EC2 host in VPC `10.80.0.0/16`; the TradeMate staging RDS instance is in VPC `172.31.0.0/16`. AWS read-only inspection found no VPC peering connections or Transit Gateway attachments. The RDS security group allows TCP 5432 only from the TradeMate backend EC2 security group. The current DII/MTS workload therefore has no verified network path to the customer database.

This is a live integration blocker, not a missing code adapter. It requires TradeMate customer-owner approval for a private network route and narrowly scoped RDS ingress from the DII workload. No public RDS exposure or infrastructure changes were made.


### Cloudflare and GitHub CI — 2026-12-06

Cloudflare read-only inspection:
- The `metadusk-identity` Worker has separate `DII_BACKEND` and `MTS_BACKEND` VPC service bindings.
- Both the `metadusk-identity-vpc` and `trademate-aws-staging` tunnels report healthy with four active connections each.
- The DII email OIDC tunnel origin resolves to `metadusk-dii-identity:8788` on the MTS non-production host. Tunnel health is not proof of customer database connectivity.

GitHub exact-head verification for PR #141 head `dd61f056a7760731c49c8dee66a0e5ddd458ce28`:
- Verification platform CI run `47695851132`: passed.
- Identity GitHub-hosted staging runtime smoke run `47695851145`: passed.
- The first-party PostgreSQL integration tests and new TradeMate conformance CLI safety tests passed in CI. The TradeMate conformance runner itself has not yet been executed against the live TradeMate RDS.


### DII container network isolation — 2026-12-06

The first-party DII Compose profile places the Identity service only on the internal `metadusk-dii-private` Docker network. Its email egress is routed through a separate restricted proxy. Therefore a VPC peering connection and RDS security-group rule alone are insufficient for the current direct PostgreSQL adapter. A DII-only, destination-restricted database egress path is also required. MTS must remain excluded from this path and DII must not gain unrestricted internet egress. No Compose or AWS networking changes were made.


### TradeMate customer-mode and AWS signing identity — 2026-12-06

The first-party Compose profile `docker-compose.metadusk.yml` is not the TradeMate customer profile: it sets `IDENTITY_AUTHORITY=metadusk`, `IDENTITY_PERSISTENCE=postgres`, and local migrations. Runtime code rejects customer-owned authentication/metadata modules in that mode. TradeMate integration requires the customer authority profile with memory persistence, no automatic migrations, and the existing TradeMate adapters. Cloudflare's DII tunnel origin name matches the first-party profile's container name, but the active host Compose configuration has not been inspected; do not infer it from the route alone.

The MTS EC2 instance profile uses `MetaduskMTSNonProdSSMRole`, which has SSM core permissions, read access to the Smile ID sandbox secret and access to read/decrypt the Cloudflare tunnel token. It has no KMS `Sign` permission. No Ed25519 KMS signing key was identified. Do not add DII signing permission to the shared MTS role; use a DII-only temporary credential source for the KMS adapter, with EC2 metadata fallback disabled until that source exists.


### TradeMate lifecycle-state correction and final CI — 2026-12-06

The DII customer adapter now handles TradeMate's actual `users.status` values: `pending` resolves as unavailable; `active`, `suspended` and `closed` map to supported customer identity states. Regression tests cover all four.

Latest implementation code head `9000dd4882355a3dfd3b947b1c216bb026d40572` passed Verification platform CI run `47697448211` and Identity staging runtime smoke run `47697448187`. Both runs completed successfully, including Identity Core tests, PostgreSQL integration, CLI safety, MTS isolation, parser architectures, SDK/CLI, OIDC/JWKS and synthetic authentication/session/revocation.


### Non-production TradeMate AWS foundation — 2026-12-06

- Active VPC peering: `pcx-09061511f52e66112`, between DII/MTS VPC `10.80.0.0/16` and TradeMate RDS VPC `172.31.0.0/16`; DNS resolution enabled.
- Route tables: DII host `rtb-01a9f024579c3c363` routes `172.31.0.0/16` to the peer; TradeMate `rtb-0598c01fa01b8c646` routes only `10.80.1.0/24` back to the peer.
- Security groups: DII host `sg-0cd149c7d254fdb7f` permits TCP 5432 egress only to TradeMate VPC; RDS `sg-0b8c91288a83085e3` permits TCP 5432 from DII host `10.80.1.64/32` in addition to existing TradeMate backend access.
- DII host resolved the RDS hostname privately and completed a TCP 5432 connectivity probe.
- Official AWS RDS global CA bundle installed at `/etc/metadusk-identity/certs/rds-global-bundle.pem`.
- KMS keys: active `955c650e-8648-4f9d-b093-8bf6596dacb1`; next `88359264-f3ea-4b5c-b19b-37a1032c87b7`. Both are enabled `ECC_NIST_EDWARDS25519` `SIGN_VERIFY` keys tagged to `trademate-staging`.
- DII-only role `MetaduskDIITradeMateKmsSignerRole` trusts only the existing OIDC provider with audience `sts.amazonaws.com` and subject `metadusk-dii-identity`; it can describe/read public key metadata and sign only with those keys using `ED25519_SHA_512`. MTS EC2 role unchanged.
- DII-only proxy and customer Compose profile are being validated in PR #142 before folding into PR #141. No service cutover or database migrations performed.
- The TradeMate application DB role visibility check found `trademate_app` and `trademate_worker`; it did not find `trademate_identity` or `trademate_identity_login`. The app role cannot read the migration registry. The actual 063–065 migration state and migration-role state must be confirmed by TradeMate's protected migration workflow.


### Dedicated DII customer secret — 2026-12-06

Created placeholder secret `trademate/staging/dii-identity` (empty JSON; no credential values). Created `MetaduskDIITradeMateCustomerSecretReaderRole` with DII-only OIDC trust and only `secretsmanager:GetSecretValue` on the exact secret. Added `secretsmanager:PutSecretValue` for that exact secret to the existing TradeMate staging publish role. TradeMate PR #391 is merged to main at `9a780cace72897368612cb5505377ec885634324`. Its protected staging credential workflow now sets the DII login password and populates the secret after role bootstrap; it has not been manually dispatched. The DII repository now includes a root-only host sync script that uses the DII OIDC key and temporary credentials to write the three-field customer env file without logging secret values. No secret value or DB password has been written.


### Latest non-production verification — 2026-12-06

TradeMate PR #391 merged at `9a780cace72897368612cb5505377ec885634324`. Its required PR checks passed, including SAST/SCA/secrets, PostgreSQL 16/18 role/RLS, database migration integration, browser acceptance and Cloudflare Worker build/runtime. It patches vulnerable lockfile dependencies `cross-spawn` 7.1.0 → 7.1.2 and `minimatch` 11.0.9 → 11.0.10. The ten protected staging-workflow required checks on the post-merge main SHA are running.

The dedicated DII secret remains an empty placeholder: `arn:aws:secretsmanager:eu-north-1:661406600284:secret:trademate/staging/dii-identity-uggRYP`. Its reader role is `arn:aws:iam::661406600284:role/MetaduskDIITradeMateCustomerSecretReaderRole`. The TradeMate identity login password and TOTP key have not been written.

Cloudflare's latest read-only check found both `metadusk-identity-vpc` and `trademate-aws-staging` tunnels healthy with one active connection each. The `metadusk-identity` Worker still has separate DII and MTS VPC service bindings; the DII OIDC metadata/JWKS/token routes target `metadusk-dii-identity:8788`, preserved by the customer Compose profile.

No staging database migrations or role/password changes have run, no secret values have been populated, and no DII service cutover or production change has occurred.


### DII host runtime preparation — 2026-12-06

Installed official Node v24.22.1 Linux x64 on the non-production DII host after verifying the vendor checksum. Runtime is available at `/opt/node24/bin/node` and `/usr/local/bin/node-24`; AWS CLI v2.38.0 is present. No default system Node alias was added and no service was restarted. The customer secret sync utility has not been run because `trademate/staging/dii-identity` remains an empty placeholder.
