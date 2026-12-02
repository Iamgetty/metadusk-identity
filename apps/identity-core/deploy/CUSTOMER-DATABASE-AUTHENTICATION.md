# Customer-database authentication integration

**Status:** implemented as an optional Identity Core authentication mode; real customer database adapters still require implementation and isolated conformance.

This mode lets Metadusk Identity perform the authentication flow while the customer remains the owner and system of record for its database. It does not create a Metadusk credential database, move customer rows, run customer migrations, or grant Identity ownership of customer accounts.

## 1. The two supported customer authentication modes

| Mode | Password verification | Credential/session authority | Identity's role |
| --- | --- | --- | --- |
| Delegated customer provider | Customer's application/server | Customer systems | Delegates login, session verification and revocation |
| Customer-database authentication | Metadusk Identity | Customer-owned database | Reads a narrowly scoped credential record, verifies its hash, and uses the customer's database for session persistence and validation |

Exactly one mode must be configured for a self-hosted installation. Do not configure both. MAS is a separate future managed-authentication product with its own database; it is not part of either current customer-owned mode.

## 2. Provider contract

Contract version: `1.0.0`.

Configure `IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE` to an absolute path to a trusted ES module exporting `createCustomerDatabaseAuthenticationProvider({ tenantId, env })` (or a default factory).

The provider must declare:

- `contractVersion: "1.0.0"`
- `sessionTtlSeconds`: integer from 300 to 2,592,000 seconds (5 minutes to 30 days)
- `findCredentialByEmail(email, context)`
- `createSession(input, context)`
- `createMfaLoginChallenge(input, context)`
- `completeMfaLogin(input, context)`
- `verifySession(tokenHash, context)`
- `revokeSession(tokenHash, context)`
- `getIdentity(subject, context)`
- `healthCheck(context)`, returning exactly `true` only when the customer database and required auth operations are healthy

### Credential lookup result

`findCredentialByEmail` returns either `null` or a private record containing:

```js
{
  subject: "stable-customer-user-id",
  email: "person@example.com",
  displayName: "Customer User",
  status: "active", // active | suspended | closed
  emailVerified: true,
  mfaEnabled: false,
  passwordHash: "customer-owned-scrypt-hash"
}
```

Both `emailVerified` and `mfaEnabled` are required boolean policy fields; the adapter must derive them from the customer's authoritative account/MFA state. When MFA is enabled, Identity returns a short-lived first-factor challenge and does not issue a session or cookie. The customer adapter completes the second factor against customer-owned MFA state before any session is created. The password hash is used only in memory for verification and compare-and-swap session issuance. It must never be included in a public identity claim, API response, log, trace, error, metric label or telemetry record. Identity's public identity mapper allow-lists only the tenant-scoped ID, email, display name and account status.

The initial verifier supports the existing Identity scrypt formats and the TradeMate-compatible encoding `scrypt$16384$8$1$<32 hex salt chars>$<128 hex derived-key chars>`, using scrypt N=16384, r=8, p=1 and a 64-byte derived key. Unsupported schemes fail closed. Do not silently reinterpret another hash algorithm or weaken the customer's password policy.

### Session storage contract

Identity generates a cryptographically random 32-byte opaque session token and computes its SHA-256 hex digest. Only the digest is sent to the customer database.

`createSession(input, context)` receives:

```js
{
  subject,
  expectedPasswordHash,
  tokenHash,      // SHA-256 hex digest, never the raw session token
  expiresAt,      // ISO-8601 timestamp
  authTime,       // ISO-8601 timestamp
  request: { ipAddress, userAgent }
}
```

The provider must atomically re-check that the account is active, email verification requirements are satisfied, and the current password hash still equals `expectedPasswordHash` before inserting the session. Return `{ authTime, expiresAt }` using the timestamps read back from the committed customer session; return `false` when the compare-and-swap or account checks fail. Identity validates the persisted timestamps and rejects/revokes malformed results. This prevents a password reset or account suspension between credential lookup and session creation from minting a stale session, and ensures OIDC `auth_time` comes from durable customer session metadata.

- `verifySession(tokenHash, context)` returns `{ subject, authTime, expiresAt }` for a valid, unexpired customer-owned session, otherwise `null`.
- `revokeSession(tokenHash, context)` revokes the current session and returns a boolean.
- The customer database remains the durable source of truth for session state and revocation. Identity keeps no local copy of customer credentials or sessions.
- The provider must enforce tenant scoping, active-account checks and atomicity in its own database operations.

### TOTP login challenge protocol

The customer-database provider must implement these methods:

`createMfaLoginChallenge({ subject, expectedPasswordHash, challengeTokenHash, request }, context)`:
- Atomically re-check the active account, verified email, unchanged password hash and enabled TOTP state.
- Create a random opaque challenge record in the customer's database, storing only the SHA-256 challenge digest.
- Challenge lifetime must not exceed five minutes.
- Return `{ expiresAt }`; return `false` if any account or credential precondition changed.
- A password change, account suspension or MFA disable between password verification and challenge issuance must prevent challenge creation.

