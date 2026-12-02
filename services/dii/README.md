# DII — Digital Identity Infrastructure

DII is the identity-authority service within Metadusk Identity. It owns identity lifecycle, authentication, sessions, MFA/account security, organisation membership, authorization, application registration, OAuth/OIDC and federation.

## Service boundary

- Service ID: `metadusk-dii`
- Runtime: Node.js 24+
- Runtime implementation: `apps/identity-core`
- Default port: `8788`
- Health: `/health/live` and `/health/ready`

The service directory is the stable DII service boundary. The existing implementation remains in `apps/identity-core` so current imports, migrations, Docker build context, deployment definitions and CI paths continue to work while the service is separated.

## Run

From this directory:

```sh
npm run install:runtime
npm start
```

## Tests and operations

```sh
npm test
npm run migrate
npm run preflight
npm run smoke
```

The Metadusk-operated authority and customer-installed delegated mode retain their separate persistence and data-ownership rules. Do not configure customer-installed mode to persist customer credentials, identity records, MFA secrets or customer sessions in Metadusk storage.

## Deployment

Use the current DII runtime and deployment assets under `apps/identity-core` until deployment packaging is explicitly migrated. This service wrapper does not provision infrastructure or change production routing.
