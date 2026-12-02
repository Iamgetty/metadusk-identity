# MTS — Metadusk Trust Services

MTS is the trust, verification and risk-orchestration service within Metadusk Identity. It provides provider-neutral contracts and orchestrates approved third-party adapters for identity verification, business verification, document/evidence checks, biometrics, screening and transaction trust.

## Service boundary

- Service ID: `metadusk-mts`
- Runtime: Node.js 24+
- Runtime implementation: `apps/verification`
- Entrypoint: `apps/verification/dist/server.js`
- Health: `/health/live` and `/health/ready`

The service directory is the stable MTS service boundary. The existing implementation remains in `apps/verification` so current imports, build configuration, deployment definitions and CI paths continue to work while the service is separated.

## Run

From this directory:

```sh
npm run install:runtime
npm run build
npm start
```

## Tests and operations

```sh
npm run typecheck
npm test
npm run package:ocr-assets
```

## Provider and privacy boundaries

MTS uses explicit third-party provider adapters. Supported request types and SDK contracts do not mean a provider has been connected, qualified or approved in a jurisdiction. The service must fail closed when required live coverage or an approved adapter is unavailable.

Customer-installed mode remains headless, stateless and database-free. It must not retain customer identity records, credentials, sessions, MFA secrets, submitted evidence, screening results or transaction payloads. Use opaque customer-controlled subject and transaction references.

## Deployment

Use the current MTS runtime and deployment assets under `apps/verification` until deployment packaging is explicitly migrated. This service wrapper does not provision infrastructure or change production routing.
