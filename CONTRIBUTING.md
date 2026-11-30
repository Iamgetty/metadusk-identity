# Contributing

## Review standard

All changes must be made through pull requests. Direct pushes to `main` are not an accepted release process.

Before a pull request is merged:

1. All applicable CI checks must pass.
2. At least one reviewer other than the author must inspect the complete diff and approve it. The repository owner cannot self-approve their own pull request.
3. Security-sensitive changes require review of data handling, logs/telemetry, authorization, dependency changes and the no-persistence boundary.
4. Changes affecting identity evidence parsing, OCR, document validation, provider adapters or issuer trust require domain-specific independent review and documented qualification evidence.
5. The release-gate checklist in `docs/verification-platform/RELEASE-GATES.md` must be satisfied for the intended release stage.

## Data and test safety

- Use synthetic identity data only. Never commit real identity documents, biometrics, government identifiers, credentials, provider payloads or production logs.
- Do not add durable storage, caching, queues, analytics or telemetry for identity evidence or verification results.
- Do not log bearer tokens, raw evidence, provider payloads or sensitive identifiers.
- Do not add production provider credentials or issuer keys to repository files, CI variables or test fixtures.
- Keep the production verification route disabled until all documented release gates are approved.

## Local checks

Use Node.js 24 or later for the service and SDK.

```sh
cd apps/verification && npm ci && npm run typecheck && npm test
cd packages/verification-sdk && npm ci && npm test
cd packages/verification-cli && npm test
```

Passing these checks is necessary but does not establish production readiness.
