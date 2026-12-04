# OIDC consent lifecycle

Signed-in DII users can retrieve their currently active OAuth consent grants from GET /oauth2/consents. The inventory is derived from the identity-owned consent store and returns the client ID, client display name, granted scopes and grant timestamp. It never returns credentials, tokens, authorization codes or other identity profile data.

POST /oauth2/consent/revoke removes the selected identity/client consent and invalidates pending consent requests, unredeemed authorization codes, refresh-token families and active OIDC access tokens.

Changes to an OAuth application's permission scopes revoke all existing consent grants and outstanding authorizations for that client. Users must explicitly approve the new scope set. Client-version binding also invalidates previously issued access tokens, authorization codes and refresh-token families.

In customer-installed mode, consent and authorization state remain with the customer's identity provider. The DII first-party PostgreSQL implementation is not used as a fallback for customer-owned identity state.