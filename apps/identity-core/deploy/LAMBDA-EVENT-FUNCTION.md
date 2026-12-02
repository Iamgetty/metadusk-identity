# AWS Lambda Event Function sandbox runtime

This deployment profile is **staging-only** and is not a production release approval.

## Why Event Functions + Lambda Web Adapter

The Identity Core is an existing Node.js HTTP server. The AWS Lambda Web Adapter allows that server to run behind a Lambda Event Function and Function URL without rewriting the application into an event handler. It supports Function URLs and can map a dedicated forwarded client-auth header back to `Authorization`.

Use the Event Functions billing model, not Lambda Web Functions. AWS currently publishes a monthly Event Functions free allowance of 1 million requests and 400,000 GB-seconds. The separate Web Functions model bills requests, active CPU, memory held by execution environments and data transfer; do not select it for the zero-cost sandbox.

References:
- AWS Lambda Web Adapter: https://github.com/awslabs/aws-lambda-web-adapter
- Lambda Function URL IAM authentication: https://docs.aws.amazon.com/lambda/latest/dg/urls-auth.html
- Lambda Event Function VPC access: https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html
- AWS Lambda pricing: https://aws.amazon.com/lambda/pricing/

## Build

Run from any directory with Node.js 24, npm and zip installed:

```bash
bash apps/identity-core/deploy/build-lambda-zip.sh
```

The script installs the locked production dependencies, includes the reviewed Identity source and provider adapters, creates the Lambda Web Adapter startup script, and writes:

`apps/identity-core/dist/metadusk-identity-lambda.zip`

The script fails if the package exceeds the 50 MB direct-upload ZIP limit. The generated artifact is ignored by source control and must not contain populated environment files or secrets.

## Lambda Event Function configuration

Use the existing TradeMate staging VPC only for outbound access to its private RDS instance. This is a separate Identity runtime, not a process on the TradeMate EC2 instance.

- Runtime: Node.js 24
- Architecture: arm64
- Handler: `run.sh`
- Lambda Web Adapter layer: pin a reviewed arm64 layer version from the official AWS Lambda Web Adapter release for `eu-north-1`; do not copy an unverified version ARN.
- `AWS_LAMBDA_EXEC_WRAPPER=/opt/bootstrap`
- `AWS_LWA_PORT=8788`
- `AWS_LWA_READINESS_CHECK_PATH=/health/ready`
- `AWS_LWA_READINESS_CHECK_HEALTHY_STATUS=200-299`
- `AWS_LWA_AUTHORIZATION_SOURCE=x-mdi-client-authorization`
- `NODE_ENV=staging`
- `HOST=0.0.0.0`
- `PORT=8788`
- `IDENTITY_SELF_HOSTED_NETWORK_MODE=lambda`
- `IDENTITY_PERSISTENCE=memory`
- `IDENTITY_AUTO_MIGRATE=false`
- `IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK=true`

The application must bind to the Lambda Web Adapter's configured port. The adapter readiness check must treat only HTTP 200–299 as healthy; a missing dependency returns 503 and must keep the runtime unready.

## Function URL and edge authentication

- Create a Function URL with `AuthType=AWS_IAM`, never `NONE`.
- Do not create API Gateway.
- The Cloudflare Worker signs requests using AWS SigV4 for service `lambda` and region `eu-north-1`.
- Use a dedicated IAM principal whose policy allows only `lambda:InvokeFunctionUrl` and `lambda:InvokeFunction` on this function URL/function, with the Function URL auth-type and invoked-via-URL conditions.
- Store its access key ID and secret only as Cloudflare Worker secrets. Never put them in Git, Worker plain-text variables, application logs, or chat. Rotate/revoke them through an explicit change procedure.
- The Worker forwards a client's original Authorization value in `x-mdi-client-authorization`; the Lambda Web Adapter maps that trusted header to the HTTP server's Authorization header. The Worker discards any client-supplied value of this internal header before setting it.
- The Worker must validate the backend URL as HTTPS and as a Lambda Function URL in the configured region. It must reject oversized bodies before signing.

Function URLs are publicly reachable network endpoints even when IAM-authenticated. IAM SigV4 is the access control; it does not make the endpoint private. The Worker is the only intended caller.

## Private database path

- Create a dedicated Identity Lambda security group with outbound TCP 5432 only to the TradeMate RDS security group.
- Add one RDS security-group ingress rule allowing TCP 5432 from the Identity Lambda security group. Do not allow a public CIDR and do not remove the existing TradeMate EC2 security-group rule.
- Use the existing RDS subnet/VPC. For this sandbox, prefer the RDS Availability Zone to avoid cross-AZ traffic; verify the exact subnet and database AZ before deployment.
- Do not add a NAT Gateway, public IP, VPC peering, PrivateLink endpoint, load balancer, or a second tunnel.
- Set a low Lambda reserved-concurrency limit only after validating the database connection budget. Set the PostgreSQL pool size to one connection per execution environment or lower and validate cold-start/concurrent behavior.

## Required adapters — not complete yet

The customer database authentication adapter exists, but the sandbox runtime is not launch-ready until all these providers are implemented and pass their conformance suites:

1. Customer-owned PostgreSQL metadata and OAuth/OIDC state provider (contract 1.1.0), including atomic one-time state consumption and revocation.
2. Managed Ed25519 signing-key provider with durable active/previous public-key publication. Do not use the process-local in-memory key store in a horizontally scaled Lambda deployment.
3. Distributed account-security rate limiter with atomic counters and a health check. Do not use process-local rate limits.
4. Customer DB auth adapter with protected connection string and TOTP key, TLS verification enabled, and reviewed least-privilege DB roles/functions.

Do not create tables, functions, roles, or grants in the TradeMate database until the migration and role bootstrap have been separately reviewed and explicitly approved.

## Cost and safety gates

- Confirm the AWS account is eligible for the Event Functions free allowance and verify current usage. The earlier Free Tier API query returned no Lambda usage records; that result is inconclusive.
- The free allowance is a cap, not a guarantee that the account will incur no charges. If account eligibility or remaining allowance cannot be verified, do not deploy.
- Keep memory, timeout, reserved concurrency, request count and log volume bounded. Do not enable Provisioned Concurrency, SnapStart, a paid layer, paid network connector, NAT, API Gateway, Secrets Manager, KMS customer-managed keys, or any other paid add-on.
- Do not add a CloudWatch log group or alarm until its pricing/free allowance is checked. If required operational visibility cannot be achieved without a charge, stop and propose an alternative.
- No function, Function URL, IAM principal, security group, DB rule, secret, database migration, role, or deployment is created by this document or build script.
