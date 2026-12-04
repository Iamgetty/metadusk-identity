# First-party DII account deletion API

These routes are available only when the Metadusk first-party identity authority is configured with PostgreSQL persistence. They are not MTS customer-installed provider operations.

## Request deletion

`POST /v1/account-deletion/requests`

Requires an active first-party DII session whose original authentication time is no more than 10 minutes old. The route is rate-limited.

JSON body:

```json
{
  "confirmation": "DELETE MY ACCOUNT",
  "mfaCode": "123456"
}
```

- `confirmation` must exactly equal `DELETE MY ACCOUNT`.
- `mfaCode` is required when TOTP MFA is enabled and must be a current unused code.
- Unknown fields are rejected.
- A request is rejected while the identity owns any organisation, OAuth application, or federation resource. Ownership must be transferred or the resource removed under an approved policy first.

Success returns HTTP 202 with the deletion request timestamp, scheduled date, and 30-day grace period. The current session is revoked and its cookie cleared. The account immediately enters `pending_deletion`; normal login, session, and OAuth flows require an active identity and therefore reject it.

## Cancel deletion

`POST /v1/account-deletion/cancel`

This is a credential-recovery route, not a normal authenticated-session route. A pending-deletion identity cannot use the normal login flow. The route is rate-limited and requires the current account password and, when TOTP MFA is enabled, a current unused TOTP code.

JSON body:

```json
{
  "email": "account@example.com",
  "password": "current account password",
  "mfaCode": "123456"
}
```

Success restores the identity to `active`, clears the deletion timestamps, records an audit event, and creates a new session. Previously revoked sessions, refresh tokens, and credentials are not restored. The endpoint returns generic invalid-recovery errors for unknown, non-pending, or incorrectly authenticated accounts.

Cancellation is rejected once the database clock reaches the scheduled deletion time.

## Current lifecycle boundary

- The 30-day schedule is persisted and enforced by a database constraint.
- Scheduling and cancellation are transactional and lock the identity row.
- Scheduling revokes sessions, refresh tokens, outstanding access tokens, application token versions, OAuth consents, pending OAuth consent/authorization state, password-reset/email-verification tokens, MFA enrollment challenges, and MFA login challenges.
- The finalization worker is not implemented. No identity or dependent personal data is hard-deleted by these routes.
- Legal holds, statutory retention, dependent-record policy, backup/replica deletion replay, and restore qualification remain release blockers.
- Customer-installed MTS remains headless, stateless, and database-free; its lifecycle is owned by the customer identity provider.