`completeMfaLogin({ challengeTokenHash, code, sessionTokenHash, requestedExpiresAt, request }, context)`:
- Resolve and lock a valid, unconsumed, unexpired challenge and its customer-owned MFA record.
- Verify the submitted six-digit TOTP code using the customer's own encrypted authenticator secret and key custody. The adapter may use the customer's `TOTP_ENCRYPTION_KEY` or call a customer-controlled verification component; the key and decrypted secret must never be returned to Identity or logged.
- Enforce the customer's attempt limit (TradeMate's current challenge policy is five challenge attempts), a distributed/IP/account rate limit, and monotonic TOTP counter replay prevention.
- In one database transaction, consume the challenge, advance the last-used TOTP counter and create the customer-owned session. Invalid codes must increment the attempt counter; an expired, consumed or exhausted challenge must fail closed.
- Store only the SHA-256 session-token digest. Return `{ subject, authTime, expiresAt }` read from the committed session.
- A challenge can be completed once only. A failed or replayed code must never create a session.

Identity generates both the challenge token and session token. Only their SHA-256 digests are sent to customer storage. The raw six-digit code is passed to the trusted customer adapter for verification but must not be written to logs, traces, metrics, telemetry or error messages. The public API is:
- `POST /v1/sessions`: returns HTTP 202 with `requiresTwoFactor`, `challengeToken` and `expiresAt` when the account has TOTP enabled; it does not set a session cookie.
- `POST /v1/sessions/mfa/verify`: accepts `challengeToken` and `code`; only after successful customer-side verification does it return HTTP 201, set the session cookie and return the identity.

The generic Identity Core does not persist or expose customer TOTP secrets. In the included TradeMate reference adapter, the trusted adapter module temporarily reads the customer-owned encryption key and decrypts the TOTP secret inside the Identity runtime process; the key and plaintext secret therefore exist in that process's memory during verification. The customer controls the key and its secret injection. If a customer policy does not permit its MFA key to enter the Identity runtime, the adapter must call a customer-controlled verification component that keeps the key and plaintext secret entirely within the customer's boundary. If neither safe path is available, it must reject login rather than fall back to password-only authentication.

### Account lifecycle and security capabilities

Registration, profile mutation, account suspension/closure, password reset, email verification, MFA enrollment/verification, recovery codes and account deletion remain customer-owned. Existing account-security capabilities can be exposed by the adapter using the optional methods documented in the customer provider contract. If a capability is not implemented, Identity must report it as not configured; it must not fall back to Metadusk-owned storage.

For session-list revocation, expose `revokeSessionById(subject, sessionId, context)` separately from the required `revokeSession(tokenHash, context)`. Do not confuse a session identifier with a bearer token or token digest.

## 3. Database access and security requirements

- Use a dedicated customer-owned database principal for Identity; do not reuse the application's broad runtime role or a database superuser.
- Grant only the minimum operations required by the adapter. Prefer narrowly scoped stored procedures/functions or views over broad table access.
- Never grant direct reads of credential tables to an ordinary application role merely to make integration easier.
- Credential lookup should return one matching account and only the fields needed for verification and public identity mapping.
- Session creation must be a transactionally guarded compare-and-swap against the exact password hash that Identity verified.
- Session verification and revocation must be tenant-bound, indexed and fail closed.
- Use TLS with certificate validation for remote database connections. Restrict network access to the Identity workload and use a secret manager or protected runtime secret injection for connection credentials.
- Do not store database connection strings, passwords or tokens in the adapter source or committed environment files.
- Ensure query parameters, database driver diagnostics, APM and tracing do not capture password values, password hashes, raw session tokens or connection secrets.
- The adapter owns its database driver dependency and connection pool. Identity Core does not provision a database or require customers to use PostgreSQL.
- Do not run schema migrations automatically. Any customer-side SQL function, role or index change must be reviewed and applied through the customer's own database change process.
- Readiness must fail closed when the customer database or any required auth operation is unavailable.

## 4. TradeMate reference integration

The TradeMate repository currently stores account records in its own PostgreSQL database, password hashes in `user_credentials`, and hashed session tokens in `user_sessions`. Its current password hash format is scrypt with N=16384, r=8, p=1, a 16-byte hex salt and a 64-byte hex derived key.

The current TradeMate schema also uses narrowly scoped `SECURITY DEFINER` functions for password credential resolution and guarded session issuance. The intended Identity adapter should map to these reviewed operations rather than grant broad direct access to `user_credentials` or bypass the existing runtime-role restrictions.

The initial mapping to qualify is:

- Credential lookup: `trademate_private.resolve_password_login_credentials(email)` and `trademate_private.resolve_customer_identity(user_id)`, returning only the fields consumed by the reference adapter.
- Session creation: `trademate_private.issue_customer_identity_password_login_session(user_id, verified_password_hash, token_hash, expires_at, ip_address, user_agent)`, which must re-check account status, email verification and unchanged password hash before inserting the session.
- Session verification/revocation: `trademate_private.resolve_customer_identity_session(token_hash)` and `trademate_private.logout_presented_session(token_hash)`.
- MFA challenge and completion: `issue_customer_identity_totp_challenge`, `resolve_totp_login_challenge`, `record_totp_login_failure` and `complete_customer_identity_totp_login`, as called by the reference adapter.

