# Cloudflare Identity edge gateway

This Worker is an edge gateway only. It does not store identities, passwords, sessions,
MFA secrets, signing keys, or durable metadata.

## Backend connection

Bind a separately operated, customer-controlled Identity backend to the Worker using a
Cloudflare **service binding** named `IDENTITY_BACKEND`. The Worker intentionally has
no configurable public backend URL: requests are sent only through that binding to the
fixed internal origin `https://metadusk-identity-backend.internal`.

Do not substitute an internet URL, a TradeMate service, synthetic fixtures, or an
in-memory Identity Core process. The backend must implement the customer-provider,
customer metadata, managed signing-key, and distributed account-security rate-limiter
contracts documented by Identity Core. Its durable identity and session authority
remains customer-owned.

The binding is not configured in this change. Until a real approved backend is bound,
`/health/ready` and API requests fail closed with HTTP 503. `/health/live` reports
only that the edge Worker is executing; it does not indicate backend readiness.

## Gateway security behavior

- The backend origin is fixed in code. The incoming path and query are assigned only
  after the fixed origin is constructed, preventing a path beginning with `//` from
  changing the request host.
- Client-supplied `Forwarded` and `X-Forwarded-For` values are removed. The gateway
  sets `X-Forwarded-Host` and `X-Forwarded-Proto` from the incoming request.
- Hop-by-hop headers, including headers nominated by the `Connection` header, are
  removed in both request and response directions.
- Redirects that point at the private backend origin are rewritten to the public
  request origin. External identity-provider redirects remain unchanged.
- Authorization and session-cookie headers are forwarded to the bound backend.
  Responses are marked `no-store`.

## Operational constraints

- No D1, KV, Durable Objects, R2, Hyperdrive, paid Workers plan, or other storage is
  introduced by this gateway.
- Do not enable production routes or deploy a backend from synthetic CI fixtures.
- Preserve the production startup gate and the verification no-persistence gate.
- Configure the service binding only after customer ownership, security, privacy/legal,
  and operations approvals. Validate the target independently before activation.

## Local tests

Run:

```sh
node --test apps/identity-core/test/cloudflare-worker.test.mjs
```

The tests cover fail-closed readiness, fixed-origin routing, auth/cookie forwarding,
path-origin confusion, connection-nominated header stripping, private redirect rewriting,
and generic backend failures. These are synthetic tests, not evidence of a live backend.
