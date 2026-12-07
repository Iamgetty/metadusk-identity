# DII provider staging qualification runbook

Status: executable procedures documented; live provider qualification is **not complete** until each report is produced against isolated customer staging resources.

This runbook is for optional DII provider adapters only. TradeMate has been selected as DII's first customer. Its existing AWS RDS instance `trademate-db` is the customer-owned staging integration target; it is not a Metadusk-owned database. Use only an isolated synthetic TradeMate staging tenant and never production customer data. Do not create another database for this integration. MTS remains stateless and database-free, and DII's database-free mode remains supported.

## Qualification rules

- Use a dedicated customer-owned staging environment and reserved synthetic tenant IDs beginning `mdi-conformance-`.
- Use synthetic identities and test clients only. Never authenticate with a real person's account or submit real identity documents.
- Run with Node.js 24 or newer, from the repository's `apps/identity-core` directory.
- Apply the supplied PostgreSQL schema manually as the customer database owner. Runtime startup and conformance runners do not apply migrations.
- Supply secrets through the customer's approved secret manager or protected local environment. Never put secret values in Git, issue comments, PR text, logs, or evidence artifacts.
- Capture the redacted JSON report, commit SHA, timestamp, environment label, provider version/configuration identifier, and operator approval. Do not capture tokens, client secrets, database URLs, private keys, personal data, or raw identity evidence.
- A successful command qualifies only the tested staging configuration. It does not authorize production activation.

## 0. Common setup

```sh
cd apps/identity-core
node --version # must be >= 24
npm ci
npm test
```

Set `NODE_ENV=staging` and the reserved synthetic tenant. Keep provider credentials outside shell history where possible; use the organization's secret manager injection mechanism.

## 1. TradeMate first-customer integration (staging only)

The TradeMate repository already contains the customer-side integration migrations and DII contains the matching adapters. The live AWS inventory confirms that `trademate-db` is PostgreSQL 18.1, available, private, encrypted and tagged TradeMate/Staging. This confirms the resource exists; it does **not** prove that the customer migrations, role grants or DII network access are present.

Customer-side prerequisites (TradeMate database owner approval required):
- Confirm this is the isolated TradeMate staging database, not production.
- Review and apply the existing TradeMate migrations `063_customer_identity_authentication_adapter.sql`, `064_customer_identity_distributed_rate_limit.sql` and `065_customer_identity_metadata_oauth_state.sql` through TradeMate's normal migration process. Do not run these from DII and do not auto-migrate.
- Confirm the reviewed role bootstrap provisions `trademate_identity` as NOLOGIN and `trademate_identity_login` as LOGIN/NOINHERIT, with membership only in the capability role and no superuser, create-role, create-db or BYPASSRLS privileges.
- Confirm the role grants from migrations 063–065 are present. Do not use `trademate_app`, an administrator login or a database superuser.
- Current verified topology (read-only AWS inventory and live TLS probe, 2026-12-07): the DII/MTS host is in VPC `10.80.0.0/16`; TradeMate RDS is in VPC `172.31.0.0/16`. An active VPC peering connection exists, with the DII subnet route to `172.31.0.0/16` and the RDS subnet route to the DII host subnet `10.80.1.0/24`. The RDS security group permits TCP 5432 from the DII host security group and the DII host private IP `10.80.1.64/32`. A direct PostgreSQL TLS 1.3 STARTTLS handshake from the DII host passed certificate-chain and hostname verification using the installed RDS global CA bundle.
- The customer Compose profile keeps PostgreSQL access behind its dedicated `dii-db-egress` proxy and separate internal Docker network. The Identity container is not given direct unrestricted egress; MTS is not attached to the customer database network.
- The private route and narrow RDS ingress are already present in staging; do not recreate them or broaden the security-group rule. Keep the existing DII-only egress proxy boundary. Do not attach MTS to the database path, expose RDS publicly, open 5432 to a broad CIDR, or change routes/security groups without separate approval.
- Inject the customer connection and existing TradeMate TOTP encryption key through the approved secret manager. Require PostgreSQL TLS `verify-full` and the current RDS CA certificate.