These are the function names used by the current adapter code. Confirm the exact argument and return types, security-definer ownership, search path, row-level tenant boundaries and EXECUTE grants against the applied staging migration before connecting. The adapter's readiness check verifies that the dedicated `trademate_identity` role can execute each required function; it does not replace end-to-end conformance testing.

This is a source-level integration map, not evidence that the Identity adapter is connected to TradeMate. The dedicated database role, function grants, session verification/revocation mapping, MFA behavior, key delivery and end-to-end TradeMate client integration must be reviewed and tested in isolated staging before activation. Do not read production credentials or use production customer accounts for conformance.

### TradeMate reference adapter

The repository includes a reference adapter at `apps/identity-core/adapters/trademate-customer-database-auth.mjs`. It uses only the reviewed `trademate_private` SECURITY DEFINER functions, never direct table access. It implements the TradeMate AES-256-GCM encrypted TOTP secret format and six-digit SHA-1 TOTP verification, then delegates replay protection, challenge consumption and atomic session creation to the customer's database functions.

The adapter requires the customer's own:
- Dedicated PostgreSQL connection authenticated as `trademate_identity_login`, which is a NOINHERIT member of the restricted `trademate_identity` capability role. The adapter sets `role=trademate_identity` at connection startup; the login principal has no direct table or function grants.
- Existing TradeMate `TOTP_ENCRYPTION_KEY`, supplied to the trusted adapter as `IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY` through protected secret injection. It is never committed to source control. Note that this places the key in the Identity runtime's process memory; use a customer-controlled remote verifier instead if that trust boundary is unacceptable.
- Reviewed database migration `063_customer_identity_authentication_adapter.sql` and the updated security role bootstrap.

The `trademate_identity` capability role is created as `NOLOGIN` with no elevated privileges. A separate `trademate_identity_login` principal is created with LOGIN but NOINHERIT, no elevated privileges and no direct table/function grants; it can only assume the capability role. The customer must separately provision its approved password/IAM authentication and connection secret after review. The adapter requires TLS certificate validation by default. Its readiness check confirms the connection has assumed `trademate_identity` and that this role has EXECUTE permission on each required authentication/MFA function. It does not use TradeMate's broad `trademate_app` role.

## 5. Installation configuration

Use exactly one of:

- `IDENTITY_CUSTOMER_PROVIDER_MODULE=/absolute/path/to/customer-provider.mjs`
- `IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE=/absolute/path/to/customer-database-auth.mjs` (for TradeMate, point this to `apps/identity-core/adapters/trademate-customer-database-auth.mjs`)
- `TRADEMATE_IDENTITY_DATABASE_URL`: customer-owned PostgreSQL connection string for `trademate_identity_login`, supplied from protected runtime secret injection. The authentication, metadata and rate-limit adapters share this one connection setting. The adapter assumes the restricted `trademate_identity` role automatically.
- `TRADEMATE_IDENTITY_PGSSLMODE=verify-full` and `TRADEMATE_IDENTITY_PGSSLROOTCERT=/absolute/path/to/customer-rds-ca.pem`: the same verified TLS configuration is used by all three PostgreSQL adapters.
- `IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY`: customer's 32-byte hex TOTP encryption key, supplied only to the trusted customer adapter through protected secret injection.

Both modes also require the customer metadata store, signing-key provider and distributed account-security rate limiter in the self-hosted profile. Set `IDENTITY_PERSISTENCE=memory`; this disables Metadusk-owned identity persistence while the customer's adapters hold their own durable data.

## 6. Qualification checklist

- [ ] Dedicated synthetic customer tenant and synthetic account created by the customer.
- [ ] Dedicated database principal has only reviewed least-privilege access.
- [ ] Correct password authenticates; incorrect password is rejected.
- [ ] Unknown accounts and unsupported hash formats fail closed without account enumeration.
- [ ] Unverified, suspended and closed accounts cannot obtain sessions.
- [ ] Password changes between lookup and session insertion prevent stale session issuance.
- [ ] Only a token digest is persisted; raw session token is never sent to the database.
- [ ] Session expiry, validation, revocation and revocation after restart are proven.
- [ ] Tenant isolation and account-status enforcement are tested.
- [ ] MFA enrollment, verification and recovery remain customer-owned. The login-time TOTP challenge protocol above is mandatory for accounts whose authoritative MFA flag is enabled.
- [ ] Database outage, timeout, TLS failure and rate-limit failure all fail closed.
- [ ] HTTP telemetry, database logs, traces and crash reports are inspected for secrets.
- [ ] Real adapter conformance report and independent review are recorded.

Passing unit tests or synthetic CI is not real-provider qualification. Production remains blocked until the exact customer adapter and database access controls have passed the launch gates.
