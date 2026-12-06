# DII provider staging qualification runbook

Status: executable procedures documented; live provider qualification is **not complete** until each report is produced against isolated customer staging resources.

This runbook is for the optional DII provider adapters only. It does not apply to MTS, which remains stateless and database-free. DII's default database-free mode remains supported. Do not use TradeMate infrastructure, databases, tenants, keys, Redis instances, credentials, or domains.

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

## 1. Customer-owned PostgreSQL metadata store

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

## 2. OIDC authorization-code provider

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

## 3. AWS KMS Ed25519 signing provider

Preconditions:
- Customer-owned AWS staging account and dedicated workload role.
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
- Prefer temporary workload credentials; do not create long-lived access keys for this exercise.

Run:

```sh
npm run conformance:signing
```

Pass criteria: provider health, key metadata/tag validation, signing and local signature verification, public-key retrieval, rotation to the pre-provisioned key, and verification across the configured key set. This command does not create or mutate AWS keys. Record the key ARNs/IDs in restricted evidence storage, not in public logs.

## 4. Redis / Valkey distributed rate limiter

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

## 5. Evidence and release gate

For each provider, store a signed or access-controlled evidence record containing:
- Repository commit SHA and provider adapter version.
- UTC start/end timestamps and staging environment identifier.
- Synthetic tenant identifier and non-sensitive provider configuration identifiers.
- Exact command and exit status.
- Redacted conformance JSON report and any relevant provider-side audit event IDs.
- Operator identity/approval according to the customer's internal process.

A provider is not qualified if its command was not run against the actual isolated staging provider, if any check failed, or if evidence is missing. Unit tests, mocks, GitHub CI, and local emulators are supporting evidence only.

Production remains blocked pending all four real-provider staging reports, independent security/privacy review, legal/privacy acceptance, documented operational ownership and recovery/rotation exercises, and explicit written production authorization. Do not merge or deploy solely because this runbook or the automated checks pass.