Deployment mode boundary:
- TradeMate customer mode must use `IDENTITY_AUTHORITY=customer`, `IDENTITY_PERSISTENCE=memory`, `IDENTITY_AUTO_MIGRATE=false`, and the customer database authentication/metadata/rate-limiter modules below. DII must not create or own a local identity database for this customer mode.
- `apps/identity-core/deploy/docker-compose.metadusk.yml` is a separate first-party Metadusk-authority profile. It sets `IDENTITY_AUTHORITY=metadusk`, requires local PostgreSQL and automatic staging migrations, and the runtime explicitly rejects customer-owned authentication/metadata adapters in that mode. Do not use that profile for TradeMate customer mode.
- The current non-production host was inspected read-only: the active DII container is `metadusk-dii-identity` on the existing private network, alongside a separate restricted email-egress proxy and the existing MTS qualification containers. Cloudflare's DII tunnel origin remains `metadusk-dii-identity:8788`. The TradeMate customer Compose profile uses a different container name and must not claim this alias until its isolated staging conformance passes and a controlled staging cutover is scheduled. Preserve the existing hostname and route.

DII adapter modules:
- Authentication: `apps/identity-core/adapters/trademate-customer-database-auth.mjs`
- Metadata/OAuth state: `apps/identity-core/src/trademate-postgres-metadata-store.mjs`
- Distributed account-security limiter: `apps/identity-core/src/trademate-postgres-rate-limiter.mjs`

Required environment:
- `NODE_ENV=staging`
- `IDENTITY_PERSISTENCE=memory`
- `IDENTITY_CUSTOMER_TENANT_ID=mdi-conformance-<unique>`
- `IDENTITY_CUSTOMER_PROVIDER_MODULE=` (empty; do not configure both customer auth modes)
- `IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE=/app/adapters/trademate-customer-database-auth.mjs`
- `IDENTITY_CUSTOMER_METADATA_STORE_MODULE=/app/src/trademate-postgres-metadata-store.mjs`
- `IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE=/app/src/trademate-postgres-rate-limiter.mjs`
- `TRADEMATE_IDENTITY_DATABASE_URL`, `TRADEMATE_IDENTITY_PGSSLMODE=verify-full`, and `TRADEMATE_IDENTITY_PGSSLROOTCERT` supplied securely.
- `IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY` supplied securely from TradeMate's existing key custody. This key is present in the DII process memory during local TOTP verification; use a customer-controlled remote verifier instead if TradeMate does not approve that trust boundary.

The AWS Secrets Manager secret `trademate/staging/dii-identity` must contain these exact JSON field names (values are never written to source control or printed):

```json
{
  "TRADEMATE_IDENTITY_DATABASE_URL": "postgresql://trademate_identity_login:<url-encoded-strong-password>@dii-db-egress:5432/trademate",
  "IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY": "<64-hex-character-customer-key>"
}
```

The database URL must use the dedicated `trademate_identity_login` principal, the fixed internal `dii-db-egress` hostname, and a password of at least 32 characters. Do not put an administrator, application, or migrator connection in this secret. The DII-only installer validates the URL and key format and writes a root-owned mode-0600 runtime file.

Authentication conformance uses a dedicated synthetic account whose email ends in `.invalid`. Never use an existing TradeMate user:
- `IDENTITY_TRADEMATE_AUTH_CONFORMANCE_APPROVED=true`
- `IDENTITY_ALLOW_CONFORMANCE_WRITES=true`
- `IDENTITY_TRADEMATE_CONFORMANCE_EMAIL`, `IDENTITY_TRADEMATE_CONFORMANCE_SUBJECT`, and `IDENTITY_TRADEMATE_CONFORMANCE_PASSWORD` injected securely.
- If the synthetic account has MFA enabled, inject its current test-only `IDENTITY_TRADEMATE_CONFORMANCE_TOTP_CODE` securely.

Run from `apps/identity-core`:
```sh
npm run conformance:trademate-auth
npm run conformance:metadata
npm run conformance:rate-limiter
```

