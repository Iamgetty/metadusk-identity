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

## Customer adapter implementation status

1. Customer database authentication: TradeMate PR #384 adds narrow SECURITY DEFINER authentication/MFA primitives. The adapter uses the shared `TRADEMATE_IDENTITY_DATABASE_URL`, `TRADEMATE_IDENTITY_PGSSLMODE=verify-full` and `TRADEMATE_IDENTITY_PGSSLROOTCERT` settings, plus `IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY` mapped from TradeMate's existing `TOTP_ENCRYPTION_KEY` secret. Its isolated configuration test now verifies CA-backed TLS and restricted-role selection; database conformance against the real isolated schema remains pending.
2. Metadata/OAuth/OIDC: this branch implements `trademate-postgres-metadata-store.mjs`; companion TradeMate migration 065 creates tenant-scoped metadata, consent, pending-state, authorization-code, issued-token and revocation tables. The adapter implements PKCE challenge lookup and atomic single-use code/pending-state consumption. The code and migration are proposed in draft PRs and are not applied or yet qualified against a live sandbox DB.
3. Distributed rate limiting: TradeMate PR #386 adds the customer-owned atomic limiter function; Metadusk Identity PR #64 supplies the TLS-verified PostgreSQL adapter. Both remain draft and unmerged; CI must pass before qualification.
4. Signing keys: this branch implements a remote Ed25519 signing endpoint in the existing Cloudflare Worker and an Identity provider adapter. Private JWK material is held only as a Cloudflare Worker secret; Identity receives public JWKs and a separate shared authentication secret, and verifies every returned signature locally. Rotation is an operator-controlled staged public-key/active-key update; active plus still-valid previous public keys must remain published. This is code-only preparation, not key generation, secret creation or deployment.

All metadata and rate-limit adapters require the dedicated `trademate_identity` role and verified TLS. No customer database connection has yet been established.

## Cost and security gates before any AWS or Cloudflare mutation

- Confirm this AWS account's actual Lambda free-tier eligibility and remaining allowance from authoritative billing data. A missing Free Tier usage record is inconclusive.
- Obtain a written cost estimate for Lambda requests, duration, ephemeral storage, logs, VPC attachment and data transfer; set a hard stop if any charge is possible.
- Pin and verify the exact Lambda Web Adapter layer version/ARN for `eu-north-1`.
- Confirm the selected Lambda execution model has no paid minimum/always-on capacity and no NAT Gateway, API Gateway, ALB, paid VPC connector or new database.
- Confirm the existing Cloudflare account's Workers plan and remaining request allowance before using the signer route. Workers Free currently has a 100,000-request/day limit and 10 ms CPU per invocation; the Workers Paid plan has a $5/month minimum. Signer calls count against the existing Worker usage, and no plan upgrade is authorized.
- Review least-privilege IAM for one Function URL/function only. Do not create long-lived IAM access keys unless the security design and user explicitly approve them.
- Confirm dedicated Lambda/RDS security-group rules and sandbox-only database principal. No production DB credentials or routes.
- Create Cloudflare Worker secrets only after the backend URL and IAM request-signing design are approved. Never put secrets in Wrangler vars, source files, commits or chat.
- Run synthetic login, MFA, session, logout, OAuth/OIDC PKCE, revocation, key-rotation, rate-limit and failure-mode tests against the sandbox database.
- Keep production release gate closed until independent review and explicit release approval.

## Current implementation state

The Lambda/Cloudflare gateway code and startup preflight are in PR #63. The customer rate-limiter adapter is in PR #64, metadata/OAuth provider in PR #65, and remote Cloudflare Ed25519 signer is proposed in PR #66. These PRs are draft code changes; none provisions infrastructure or creates secrets. TradeMate PR #384 provides the narrow authentication/MFA database primitives but remains draft and unmerged. It does not yet implement the metadata/OIDC store, signing-key provider or distributed limiter.

No resources, IAM, secrets, database roles, security groups, migrations or deployments are changed by this checklist.
