# MTS catalogue-only staging runtime

This is a non-production deployment profile for validating the current MTS API image, product catalogue, and isolated parser socket without enabling verification traffic.

## Safety boundary

- Uses the explicit `dist/staging-server.js` entrypoint with `NODE_ENV=staging` and `METADUSK_VERIFICATION_STAGING_APPROVED=true`.
- Requires `SMILE_ID_ENVIRONMENT=sandbox`; provider credentials are not mounted or copied into the container.
- Rejects provider-adapter configuration and any country/product coverage entry marked `live`.
- Uses an internal Docker network with no published host port. It is not attached to the Cloudflare connector.
- The parser IPC named volume is explicitly backed by a 16 MiB tmpfs with UID/GID 65532 and mode 0700; the launcher rejects a disk-backed or incorrectly configured volume.
- The parser runs with `--network none`, a read-only root filesystem, no capabilities, no-new-privileges, bounded resources, and a transient named IPC volume.
- Adds no database, Redis/Valkey, queue, KV, evidence store, or other persistence.
- Does not modify or stop `mts-production-qualification` or `mts-parser-sidecar`.
- Does not activate a provider, country, product, callback, or production route.

## Host configuration

Create the configuration directory and file as root:

```sh
sudo install -d -o root -g root -m 0700 /etc/metadusk-mts-staging
sudo install -o root -g root -m 0600 /dev/null /etc/metadusk-mts-staging/runtime.env
```

The file must contain verified DII OIDC issuer and audience metadata plus a coverage registry. The current non-production DII deployment was checked on 2026-12-07: its discovery document reports the issuer below, the audience is the configured DII API audience, and the JWKS endpoint publishes Ed25519/EdDSA public keys. The MTS validator accepts this DII signing profile.

```dotenv
METADUSK_OIDC_ISSUERS_JSON=[{"issuer":"https://metadusk-identity.metadusk.workers.dev","audience":"metadusk-platform","jwksUri":"https://metadusk-identity.metadusk.workers.dev/oauth2/jwks"}]
METADUSK_COVERAGE_REGISTRY_JSON={"version":"catalogue-only","entries":[]}
```

This is an explicit trust relationship to the existing DII staging issuer. Do not add any production issuer or mark any country/product coverage live in this catalogue-only profile.

Keep the values on one line. Do not put provider credentials, AWS credentials, callback secrets, or customer source-resolver configuration in this file. The launcher rejects provider-adapter configuration and live coverage.

## Start and validate

Build and review the image from the approved source commit, then use either its immutable local image ID (`sha256:<64-hex>`) or a registry digest:

```sh
sudo METADUSK_VERIFICATION_STAGING_APPROVED=true \
  METADUSK_VERIFICATION_IMAGE='registry/image@sha256:<64-character-reviewed-digest>' \
  bash <reviewed-checkout>/apps/verification/deploy/start-mts-staging-runtime.sh
```

The launcher validates the staging policy and configuration before replacing only the staging containers. It then checks:

- `GET /health/live` → 200
- `GET /health/ready` → 200
- `GET /health/parser-ready` → 200
- `GET /health/verification-ready` → 503 (expected: no live provider routes)

The API has no published port. Validate it through the container's local health checks and the operator's approved host qualification process. Do not add it to Cloudflare or expose it publicly as part of this profile.

## Stop

```sh
sudo bash <reviewed-checkout>/apps/verification/deploy/stop-mts-staging-runtime.sh
```

This removes only `mts-staging-api`, `mts-staging-parser-sidecar`, and their staging-only Docker network/IPC volume.

## Release meaning

A successful catalogue-only staging run proves that the reviewed MTS API image starts, its catalogue loads, and its parser socket is available. It does **not** qualify Smile ID, any other provider, any country/product route, customer callbacks, production no-persistence policy, or production launch. Those remain separate release gates.

## Latest non-production deployment record — 2026-12-07

The catalogue-only profile was started on the non-production DII/MTS AWS host from source commit `540e30a22b03117d52eb7607da11754b25066085`, using local immutable image ID `sha256:b452d852350b1f0ae7116d7dec60e8ef80607e66a0636b36a83b34093b666e94`.

- Containers: `mts-staging-api` (healthy) and `mts-staging-parser-sidecar` (network disabled)
- API network: `mts-staging-api-internal` (`internal=true`); no published host port
- Parser IPC: `mts-staging-parser-ipc`, local tmpfs, 16 MiB, UID/GID 65532, mode 0700
- Runtime configuration: root-owned directory mode 0700 and root-owned env file mode 0600; only the DII staging issuer/audience and empty catalogue-only coverage registry are configured
- Verified endpoints: `/health/live` 200, `/health/ready` 200, `/health/parser-ready` 200, `/health/verification-ready` 503 (expected: zero approved live routes)
- The runtime is not connected to Cloudflare or a public hostname. No provider credentials, live country routes, callbacks, customer data, or database connections are configured.

This record is staging evidence only. It is not a production qualification or authorization to activate identity verification.