The authentication runner verifies the synthetic account's TradeMate scrypt credential, customer-owned MFA/session issuance, persisted session validation and revocation. It creates and revokes only the reserved synthetic session and emits a redacted report. For metadata conformance also set `IDENTITY_ALLOW_CONFORMANCE_WRITES=true`, `IDENTITY_CONFORMANCE_TEST_IDENTITY_ID` and `IDENTITY_CONFORMANCE_TEST_CLIENT_ID` to the reserved synthetic fixtures. For rate-limiter conformance also set `IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES=true`, `IDENTITY_CONFORMANCE_RATE_LIMITER_MODULE` to the TradeMate rate-limiter module path, and the reserved `IDENTITY_CONFORMANCE_TENANT_ID` / `IDENTITY_CONFORMANCE_RATE_LIMIT_SUBJECT`. Metadata and rate-limiter runners exercise the same customer-owned database from separate processes, including cross-process atomicity and restart durability. A green local/unit test is not a live-provider pass: retain the redacted reports and provider-side evidence after running against the actual isolated RDS staging database.

The TradeMate PostgreSQL rate-limiter adapter is the selected first-customer path. Redis/Valkey is an alternative adapter, not an additional prerequisite; do not provision Redis just to satisfy this runbook.

## 2. Generic customer-owned PostgreSQL metadata store (non-TradeMate adapters)

Preconditions:
- Dedicated customer-owned staging PostgreSQL database with TLS certificate verification.
- Customer DB owner has manually applied `apps/identity-core/sql/customer-metadata-store.sql`.
- Dedicated non-superuser runtime login role, no `BYPASSRLS`, mapped to exactly one synthetic tenant in `dii_customer_metadata_tenant_access`.
- Runtime role has SELECT on the tenant mapping table and CRUD on `dii_customer_metadata`, but cannot alter the mapping.
- No shared application role across tenants.

Required environment:
- `IDENTITY_CUSTOMER_METADATA_STORE_MODULE` set to the trusted absolute path of the provider factory module used by the conformance runner.
- `IDENTITY_CUSTOMER_TENANT_ID=mdi-conformance-<unique>`
- `IDENTITY_CUSTOMER_METADATA_DATABASE_URL` supplied securely.
- `IDENTITY_ALLOW_CONFORMANCE_WRITES=true`
- `IDENTITY_CONFORMANCE_TEST_IDENTITY_ID` must be a tenant-bound `mdi_ext_...` identity whose subject is `synthetic-...` or `conformance-...`.
- `IDENTITY_CONFORMANCE_TEST_CLIENT_ID=mdi_app_conformance_<unique>`

Run:

```sh
npm run conformance:metadata
```

Pass criteria: provider health check, tenant-bound access, isolation, state/registry contract checks, atomic one-time operations, and cleanup all pass. Record the report and verify the synthetic fixture rows are removed or expired under the test's cleanup contract.

## 3. OIDC authorization-code provider

Preconditions:
- Customer staging OIDC issuer with discovery, authorization, token, JWKS and userinfo endpoints; authorization-code + PKCE S256; RS256 ID tokens.
- Dedicated synthetic test account and client; callback registered exactly as the local loopback URI below.
- PostgreSQL metadata store already qualified or independently verified for the same synthetic tenant.
- Operator can open the printed authorization URL in a browser on the machine running the command.

Required environment:
- `NODE_ENV=staging`
- `IDENTITY_OIDC_CONFORMANCE_APPROVED=true`
- `IDENTITY_OIDC_ALLOW_LOOPBACK_REDIRECT=true`
- `IDENTITY_CUSTOMER_TENANT_ID=mdi-conformance-<unique>`
- `IDENTITY_OIDC_CONFORMANCE_EXPECTED_SUBJECT=<synthetic-subject>`
- `IDENTITY_OIDC_REDIRECT_URI=http://127.0.0.1:<port>/callback`
- OIDC issuer/client settings and the customer-owned metadata DB connection as documented in `DII-CUSTOMER-PROVIDER-ADAPTERS.md`.

Run:

```sh
npm run conformance:oidc-provider
```

Open the authorization URL printed by the runner and authenticate only with the synthetic account. Do not paste the URL or callback parameters into tickets or chat.

