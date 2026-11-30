# Metadusk Identity

Metadusk Identity is a provider-neutral, headless identity-verification service and integration toolkit. It is designed for server-to-server use by integrators that own their customer experience, consent collection and evidence capture.

## Repository layout

- `apps/verification` — stateless HTTP service, evidence preflight and verification orchestration
- `packages/verification-sdk` — TypeScript server-side client
- `packages/verification-cli` — local product-selection/configuration CLI
- `packages/verification-assets` — attribution asset
- `docs/verification-platform` — API, integration and product design references

## Development

Requires Node.js 24 or later.

```sh
cd apps/verification
npm ci
npm run typecheck
npm test
```

The SDK and CLI have independent test commands:

```sh
cd packages/verification-sdk && npm ci && npm test
cd packages/verification-cli && npm test
```

## Security and release status

The accepted product rule is strict no-persistence: identity evidence and provider responses must be processed transiently and must not be retained in databases, object storage, caches, logs, traces, analytics, queues or other durable stores.

The production verification route is intentionally disabled and returns HTTP 503 with `verification_disabled_by_no_persistence_policy`. Health and read-only catalogue endpoints may remain available. Do not bypass this gate, configure persistent abuse-control state, or deploy this snapshot as a production verification service.

Passing unit tests does not establish production readiness. Production remains blocked pending independently approved issuer and provider configuration, jurisdiction/legal/privacy review, isolated parser qualification, document/biometric engine assurance, operational controls and independent security testing. No provider integration or production deployment is authorized by this repository.

## License

Proprietary. All rights reserved. Public repository visibility does not grant permission to use, copy, modify, distribute, sublicense or commercially exploit this software. See [LICENSE](LICENSE).
