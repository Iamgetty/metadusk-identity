# Metadusk Identity shared Cloudflare gateway

The Worker is a stateless edge router. It stores no identities, credentials, sessions,
MFA secrets, verification evidence, provider jobs or durable metadata.

## Public routing

A single public hostname serves both independently deployed services:

- DII: all paths outside `/mts/` (for example `/v1/identities/me`).
- MTS: paths below `/mts/`; the Worker strips this prefix before forwarding
  (for example public `/mts/v1/products` becomes backend `/v1/products`).

The Worker requires two separate Cloudflare service bindings:

- `DII_BACKEND` -> the DII service.
- `MTS_BACKEND` -> the MTS service.

Each binding has a fixed, distinct internal origin in the Worker. There is no
public-origin configuration, fallback from one service to the other, or shared
persistence boundary. Missing bindings fail closed with HTTP 503. The shared
`/health/ready` endpoint is ready only when both backend readiness probes succeed;
`/health/live` reports only that the edge Worker is executing.

## Security behavior

- The DII and MTS requests are routed only through their matching service binding.
- Client-supplied `Forwarded`, `X-Forwarded-*`, and `X-Real-IP` values are removed;
  the gateway sets trusted host/protocol metadata.
- Hop-by-hop headers, including headers nominated by `Connection`, are removed.
- Internal redirects are rewritten to the public hostname and retain the `/mts`
  prefix for MTS.
- Authorization and session-cookie headers are forwarded. Responses are `no-store`.
- MTS requests never fall back to DII if the MTS binding is missing or unavailable.

## Operations and release gates

No new storage service, paid Workers feature, public backend URL, or TradeMate
infrastructure is introduced by the gateway. Do not point either binding at TradeMate,
synthetic CI fixtures, or an unqualified runtime. Preserve DII production startup
controls and MTS's no-persistence verification release gate. Configure bindings only
after the separately operated backend targets and approvals have been verified.

## Tests

Run `node --test apps/identity-core/test/cloudflare-worker.test.mjs`.
The tests cover independent routing, prefix stripping, no cross-service fallback,
aggregate readiness, fixed origins, header sanitation, redirect rewriting and
generic backend failure behavior. These are synthetic tests, not live deployment evidence.