Pass criteria: authorization-code exchange, PKCE S256, one-time state, nonce, ID-token signature/claims, userinfo subject match, durable session verification, DII session revocation, and synthetic identity cleanup. The runner is interactive and has a five-minute callback timeout.

## 4. AWS KMS Ed25519 signing provider

Preconditions:
- Customer-owned AWS staging account and dedicated DII workload role. The non-production DII role `MetaduskDIITradeMateKmsSignerRole` has been created with a federated trust policy for the existing AWS OIDC provider, audience `sts.amazonaws.com`, and subject `metadusk-dii-identity`. It is separate from the MTS EC2 role.
- Pre-provisioned, enabled KMS key(s) using `ECC_NIST_EDWARDS25519` and `SIGN_VERIFY`.
- Exact tenant, namespace and purpose tags documented in `DII-CUSTOMER-PROVIDER-ADAPTERS.md`.
- IAM limited to key-scoped DescribeKey, GetPublicKey, ListResourceTags and Sign. Runtime must not have CreateKey or ScheduleKeyDeletion.
- Test rotation key is pre-provisioned and included in the verify key set before the run.

Required environment:
- `NODE_ENV=staging`
- `IDENTITY_ALLOW_CONFORMANCE_SIGNING=true`
- `IDENTITY_ALLOW_CONFORMANCE_ROTATION=true`
- `IDENTITY_CONFORMANCE_TENANT_ID=mdi-conformance-<unique>`
- `IDENTITY_CONFORMANCE_SIGNING_KEY_NAMESPACE` exactly equal to the synthetic tenant.
- `IDENTITY_SIGNING_KEY_PROVIDER_MODULE` set to the trusted absolute path of the provider factory module.
- AWS region, active key ID, verify key IDs, and optional pre-provisioned next key ID supplied securely.
- `IDENTITY_KMS_WEB_IDENTITY_ROLE_ARN` set to the DII-only role; `IDENTITY_AWS_WORKLOAD_ISSUER` and the owner-only P-384 workload signing key path; `IDENTITY_KMS_STS_PROXY_URL=http://dii-db-egress:8443/sts/AssumeRoleWithWebIdentity`; `AWS_EC2_METADATA_DISABLED=true`.
- The DII workload exchanges a short-lived OIDC token with subject `metadusk-dii-identity` for temporary STS credentials through the fixed internal egress proxy. Set `IDENTITY_AWS_WORKLOAD_ACCESS_KEYS_URL=http://dii-email-egress:8080/access/certs` so DII obtains Cloudflare Access JWKS through the existing restricted email egress proxy rather than direct internet access. The MTS EC2 instance profile is not used and receives no KMS permissions. Do not create long-lived access keys.

Run:

```sh
npm run conformance:signing
```

Pass criteria: provider health, key metadata/tag validation, signing and local signature verification, public-key retrieval, rotation to the pre-provisioned key, and verification across the configured key set. This command does not create or mutate AWS keys. Record the key ARNs/IDs in restricted evidence storage, not in public logs.

## 5. Redis / Valkey distributed rate limiter (alternative to TradeMate PostgreSQL)

Preconditions:
- Customer-owned staging Redis/Valkey endpoint reachable over TLS (`rediss://`) with certificate verification.
- Dedicated ACL identity restricted to the adapter's required counter, TTL and scripting operations.
- Dedicated synthetic tenant and test subject.
- The rate-limit HMAC key is 32-byte base64url and stored only in the customer's secret manager.

Required environment:
- `NODE_ENV=staging`
- `IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES=true`
- `IDENTITY_CONFORMANCE_TENANT_ID=mdi-conformance-<unique>`
- `IDENTITY_CONFORMANCE_RATE_LIMIT_SUBJECT=synthetic-<unique>`
- `IDENTITY_CONFORMANCE_RATE_LIMITER_MODULE` set to the trusted absolute path of the provider factory module.
- `IDENTITY_RATE_LIMIT_REDIS_URL=rediss://...`
- `IDENTITY_RATE_LIMIT_HMAC_KEY` supplied securely.
- `IDENTITY_RATE_LIMIT_TENANT_ID` equal to `IDENTITY_CUSTOMER_TENANT_ID`.

Run:

```sh
npm run conformance:rate-limiter
```

