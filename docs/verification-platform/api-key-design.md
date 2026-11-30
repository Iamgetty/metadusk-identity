# Metadusk Identity authentication and credential boundary

**Status: Stateless authorization claim validation implemented as a foundation; issuer provisioning and production rollout remain unapproved.**

The persistent `vfy_live_` API-key registry is rejected. Metadusk Identity must not persist API keys, key verifiers, tenant records, entitlements, revocation lists or audit records.

## Current stateless token contract

The service validates an integrator-issued RS256 JWT using an explicit HTTPS issuer, audience and JWKS allowlist. It rejects unsupported JOSE extensions, weak RSA keys, ambiguous key IDs, invalid signatures, invalid time claims and unapproved issuers/audiences.

After signature validation, the authorization layer accepts these signed claims:

| Claim | Requirement |
|---|---|
| `iss`, `aud`, `sub` | Validated by the OIDC token validator against configured issuer/audience and signature |
| `exp`, `iat` | Required, validated with bounded clock skew |
| `tenant_id` | Required for verification authorization; 1–128 safe characters |
| `products` | Required array of unique product IDs, maximum 64 |
| `scopes` | Required array of unique scope strings, maximum 64 |

The validator enforces a maximum token lifetime of one hour by default (configurable only within a bounded 60-second to 24-hour range); production policy should choose a substantially shorter lifetime. The first supported verification operation scope is `verification:create`. A request is authorized only when its product ID appears in the signed `products` claim and the signed `scopes` claim includes the required scope. Tenant IDs, product grants and scopes supplied in request headers, query parameters or bodies are never trusted.

The authorization helper consumes only the validated identity object returned by the JWT validator. It performs no database lookup and has no persistent key registry.

## Integrator responsibilities

The integrator's backend obtains and protects its short-lived authorization credential. Browser and mobile applications must call the integrator's own backend; they must never receive the Metadusk Identity bearer token or signing credentials.

The issuer and its signing keys must be controlled by an explicitly approved integrator/identity authority. Private signing keys remain outside Metadusk Identity. Metadusk Identity is configured only with issuer, audience and JWKS URL allowlists. Key rotation is performed by the issuer through its JWKS publication and operational procedures.

## Explicit limitations

- A signed token remains valid until expiry unless the issuer rotates/withdraws its signing key in a way that the verifier observes. There is no per-token immediate revocation list.
- There is no durable replay prevention, request idempotency registry, per-key usage history or historical audit trail.
- JWKS keys are cached in process for a bounded configured TTL; this is an ephemeral performance cache, not a persistent identity-data store.
- A token's tenant/product/scope claims are authorization assertions by its trusted issuer. Issuer onboarding and the operational process for granting those claims still require approval.
- The validator and claim gate are implementation foundations; no verification HTTP route is enabled and no production issuer configuration is approved yet.

Never store an integration secret in `.metadusk-identityrc.json`, source control, logs, analytics or error messages. A local CLI product selection is not proof of entitlement.
