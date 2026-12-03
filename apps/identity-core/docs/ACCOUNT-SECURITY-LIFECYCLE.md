# First-party account security lifecycle

## Authenticated password change

The first-party DII account-security service exposes POST /v1/account/password. The caller must present an active authenticated session and provide the current password and a new password.

The operation:
- Locks the active identity row before verifying the current password.
- Rejects incorrect current credentials and password reuse.
- Applies the current password policy and stores a versioned scrypt hash.
- Runs as a PostgreSQL transaction.
- Revokes all active browser/API sessions.
- Revokes refresh-token families and outstanding OIDC access tokens.
- Advances owned OAuth application and organisation service-identity token versions.
- Deletes outstanding consent requests and unredeemed authorization codes.
- Consumes outstanding password-reset tokens and clears pending MFA login challenges.

The endpoint is rate-limited independently by identity and source IP. A customer-installed identity provider must explicitly implement its own password-change capability; MTS does not persist customer credentials or perform customer account mutations.

## Session management

Authenticated users may revoke every active first-party session through the rate-limited all-session endpoint. It includes the current session, so the caller must sign in again. Customer-installed deployments delegate this operation to their identity provider and return not-configured when the provider does not implement it.

## MFA removal

Disabling first-party TOTP requires a fresh, unused authenticator code. On successful removal, the service clears authenticator and recovery-code material, revokes active sessions and OAuth grants, removes outstanding consent requests and authorization codes, and clears pending MFA login challenges. The user must authenticate again.

## Provider boundary

In customer-installed mode, password changes, MFA state, credentials, sessions and recovery remain owned by the customer's identity provider. An unsupported customer capability returns an explicit not-configured response rather than falling back to MTS persistence.