Pass criteria: health check, atomic subject/IP limit behavior, two independent worker processes sharing state, restart persistence, and fail-closed behavior. Verify that the synthetic test keys expire under the configured TTL and do not contain raw identifiers.

## 6. Evidence and release gate

For each provider, store a signed or access-controlled evidence record containing:
- Repository commit SHA and provider adapter version.
- UTC start/end timestamps and staging environment identifier.
- Synthetic tenant identifier and non-sensitive provider configuration identifiers.
- Exact command and exit status.
- Redacted conformance JSON report and any relevant provider-side audit event IDs.
- Operator identity/approval according to the customer's internal process.

A provider is not qualified if its command was not run against the actual isolated staging provider, if any check failed, or if evidence is missing. Unit tests, mocks, GitHub CI, and local emulators are supporting evidence only.

Production remains blocked pending real-provider staging reports for the selected customer profile, independent security/privacy review, legal/privacy acceptance, documented operational ownership and recovery/rotation exercises, and explicit written production authorization. For TradeMate, the customer-owned PostgreSQL adapter can provide metadata and distributed rate limiting; Redis/Valkey is not separately required if the TradeMate PostgreSQL limiter passes. Do not merge or deploy solely because this runbook or the automated checks pass.


Customer staging deployment file: `apps/identity-core/deploy/docker-compose.trademate-customer.yml`. It mounts only the RDS CA bundle and the DII OIDC signing key into the identity container. The root-owned env file `/etc/metadusk-identity/trademate-customer.env` must contain only the TradeMate identity DB URL, TradeMate TOTP encryption key, and non-secret Cloudflare Access audience value. Do not copy the first-party database credentials into it. The connection URL must target the internal `dii-db-egress:5432` TCP proxy, while `TRADEMATE_IDENTITY_PGSSL_SERVERNAME` remains the actual RDS endpoint so the client verifies the RDS certificate end-to-end.


### Dedicated TradeMate customer secret and host sync

The non-production secret `trademate/staging/dii-identity` has been created with an empty placeholder; it contains no credentials yet. The DII-only reader role is `arn:aws:iam::661406600284:role/MetaduskDIITradeMateCustomerSecretReaderRole`. Its trust accepts only the existing DII OIDC issuer, audience `sts.amazonaws.com`, and subject `metadusk-dii-identity`; its only permission is `secretsmanager:GetSecretValue` on that one secret. The TradeMate GitHub staging publish role has `secretsmanager:PutSecretValue` only on that secret.

TradeMate PR #391 has been merged to main at `9a780cace72897368612cb5505377ec885634324`. After the role-bootstrap workflow, the protected migrator-credential workflow now verifies `trademate_identity_login` is LOGIN/NOINHERIT and a member of `trademate_identity`, creates a random password, verifies explicit `SET ROLE trademate_identity`, and writes only the dedicated DII login URL and `TOTP_ENCRYPTION_KEY` to the DII secret. It preserves the existing API secret and continues to update only `MIGRATION_DATABASE_URL` there. Wait for all ten required checks on that main SHA to pass, then manually dispatch the workflow with `confirm_credential_setup=yes` and that exact `source_sha`.

After the secret is populated and the DII workload signing key is installed, run `apps/identity-core/deploy/staging/install-trademate-customer-env.mjs` as root on the DII host using `/usr/local/bin/node-24`. The host now has checksum-verified Node v24.22.1 at `/opt/node24` and AWS CLI v2.38.0; no system-wide `node` symlink was added. Once the updated repository code is present in `/opt/metadusk-dii-staging-federation-v2`, invoke `sudo /usr/local/bin/node-24 /opt/metadusk-dii-staging-federation-v2/apps/identity-core/deploy/staging/install-trademate-customer-env.mjs`. The script signs a short-lived DII OIDC token, assumes the DII-only secret-reader role, fetches the single secret with temporary credentials, validates the RDS proxy hostname/database/user and 32-byte TOTP key, then atomically writes `/etc/metadusk-identity/trademate-customer.env` as root:root mode 0600. It prints no secret values. The DII container receives the variables through Compose `env_file`; the secret file is not mounted into the container. MTS does not receive the secret or the DII signing key.


