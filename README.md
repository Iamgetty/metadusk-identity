# Metadusk Identity

Metadusk Identity is a provider-neutral, headless identity infrastructure and integration toolkit. It is designed for server-to-server use by integrators that own their customer experience, customer records and credential lifecycle.

## Core architecture

Metadusk Identity is an identity authority and protocol layer, not a customer database.

- Customer applications remain the system of record for customer identities, password hashes, authenticators, recovery factors and account lifecycle.
- Metadusk Identity connects to customer-owned identity stores through explicit provider adapters.
- Customer credentials are verified by the customer's provider. Metadusk Identity does not collect, hash, or persist customer passwords in delegated mode.
- Customer sessions can remain customer-issued and customer-revocable. The adapter passes session tokens through without persisting them.
- Identity identifiers are tenant-scoped to prevent collisions between customer databases.
- No Metadusk-owned PostgreSQL instance or customer credential database is required.
- PostgreSQL persistence remains an optional development adapter only; it is not a deployment prerequisite or the required system of record.

## Customer identity provider contract

Configure `IDENTITY_CUSTOMER_PROVIDER_MODULE` with an absolute or working-directory-relative module path and set `IDENTITY_CUSTOMER_TENANT_ID`. The module must export `createCustomerIdentityProvider({ tenantId, env })` (or a default factory). The factory returns an adapter implementing:

- `healthCheck(context)` (optional) — verify that the customer-owned identity source is reachable and usable; return `true` only when ready. If omitted, readiness does not require a provider health check. If supplied and it returns false or throws, `/health/ready` returns HTTP 503.
- `authenticate(credentials, context)` — verify credentials against the customer's existing database and return `{ subject, sessionToken, expiresAt, authTime? }`, or `null` for invalid credentials. Provider implementation failures are surfaced as a generic HTTP 503. Session tokens must be URL-safe opaque values of 40–128 characters; expiry must be a future timestamp.
- `verifySession(token, context)` — validate a customer-issued session and return `{ subject, expiresAt, authTime? }` or `null`. The adapter rejects expired or malformed session results.
- `revokeSession(token, context)` — revoke the session in the customer system.
- `getIdentity(subject, context)` — retrieve the customer-owned identity record with `subject` and an explicit `status` (`active`, `suspended` or `closed`), plus optional `email` and `displayName`.
- `updateProfile(subject, patch, context)` — update profile data in the customer system.

The adapter exposes the identity and authentication service interfaces expected by the protocol layer. It does not expose registration or account-status mutation: those remain customer-owned operations. The provider must never return password hashes, recovery secrets, MFA seeds, or other credential material in identity claims.

In customer-provider mode, the Metadusk PostgreSQL identity repository is explicitly rejected. The provider implementation is customer-specific; this repository does not provision or migrate customer databases.

## Repository layout

- `apps/identity-core` — headless identity and protocol services
- `packages/identity-sdk` — typed integration client
- `packages/identity-cli` — local configuration and developer CLI

## Development

Requires Node.js 24 or later. Run the identity-core tests with:

```sh
cd apps/identity-core
npm test
```

## Security and release status

Passing tests does not establish production readiness. Production remains blocked pending approved customer-provider implementations, secure signing-key management, operational controls and independent security testing. No customer database is provisioned or migrated by this repository. No external provider or production deployment is authorized by these changes.

## License

Proprietary. All rights reserved. Public repository visibility does not grant permission to use, copy, modify, distribute, sublicense or commercially exploit this software. See [LICENSE](LICENSE).


### Customer provider integration contract

The adapter contract is versioned as `1.0.0`. Import `validateCustomerIdentityProvider` and `CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION` from the customer-provider module when building an integration. The validator checks the five required methods and reports optional capabilities such as `healthCheck`; it does not prescribe a database, schema, ORM, or credential format. `healthCheck(context)` is optional. Providers that omit it remain valid; providers that supply it must return exactly `true` for readiness. A false result or thrown error makes `/health/ready` return HTTP 503.


## Customer provider conformance

A reusable, non-destructive conformance runner is available from `apps/identity-core/src/customer-identity-provider-conformance.mjs`. It requires a dedicated test identity and checks the required provider contract, optional health check, credential authentication, identity lookup, session verification, session revocation and revocation enforcement. Its report excludes credentials, session tokens, identity claims and provider exception messages. Do not run it against real customer accounts or production data.

The TypeScript SDK accepts both signed JWT bearer tokens and customer-issued opaque session tokens in delegated mode. Use `getCurrentIdentity()` to resolve the current customer identity through the configured provider.


Customer authentication, session verification and revocation calls receive a limited request context containing the socket peer IP address and a user-agent string capped at 512 characters. Forwarded-IP headers, cookies, authorization headers and raw request objects are not passed to the adapter. The provider must treat the IP and user-agent as untrusted risk signals, not identity proof.
