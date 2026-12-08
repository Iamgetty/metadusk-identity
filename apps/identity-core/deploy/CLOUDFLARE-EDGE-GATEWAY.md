# Metadusk Identity shared Cloudflare gateway

The Worker is a stateless edge router. It stores no identities, credentials, sessions,
MFA secrets, verification evidence, provider jobs or durable metadata.

## Public routing

The public entry point remains the account-managed Workers subdomain:

- `https://metadusk-identity.metadusk.workers.dev`

One hostname serves both independently deployed services:

- DII: all paths outside `/mts/`.
- MTS: paths below `/mts/`; the Worker strips this prefix before forwarding.

## Private backend connectivity

The Worker uses Cloudflare Workers VPC Service bindings, not public backend URLs
and not Worker-to-Worker service bindings:

- `DII_BACKEND` -> VPC Service `metadusk-dii-identity-api`, private host
  `172.22.0.4:8788` over the dedicated Metadusk tunnel.
- `MTS_BACKEND` -> VPC Service `metadusk-mts-verification-api`, private host
  `172.21.0.2:8080` over the same dedicated Metadusk tunnel.

The VPC Services are separately scoped to one private host and HTTP port each.
The Worker sends HTTP requests through the VPC binding; Cloudflare Tunnel carries
traffic from Cloudflare to the connector over its outbound encrypted connection.
No service port is published on the EC2 host and no backend public DNS name is
required. The DII and MTS Docker networks remain separate; the dedicated tunnel
connector is the only network bridge between Cloudflare and those two API targets.

The tunnel is named `metadusk-identity-vpc`. It is separate from all TradeMate
tunnels and resources. Never attach this Worker to a TradeMate tunnel or database.

## Health behavior

- `/health/live` reports only that the edge Worker is executing.
- `/health/edge` reports edge configuration presence.
- `/health/ready` is ready only when both private backend `/health/ready`
  endpoints succeed.
- `/mts/health/ready` maps to MTS `/health/ready`; this is runtime readiness,
  not approval to submit live verification jobs.
- MTS's separate `/health/verification-ready` and its no-persistence release
  guard remain authoritative for verification activation.

Missing bindings or unavailable backends fail closed with HTTP 503. There is no
fallback from one service to the other.

## Security behavior

- DII and MTS requests use only their matching VPC Service binding.
- Client-supplied `Forwarded`, `X-Forwarded-*`, and `X-Real-IP` values are removed;
  the gateway sets trusted host/protocol metadata.
- Hop-by-hop headers, including headers nominated by `Connection`, are removed.
- Internal redirects are rewritten to the public hostname and retain the `/mts`
  prefix for MTS.
- Authorization and session-cookie headers are forwarded. Responses are `no-store`.
- The Worker does not bind to the MTS parser sidecar, database, or Mailpit.
- No public backend URL, public inbound security-group rule, new paid AWS resource,
  or TradeMate infrastructure is introduced.

## Operations and release gates

The Cloudflare tunnel connector must be running on the Metadusk non-production host
and attached only to the DII API and MTS API networks. Do not expose PostgreSQL,
Mailpit, the MTS parser sidecar, or any other internal service through Workers VPC.
Preserve DII production startup controls and MTS's no-persistence verification
release gate. Runtime readiness is not production qualification.

## Tests

Run `node --test apps/identity-core/test/cloudflare-worker.test.mjs`.
The tests cover independent routing, prefix stripping, no cross-service fallback,
aggregate readiness, fixed origins, header sanitation, redirect rewriting and
generic backend failure behavior. These are synthetic tests, not live deployment evidence.

## Connector installation

The dedicated connector is installed with the fixed AWS SSM Command document
`Metadusk-Install-Cloudflare-VPC-Connector-Document`. Its only credential source is
the Standard-tier SecureString parameter
`/metadusk/nonprod/cloudflare/metadusk-identity-vpc-token`. The parameter must
contain the token for tunnel `metadusk-identity-vpc`; the installer rejects the
placeholder value. The EC2 role can read only this parameter and decrypt only its
SSM KMS key. Never pass the token as a command-line argument, print it, or commit it.

After the token is populated, run that fixed document against the existing
Metadusk non-production host. It creates a restricted cloudflared container with
`--token-file`, attaches it to the DII and MTS API networks, and publishes no
host ports. Keep the existing TradeMate tunnel and the old DII Quick Tunnel
separate; do not use either for this connection.