### Final non-production status update — 2026-12-06

- TradeMate PR #391 is merged. It updates the protected staging credential workflow to provision both migrator and DII login credentials, and patches the API lockfile's vulnerable `cross-spawn` and `minimatch` versions. The merge SHA is `9a780cace72897368612cb5505377ec885634324`; the ten required staging-workflow checks are currently running on that exact main commit.
- The dedicated secret is `trademate/staging/dii-identity` (ARN `arn:aws:secretsmanager:eu-north-1:661406600284:secret:trademate/staging/dii-identity-uggRYP`). It remains an empty placeholder until the protected credential workflow runs. The DII-only secret reader role is `arn:aws:iam::661406600284:role/MetaduskDIITradeMateCustomerSecretReaderRole`.
- The TradeMate DII env sync script is included in the unified PR branch. It should be run only after the protected role bootstrap and credential workflow succeed and the secret is populated.
- Cloudflare latest read-only check: Worker `metadusk-identity` retains `DII_BACKEND` and `MTS_BACKEND` bindings; `metadusk-identity-vpc` and `trademate-aws-staging` tunnels are healthy with one current active connection each. The DII OIDC metadata/JWKS/token ingress still targets `metadusk-dii-identity:8788`, which the customer Compose profile preserves.
- No TradeMate database role/password was changed, no migrations were run, no secret value was written, and no customer Compose deployment/cutover occurred.


### DII host runtime prerequisite

Installed the official Node v24.22.1 Linux x64 distribution on the non-production DII host. Its SHA-256 was verified against the official `SHASUMS256.txt` before extraction. Runtime path is `/opt/node24/bin/node`, invoked through `/usr/local/bin/node-24`; npm is `/usr/local/bin/npm-24`. AWS CLI v2.38.0 was already present. No default `node` command was installed and no running container or service was restarted. The secret-sync script has not been run because the dedicated secret remains an empty placeholder.

## 2026-12-07 non-production launch checkpoint

- The MTS catalogue-only staging runtime is running privately on the non-production DII/MTS host. Its API live/ready/parser health checks return 200; verification readiness remains 503 because no country/provider routes are approved. The API has no published host port, the parser sidecar has no network, and IPC is a 16 MiB tmpfs volume.
- The DII customer database egress proxy is running and healthy with no published host port. The customer DII image has been built, but the customer identity container has not been started or attached to the Cloudflare origin.
- The dedicated Secrets Manager secret `trademate/staging/dii-identity` currently has no usable JSON fields. The installer correctly refused to create a runtime env file. Do not place database administrator or migrator credentials in this secret.
- To provision the customer identity credentials and apply only pending customer migrations, run the existing TradeMate staging workflows in this order from `main`, using the exact current main SHA and their explicit confirmation inputs:
  1. **AWS Staging Database Role Bootstrap** — `confirm_bootstrap=yes`. This applies the reviewed least-privilege role/ownership bootstrap and its companion assertions.
  2. **AWS Staging Migrator Credential Setup** — `confirm_credential_setup=yes`. This creates and verifies the dedicated `trademate_identity_login` credential, updates only `MIGRATION_DATABASE_URL` in the API secret, and writes only the dedicated DII login URL plus existing TOTP key to `trademate/staging/dii-identity`.
  3. **AWS Staging Database Migration on EC2** — `confirm_migration=yes`. This applies pending migrations through the reviewed migration runner after the first two steps succeed.
- At this checkpoint, TradeMate main was `9d1f05fcef8e37daf17bca88b368a58402e24f5d`; the ten checks required by these workflows were successful. The separate deployed-Cloudflare-worker verification check was failing and is not included in those workflow-specific required-check lists; do not describe the entire TradeMate check suite as green.
- After the customer secret is populated and migrations are complete, run the DII live authentication, metadata, distributed rate-limit and KMS-signing conformance commands. Keep the customer identity alias `metadusk-dii-identity-customer-staging` separate from the active first-party origin until all conformance passes. Only then schedule the controlled staging origin cutover.
- These workflow dispatches are manual gates. No production database, role, secret, API promotion, Cloudflare Worker or public verification route is changed by this staging checkpoint.
