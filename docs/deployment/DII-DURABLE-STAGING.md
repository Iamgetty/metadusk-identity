# DII durable staging operations runbook

## Scope and data ownership

This runbook applies only to the opt-in first-party DII staging profile. It does not change the default database-free mode, the ephemeral preview, MTS, or production.

The customer/database owner controls the PostgreSQL service, database, schema, credentials, migrations, backups, restore tests, retention and network policy. DII is a runtime client. The DII process must not have schema-owner or superuser privileges.

## Durable state map

| State | Durable authority | Stored representation |
|---|---|---|
| Identity profile and password verifier | Customer-owned PostgreSQL | Normalized identity row and scrypt password hash |
| Sessions | Customer-owned PostgreSQL | SHA-256 token digest, identity, creation/expiry/revocation timestamps |
| OAuth/OIDC state and refresh/revocation state | Customer-owned PostgreSQL | Single-use protocol records, digests and expiry timestamps |
| MFA TOTP credential | Customer-owned PostgreSQL | AES-256-GCM ciphertext, nonce and authentication tag |
| MFA replay protection | Customer-owned PostgreSQL | Last accepted TOTP counter |
| Recovery codes | Customer-owned PostgreSQL | One-way verifiers; raw codes are returned once only |
| Password reset/email verification | Customer-owned PostgreSQL | One-way token digests, purpose, expiry and consumed timestamp |
| Account-security rate limits | Customer-owned PostgreSQL | Hashed subject/IP bucket, action, window and counter |
| JWT signing private keys | Customer-controlled AWS KMS | Non-exportable Ed25519 KMS keys |
| JWT public verification keys | AWS KMS metadata, loaded at runtime | Public Ed25519 JWK set and key IDs |
| MFA encryption key | Customer-controlled secret manager | 32-byte base64url key; never stored in PostgreSQL or source control |

MTS remains stateless and has no database, queue, cache or retained evidence store.

## Database preparation

1. The database owner provisions a dedicated PostgreSQL database and a migration-owner connection.
2. The owner applies the checked-in SQL migrations from `apps/identity-core/migrations` using the controlled migration command below. The runtime must never run `migrate()` against this database.
3. The owner creates a separate restricted runtime login, grants only the table/sequence/function privileges needed by the DII runtime, and prohibits superuser, schema ownership and `BYPASSRLS` where row-level security is used.
4. The owner configures network allowlisting and TLS certificate verification. Public database access is not required.
5. The owner verifies the migration ledger and checksums, then creates a backup and tests restoring it into an isolated database.

Run from the migration operator's controlled environment, with the owner URL supplied by a secret manager or ephemeral environment injection:

```sh
cd apps/identity-core
DATABASE_URL="$CUSTOMER_DII_MIGRATION_URL" npm run migrate
```

The runtime receives only the restricted login URL as `IDENTITY_CUSTOMER_DATABASE_URL`. It verifies the migration ledger and checksums at startup and fails closed if any migration is missing or drifted.

## Signing key preparation

1. Pre-provision an AWS KMS Ed25519 key with `ECC_NIST_EDWARDS25519` and `SIGN_VERIFY`.
2. Tag it with the exact `metadusk:tenant-id`, `metadusk:key-namespace` and `metadusk:purpose=identity-signing` values configured for the DII signing namespace.
3. Configure the runtime workload role for only `DescribeKey`, `GetPublicKey`, `ListResourceTags` and `Sign` on the approved key ARNs. Do not grant key creation or deletion.
4. Configure the active key and the bounded verification key set. Pre-provision the next key before any rotation.
5. Test JWT signing and verification across two independently started DII processes before accepting the deployment.

The private key never leaves KMS when KMS signing is configured. Until a DII-owned KMS signing round-trip and JWKS verification are proven, non-production durable staging may use the existing owner-only Ed25519 signing-key file on the persistent DII volume. This is durable local signing, not remote KMS signing; do not retire the local signer until the remote path is independently qualified.

## MFA and recovery

- Supply a canonical 32-byte base64url MFA key through the approved secret manager, either as `IDENTITY_MFA_ENCRYPTION_KEY` or via `IDENTITY_MFA_ENCRYPTION_KEY_FILE` pointing to a regular owner-only file. Never print it, put it in CI output or commit it.
- The service encrypts TOTP secrets with AES-256-GCM. Recovery codes are generated once and only one-way verifiers are stored.
- Password-reset and email-verification tokens are opaque, short-lived, single-use values. Only their SHA-256 digests are stored.
- The email provider must pass readiness before DII reports ready. A failed provider must not silently disable recovery or verification.
- Back up the MFA encryption key independently of the database. A database backup without the matching key cannot decrypt enrolled TOTP credentials. Key rotation requires a reviewed re-encryption migration/workflow; do not simply replace the key.

## Required staging profile

Set the following non-secret mode selectors and provider references in the protected runtime environment:

```text
NODE_ENV=staging
IDENTITY_AUTHORITY=metadusk
IDENTITY_STAGING_DURABLE=true
IDENTITY_STAGING_EPHEMERAL_PREVIEW=false
IDENTITY_PERSISTENCE=postgres
IDENTITY_DATABASE_OWNER=customer
IDENTITY_AUTO_MIGRATE=false
IDENTITY_SIGNING_KEY_PROVIDER_MODULE=builtin:aws-kms
IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE=builtin:postgres
IDENTITY_EMAIL_DELIVERY_PROVIDER_MODULE=builtin:cloudflare-relay
```

Also provide the customer database URL, KMS key identifiers and namespace, AWS region/workload identity, MFA encryption key, and email relay's protected signing configuration through the approved secret/configuration channels. Do not include values in Git.

## Acceptance checks

A durable staging qualification is not complete until all of these pass:

1. Register a synthetic identity, restart DII, and retrieve/authenticate that identity.
2. Create a session, restart DII, and prove the session remains valid; revoke it and prove it stays revoked after another restart.
3. Enroll TOTP, restart DII, complete an MFA challenge, and prove the same TOTP time-step cannot be replayed.
4. Consume one recovery code, restart DII, and prove the same recovery code cannot be used again.
5. Request a synthetic password reset, restart DII, complete it once, and prove the token cannot be reused.
6. Request/complete email verification and prove the verified state survives restart.
7. Restart a second DII instance and verify it publishes the same KMS key IDs and can verify tokens minted by the first instance.
8. Stop or make unavailable each required dependency in an isolated test and prove readiness fails closed.
9. Restore the customer-owned database backup plus the matching MFA key into an isolated environment and repeat the identity/session/MFA verification.
10. Confirm the ephemeral preview remains isolated and that MTS still has no persistent storage.

No real customer identity data is needed for these tests. Use reserved synthetic identities and a dedicated test database only.
