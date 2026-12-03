# Cloudflare Identity edge gateway

This Worker is the public HTTPS gateway only. It does not store identities, passwords,
sessions, MFA secrets, signing keys, or durable metadata.

## Backend connection

The Worker calls a separate AWS Lambda **Event Function** through its HTTPS Function URL.
The Function URL must use `AuthType=AWS_IAM`; the Worker signs each request with AWS
Signature Version 4 for service `lambda` in the configured AWS Region.

Required Worker configuration:

- `IDENTITY_BACKEND_URL`: the root HTTPS Function URL hostname, with no path, query or fragment
- `IDENTITY_BACKEND_REGION`: the exact AWS Region for that Function URL
- `AWS_ACCESS_KEY_ID`: dedicated least-privilege IAM access key ID
- `AWS_SECRET_ACCESS_KEY`: corresponding secret access key, stored as a Worker secret
- `AWS_SESSION_TOKEN`: optional, only when using temporary AWS credentials

The AWS principal must be limited to `lambda:InvokeFunctionUrl` and `lambda:InvokeFunction`
on the one Identity function, conditioned on IAM-authenticated Function URL invocation.
Do not use an unauthenticated Function URL, public invoke permissions, wildcard IAM resources,
or a credential shared with TradeMate. Rotate/revoke the dedicated key under a documented
change procedure.

The Function URL is publicly reachable at the network layer even when configured with
AWS_IAM. SigV4 is the access control; it does not make the endpoint private. The Worker is
the only intended caller.

## Request handling

- The backend origin is validated as an HTTPS Lambda Function URL in the configured region.
- The incoming path and query are assigned only after constructing the fixed validated origin.
- The Worker signs the exact HTTP method, URL, and body. Client-supplied `x-amz-*` headers
  are discarded before signing.
- Client-supplied `Forwarded`, `X-Forwarded-For`, `X-Forwarded-Host`,
  `X-Forwarded-Proto`, and `X-Real-IP` values are removed. The gateway sets trusted
  `X-Forwarded-Host` and `X-Forwarded-Proto` values from the public request.
- The client's original Authorization header is moved to `x-mdi-client-authorization`.
  The AWS Lambda Web Adapter is configured with
  `AWS_LWA_AUTHORIZATION_SOURCE=x-mdi-client-authorization` so the Identity HTTP server
  receives the original client Authorization header after AWS IAM authentication.
  Any client-supplied value of this internal header is discarded.
- Hop-by-hop headers, including headers nominated by the `Connection` header, are removed
  in both request and response directions.
- Request bodies are bounded to 16 KiB before buffering and signing.
- Internal backend redirects are rewritten to the public Worker origin. External identity
  provider redirects remain unchanged.
- Responses are marked `no-store`. Backend failures return a generic 503 and never expose
  AWS or database error details.

## Health behavior

- `GET /health/live` reports that the edge Worker is executing; it does not prove backend
  readiness.
- `GET /health/ready` calls the backend readiness endpoint and returns 503 until every
  customer-owned provider is healthy.
- API requests fail closed with 503 if the backend URL, Region, or AWS signing credentials
  are absent or malformed.

## Operational constraints

- No D1, KV, Durable Objects, R2, Hyperdrive, paid Workers plan, API Gateway, or other
  storage/network add-on is introduced by this gateway.
- Do not configure production routes or deploy from synthetic CI fixtures.
- Keep the Worker on the Free plan and enforce the verified daily request allowance.
- Do not store AWS access keys in plain-text Worker variables, source files, or logs.
- Validate the Function URL, IAM policy, Lambda runtime, VPC security group, customer
  providers, and cost eligibility independently before activating the backend.

## Local tests

Run:

```sh
node --test apps/identity-core/test/aws-sigv4.test.mjs apps/identity-core/test/cloudflare-worker.test.mjs
```

The tests cover deterministic SigV4 construction, regional HTTPS destination validation,
fail-closed readiness, bounded request bodies, fixed-origin routing, Authorization/cookie
forwarding, path-origin confusion, proxy header stripping, private redirect rewriting,
and generic backend failures. These are synthetic tests, not evidence of a live backend.
