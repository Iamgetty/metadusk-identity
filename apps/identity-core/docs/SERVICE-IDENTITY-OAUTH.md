# Service identity OAuth client credentials

Organisation service identities are non-human principals. They authenticate to the Metadusk Identity token endpoint with their service-identity ID and one-time-disclosed client secret using HTTP Basic authentication.

## Token issuance

- The client-credentials grant is used; no user session or interactive consent is involved.
- The service identity must be active and belong to an active organisation with an active owner identity.
- Requested scopes must be a subset of the service identity's registered permission scopes.
- The requested audience must be in the configured OAuth audience allowlist.
- Issued tokens use the service_access token-use value and include the service identity ID, organisation ID, client ID, scope, issuer, audience, issue time, expiry and unique token ID.
- The service identity secret is stored only as a SHA-256 hash.
- Tokens carry the current client credential version. Secret rotation, service revocation, owner suspension/closure, permission-scope changes and password recovery invalidate tokens from earlier versions, including after the owner is reactivated.
- Organisation owners with `service-identities:manage` may list service identities, narrow or replace a service identity's permission scopes, rotate credentials, and revoke principals. Listing is organisation-scoped and never returns credential hashes or client secrets. Scope updates increment the token version; existing bearer tokens immediately fail validation.

## Resource authorization

A service bearer token may call the service authorization-decision endpoint. The endpoint binds the request to the organisation ID in the signed token and evaluates the requested permission against the service identity's current registered scopes.

The token is invalidated when the service identity is revoked, its organisation is inactive, or its organisation owner identity is inactive. OAuth revocation and introspection authenticate the service identity with its registered secret.

## Security constraints

- Service identities are not user identities and cannot use the OIDC authorization-code or refresh-token grants.
- Service identities cannot request scopes outside their registered permissions.
- A token cannot be used to act for another organisation or another service identity.
- Production deployments must use the managed signing-key provider, durable revocation store and PostgreSQL service-identity registry.
