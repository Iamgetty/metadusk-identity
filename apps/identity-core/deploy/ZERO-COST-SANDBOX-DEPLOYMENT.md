# Zero-cost sandbox deployment plan

Status: implementation plan; **not approved for deployment**.

This plan is for the first Metadusk Identity sandbox integration with TradeMate's non-production PostgreSQL database. It does not authorize production access, database migrations, role changes, secrets provisioning, or paid infrastructure.

## Non-negotiable constraints

- No new EC2 instance, RDS database, NAT Gateway, load balancer, API Gateway, paid Cloudflare plan, Hyperdrive, Durable Object, D1, KV, or other billable add-on.
- Do not reuse TradeMate's EC2 instance or its Cloudflare Tunnel as the Identity runtime or network path.
- Do not make TradeMate RDS publicly accessible.
- Do not store durable customer credentials, sessions, MFA state, or Identity metadata in Metadusk-owned persistence.
- Do not deploy until the AWS account's current Free Tier eligibility/remaining allowance and the actual service pricing are verified. An empty Free Tier API result is **not** proof that usage is free.
- Stop rather than incur charges if any component cannot be operated securely within the zero-cost constraint.

## Candidate topology

1. **Cloudflare Worker `metadusk-identity`** — public HTTPS edge gateway. Keep the existing Worker as the public entry point.
2. **AWS Lambda Event Function + Function URL + AWS Lambda Web Adapter** — separate Node.js 24 Identity runtime, attached to the existing TradeMate VPC only for private customer-DB access. The Web Adapter preserves the existing Node HTTP server while using the Event Functions billing model. Do not use API Gateway or Lambda Web Functions.
3. **TradeMate staging PostgreSQL** — remains customer-owned and private. Identity uses only the narrow reviewed customer-authentication adapter and approved customer-owned metadata/security providers.

The Cloudflare Worker must authenticate every backend call. Candidate transport is AWS Signature Version 4 to a Lambda Function URL configured with `AuthType=AWS_IAM`. If implemented, use a dedicated least-privilege IAM principal limited to invoking this one Function URL, keep its credentials only in Cloudflare Worker secrets, and document rotation/revocation. Never use an unauthenticated public Function URL or a static bearer token.

The Lambda function must use a dedicated security group. The TradeMate RDS security group must allow TCP 5432 only from that Identity security group, not from a public CIDR. The existing TradeMate EC2 security-group rule must remain unchanged. Do not attach Lambda to a NAT Gateway or create new network resources.

## Important architecture checks before coding/deployment

- The existing Identity Core starts a Node.js HTTP server. Use a Node.js 24 Lambda Event Function with the AWS Lambda Web Adapter layer (pinned, reviewed version) and an IAM-authenticated Function URL. Do not use Lambda Web Functions for this zero-cost target: AWS publishes no equivalent always-free allowance for Web Functions, and their memory/runtime billing can accrue while environments remain active. The Web Adapter supports Lambda Function URLs and its `AWS_LWA_AUTHORIZATION_SOURCE` setting can restore the original client Authorization header from the gateway's dedicated forwarding header.
- Keep customer DB TLS certificate verification enabled. Do not weaken TLS to make networking work.
- The customer database authentication adapter alone is insufficient for the full self-hosted profile. The runtime also requires a durable customer-owned metadata/OAuth state provider, a managed Ed25519 signing-key provider, and a distributed account-security rate limiter. Each needs a real health check and conformance tests.
- Do not use the in-memory signing-key store for a multi-invocation Lambda deployment: cold starts and concurrent execution environments would publish inconsistent signing keys. The signing provider must be durable and managed without adding a paid service. If that cannot be done securely at zero cost, stop and use a local isolated sandbox instead.
- Do not use process-local rate limits or metadata stores in Lambda. They do not provide cross-invocation or cross-instance guarantees.
- Lambda VPC attachment must use existing private connectivity only. The current VPC inspection found no NAT Gateway and RDS is private; do not add NAT or public RDS access.
- Confirm the database connection budget. Lambda concurrency and the PostgreSQL pool must be bounded to avoid exhausting TradeMate's connection limit.
- Use synthetic test accounts only. Never copy production credentials or real customer records into the sandbox.

## Cost gates

Before creating any AWS or Cloudflare resource:
1. Verify the AWS account's Free Tier eligibility, remaining Lambda Event Function request/compute allowance, and whether the account is eligible for the advertised free tier. AWS currently publishes 1 million requests and 400,000 GB-seconds monthly for Event Functions; the Free Tier API returned no Lambda usage records during the initial inspection, which is inconclusive. Lambda Web Functions have a separate billing model and are excluded from this plan.
2. Verify that Lambda Event Function execution, Function URLs, VPC attachment, IAM, the Lambda Web Adapter layer, and required Cloudflare Worker usage remain within a confirmed zero-dollar allowance for this account.
3. Add hard Lambda reserved concurrency and Worker-side request controls only after calculating safe values against the database connection limit.
4. Establish an account-level billing alert/budget if an existing no-cost facility is available; do not create a paid monitoring product or imply an alert guarantees no charge.
5. If any allowance, account eligibility, or price cannot be verified, do not deploy.

Free-tier allowances are limits, not a promise of zero cost. Existing AWS resources such as TradeMate RDS/EC2 may already incur charges; this plan does not treat those existing costs as free.

## Deployment and release gates

- PR #62's customer-database authentication work must remain unmerged until its own review and CI gates are complete.
- Implement the runtime adapter and gateway on a branch stacked on the customer-database-authentication branch; do not merge to main automatically.
- Add unit tests for SigV4 request construction, path/query canonicalization, payload hashing, clock skew, missing secrets, and failure-closed behavior.
- Add Lambda handler tests for body size, method/path preservation, cookies/authorization forwarding, response headers, and malformed Function URL events.
- Run customer authentication, metadata, signing, rate-limiter, and end-to-end MFA conformance tests against disposable/synthetic fixtures.
- Test cold starts, concurrent invocations, connection reuse, bounded concurrency, and DB connection cleanup.
- Keep production startup blocked. No production DNS, custom domain, real user accounts, or production database.

## Current verified baseline (2026-12-02)

- Cloudflare account has an existing `metadusk-identity` Worker, but it is a stub in the deployed account and has no backend binding.
- The account has no Hyperdrive, D1, or Durable Object resources returned by the initial inventory.
- AWS `eu-north-1` has no Lambda functions at the time of inspection.
- TradeMate RDS is private, encrypted, and available. Its security group currently permits PostgreSQL only from the TradeMate EC2 security group.
- The existing `trademate-aws-staging` Cloudflare Tunnel is healthy and is not to be reused for Identity.
- No resources, network rules, secrets, database records, migrations, or deployments were changed during the initial inspection.

## Decision

Proceed with a code-only prototype and tests. Do not provision infrastructure until the cost, signing-key, metadata, rate-limit, and private-network gates above are all satisfied. If managed signing or safe private networking requires paid services, keep the sandbox local and synthetic rather than weakening security or creating charges.
