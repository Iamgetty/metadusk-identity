# Metadusk Identity Core

First-party identity authority for Metadusk products and approved external applications.

## Organisation security and session administration

The organisation permission catalogue includes these security capabilities:

| Role | Security read | Security manage | Read sessions | Revoke sessions | Manage credentials | Read audit |
| --- | --- | --- | --- | --- | --- | --- |
| Owner | Yes | Yes | Yes | Yes | Yes | Yes |
| Admin | Yes | Yes | Yes | Yes | Yes | Yes |
| Developer | Yes | No | No | No | No | No |
| Member | Yes | No | Own sessions only | No | No | No |

Session administration is exposed through the authenticated identity API:

- `GET /v1/sessions` lists the authenticated identity's active sessions.
- `DELETE /v1/sessions/{sessionId}` revokes one of the authenticated identity's sessions.
- `GET /v1/organisations/{organisationId}/security/members/{identityId}/sessions` lists a member's active sessions. A member can use this only for their own identity; owners and admins can access active members in their organisation.
- `DELETE /v1/organisations/{organisationId}/security/members/{identityId}/sessions/{sessionId}` lets an owner or admin revoke an active member's session.

The session identifier is a one-way SHA-256 token digest, not a bearer session token. Session-list responses never return session credentials. Both organisation endpoints require active organisation membership and the corresponding least-privilege permission. Requests remain subject to the configured account-security rate limiter.

These endpoints do not create an audit-log store. The `audit:read` permission is a capability boundary only; audit-event persistence and retrieval must be implemented as a separate explicitly configured service rather than returning fabricated events.
