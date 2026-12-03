# TradeMate sandbox deployment gate

This is a preparation checklist, not authorization to provision or deploy resources.

## Required application configuration

Use `.env.sandbox.example` as a shape-only template. It contains deliberately invalid example issuer/audience hosts and adapter paths that must not be used as live values. Do not put credentials in this file or commit secrets.

Required runtime invariants:

- Node.js 24, Lambda **Event Function** plus a separately pinned AWS Lambda Web Adapter layer.
- `IDENTITY_PERSISTENCE=memory`; no Metadusk identity database and no automatic migrations.
- Exactly one TradeMate customer-database authentication provider.
- TradeMate-owned metadata/OAuth state provider, Ed25519 signing provider, and distributed rate limiter.
- Every provider must have a successful health check before readiness can pass.
- Lambda Function URL uses `AWS_IAM`; Cloudflare Worker signs requests with SigV4.
- The Worker must preserve end-user Authorization only through `x-mdi-client-authorization`; spoofed forwarded/AWS headers are removed.
- Lambda is VPC-attached to a dedicated Identity security group. The only required database egress is TCP 5432 to the TradeMate sandbox RDS security group. Do not route the Lambda through the TradeMate EC2 host or a public database endpoint.

## Required customer adapters — not yet qualified

1. `trademate-customer-database-auth.mjs`: implements the versioned customer authentication provider contract against TradeMate's reviewed SECURITY DEFINER functions. The customer retains passwords, MFA, sessions, recovery and account lifecycle.
2. `trademate-customer-metadata-store.mjs`: implements all registry and OAuth/OIDC state methods, including PKCE challenge lookup and atomic, single-use authorization-code redemption. The current TradeMate authentication PR does not provide these metadata tables/functions.
3. `customer-signing-key-provider.mjs`: customer-approved durable Ed25519 signing provider. It must keep private key material outside the Identity process and publish active plus still-valid previous public keys.
4. `customer-account-security-rate-limiter.mjs`: distributed, atomic rate-limit provider. Process-local counters are not acceptable for a multi-instance service.

The sample adapter filenames above are planned integration points, not files that currently exist.

## Cost and security gates before any AWS or Cloudflare mutation

- Confirm this AWS account's actual Lambda free-tier eligibility and remaining allowance from authoritative billing data. A missing Free Tier usage record is inconclusive.
- Obtain a written cost estimate for Lambda requests, duration, ephemeral storage, logs, VPC attachment and data transfer; set a hard stop if any charge is possible.
- Pin and verify the exact Lambda Web Adapter layer version/ARN for `eu-north-1`.
- Confirm the selected Lambda execution model has no paid minimum/always-on capacity and no NAT Gateway, API Gateway, ALB, paid VPC connector or new database.
- Review least-privilege IAM for one Function URL/function only. Do not create long-lived IAM access keys unless the security design and user explicitly approve them.
- Confirm dedicated Lambda/RDS security-group rules and sandbox-only database principal. No production DB credentials or routes.
- Create Cloudflare Worker secrets only after the backend URL and IAM request-signing design are approved. Never put secrets in Wrangler vars, source files, commits or chat.
- Run synthetic login, MFA, session, logout, OAuth/OIDC PKCE, revocation, key-rotation, rate-limit and failure-mode tests against the sandbox database.
- Keep production release gate closed until independent review and explicit release approval.

## Current implementation state

The Lambda/Cloudflare gateway code and startup preflight are in PR #63. The preflight validates the Lambda Web Adapter settings, but it does not provision infrastructure or supply the customer adapters. TradeMate PR #384 provides the narrow authentication/MFA database primitives but remains draft and unmerged. It does not yet implement the metadata/OIDC store, signing-key provider or distributed limiter.

No resources, IAM, secrets, database roles, security groups, migrations or deployments are changed by this checklist.
