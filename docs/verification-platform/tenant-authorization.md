# Metadusk Identity tenant and product authorization boundary

**Status: Stateless claim validation implemented; issuer provisioning and production route integration remain incomplete.**

Metadusk Identity must not persist tenant records, tenant administrator memberships, product entitlements, provisioning requests, audit events or API-key records. The former repository-backed authorization and provisioning proposal is superseded by the stateless/no-storage architecture.

## Implemented authorization contract

The OIDC validator verifies an RS256 token against an explicit HTTPS issuer, audience and JWKS allowlist. It validates the signature, subject, issuer, audience, expiry, issued-at time, optional not-before time, key strength and supported JOSE semantics.

The separate stateless authorization gate derives access only from the resulting validated identity object and requires:

- `tenant_id`: signed tenant identifier.
- `products`: unique signed list of product IDs the token may invoke.
- `scopes`: unique signed operation scopes; `verification:create` is the first supported operation.
- Requested product must be present in `products`; the required scope must be present in `scopes`.

Untrusted caller-supplied tenant IDs, roles, issuer/subject values or entitlement claims are never accepted as authorization input. No repository, database, API-key lookup or persistent membership/entitlement registry is involved.

## Issuer and operational responsibilities

The issuer that signs these claims is responsible for deciding which tenant receives which product and scope grants. Its private signing key must remain outside Metadusk Identity. The service uses configured issuer, audience and JWKS allowlists and verifies tokens against published public keys.

Issuer onboarding, signing-key custody/rotation runbooks, incident response and production configuration require explicit approval. The implementation does not claim immediate per-token revocation, durable replay protection, idempotency, audit history or key usage history. Short token lifetimes and issuer-side key rotation are the available stateless controls; their operational parameters must be agreed before production.

## Removed persistence-based prototype

The former repository-backed tenant provisioning, membership, API-key, verification acceptance and outbox modules have been deleted from the service package. The active runtime has no persistence adapter or database dependency.

The OIDC validator and stateless authorization helper are foundations only. The verification HTTP route remains disabled unless an explicitly configured issuer, country coverage registry and approved provider adapters are supplied. No production issuer configuration has been approved.
