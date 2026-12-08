# Production smoke-test plan

**Status: plan only. No production smoke test has been run or authorized. Use synthetic accounts and non-production evidence only.**

## Current expected behavior before production approval

The production Identity Core entrypoint must fail closed before binding an HTTP listener while its release gate remains active. The MCS verification route must remain disabled and return HTTP 503 with the no-persistence release-block code. A successful health check or green CI run is not permission to enable a route.

## Pre-deployment checks
- Confirm exact deployed artifact SHA/digest and configuration revision match the approved release record.
- Confirm environment is the intended isolated target; verify production credentials and customer data are not present in test context.
- Confirm provider/issuer/KMS/HSM configuration is approved and secrets are delivered only through the approved manager.
- Confirm edge/origin restrictions, TLS, WAF/DDoS, egress, IAM/SSM and alerting are active.
- Confirm telemetry contains only the approved operational allowlist.

## Identity Core smoke checks (only after deployment authorization)

1. Check process startup and expected service identity.
2. Check liveness and readiness separately.
3. Verify each configured customer identity, metadata, signing and rate-limiter health check returns exactly true.
4. Authenticate a dedicated synthetic test identity only if the customer/controller explicitly approved that synthetic production test.
5. Verify session expiry and original authTime behavior, logout and revocation.
6. Verify OIDC discovery/JWKS, token signature, issuer/audience, PKCE, consent and token revocation using approved synthetic clients.
7. Verify tenant isolation, application/service-identity revocation and denied cross-tenant access.
8. Confirm rate limiter outage fails closed and no provider exception details escape.
9. Confirm graceful SIGTERM shutdown drains within the approved bound and does not roll back state.

## Verification route smoke checks

Before route activation:
- Confirm route returns the approved 503 disabled response.
- Confirm no evidence is sent to any external provider.
- Confirm no document/biometric/evidence data is persisted anywhere.
- Confirm disabled-route attempts produce only approved minimal security metadata.

After separate route activation authorization:
- Use synthetic test evidence approved by the provider and customer.
- Confirm consent, tenant, country, product and evidence-type authorization before provider execution.
- Confirm malformed/unsupported evidence does not trigger provider calls.
- Confirm timeouts, redirects, provider outage, malformed responses and rate limiting fail closed.
- Confirm only normalized allowlisted results are returned.
- Confirm request/response evidence and secrets are absent from logs, traces, metrics, crash reports, caches, queues and backups.
- Confirm route can be disabled immediately and remains disabled after restart.

## Pass/fail record

For each test record ID, exact SHA/artifact/configuration, test identity reference (non-sensitive synthetic identifier only), environment, timestamp, expected result, actual result, evidence pointer and tester. Never record passwords, tokens, keys, identity documents, biometrics, raw provider payloads or personal data.

Any unexpected persistence, unauthorized provider call, tenant-crossing result, invalid signature acceptance, stale revocation or unapproved route activation is an immediate FAIL and STOP. Keep the affected route disabled and invoke the incident-response process.
