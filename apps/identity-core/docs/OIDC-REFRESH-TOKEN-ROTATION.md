# OIDC refresh-token rotation

Metadusk Identity issues an OIDC refresh token only when the authorization request explicitly includes the offline_access scope and the user approves that scope through the normal consent flow.

## Token handling

- Refresh tokens are opaque, high-entropy values generated from 32 random bytes.
- PostgreSQL stores only the SHA-256 hash of each refresh token; raw refresh-token values are returned once and are not persisted.
- Each refresh token is single-use. A successful exchange consumes the presented token and creates its replacement in the same token family.
- The family has an absolute expiry based on the initial issuance time (30 days by default); rotation does not extend that lifetime.
- Access tokens issued from a refresh-token family are associated with that family for revocation.
- The default access-token lifetime remains 10 minutes.

## Replay and revocation

If a previously consumed or revoked refresh token is presented again by its bound client, the server treats this as token reuse. It revokes every refresh token in that family and revokes any unexpired access tokens issued from that family.

A client may revoke a refresh token through the OAuth revocation endpoint. Revocation invalidates the complete family and its associated access tokens. Revoking user consent or suspending/closing the identity also revokes refresh-token state.

## Client and scope binding

- Confidential clients must authenticate using their registered client secret.
- Public clients must not send a client secret and must use the authorization-code flow with PKCE S256 to obtain the refresh token.
- Refresh tokens are bound to the client ID that received them.
- A refresh request cannot expand the scopes originally granted.
- The current identity, client and consent state is checked before rotation.
- The refresh_token grant is advertised only when the OIDC server is configured.

## Operational notes

Expired refresh-token rows are removed by the bounded PostgreSQL expired-state maintenance job. The implementation must remain disabled in production until the release candidate has passed database migration, replay, concurrency, revocation, client-binding and end-to-end acceptance tests.
