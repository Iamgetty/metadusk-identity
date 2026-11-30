# Verification service

Standalone, provider-neutral HTTP service. It must not depend on an integrator's users, sessions, organizations or database tables.

## Product boundary

This is a headless API. It does not provide dashboards, login screens, verification forms, consent screens, document/biometric capture UX, onboarding flows or end-user portals. Integrators own those experiences. The integrator's frontend must call its own backend; that backend calls this service server-to-server. Never expose service credentials in browser or mobile code.

## Stateless data handling

Identity information is processed transiently in memory to perform a requested check and return a normalized response. Do not retain identity evidence, biometrics, government identifiers, end-user credentials or raw provider responses. Do not write sensitive values to logs, traces, analytics, metrics labels or error reports.

No database, persistence adapter, evidence/result cache, durable queue, file/object storage or other durable operational store is permitted. Mutable buffers should be cleared where practical; managed runtimes do not guarantee physical memory erasure.

## Local development

Requires Node.js 24 or later.

```sh
npm ci
npm run typecheck
npm test
npm start
```

The service listens on `0.0.0.0:8080` by default. Set `PORT` and `HOST` to override.

## Runtime and release gate

The production verification POST route intentionally returns HTTP 503 with `verification_disabled_by_no_persistence_policy`, regardless of runtime/provider configuration. Do not override this gate or introduce persistent coordination state. Process-local rate and concurrency controls are bounded defense-in-depth only; they do not provide fleet-wide quotas, distributed concurrency limits or durable replay prevention.

The production parser requires a separately approved isolated parser socket. Reference systemd units are templates only, not an approved or deployed configuration. No host, provider, country route, issuer, production key or infrastructure change is authorized by this repository.

The service's structural file checks are not a substitute for full decoder isolation, document authenticity, face-match or liveness engines. Production use requires independent engine qualification and security review.
