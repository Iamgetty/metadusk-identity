# Run 1 — Batch 03: Independent Application Security Audit

## Status

In progress. Source review has identified and patched two OIDC security defects: an authenticated identity override in HTTP authorization/consent routes, and premature authorization-code consumption before PKCE verification. The updated regression suite must pass on the final candidate head; this report does not claim a completed independent penetration test or a full application security sign-off.

Candidate PR: https://github.com/Iamgetty/metadusk-identity/pull/44

## Finding B03-001 — Authenticated OIDC identity could be overridden by request JSON

**Severity:** High  
**Affected routes:** `POST /oauth2/authorize`, `POST /oauth2/consent`

### Evidence

Both routes authenticated a session and then built service arguments using an object literal in which the authenticated `identityId` appeared before a spread of the caller-controlled JSON body. JavaScript object spread semantics allow later properties to overwrite earlier properties.

For authorization, the body could replace both `identityId` and `authTime`. For consent, the body could replace `identityId`. This meant a caller could attempt to create or complete an OIDC flow as an identity other than the identity represented by their validated session.

The OIDC service itself checks that pending consent is bound to the supplied identity, but the HTTP layer was allowing the caller to choose that identity. That undermined the session-to-identity binding.

### Remediation applied in candidate

- Spread validated request fields first.
- Set `identityId` from the authenticated session after the spread.
- Set `authTime` from the authenticated session after the spread.
- Added an HTTP regression test that submits a victim identity ID and forged authentication time, then verifies the resulting ID token subject is the authenticated caller and not the victim.
- Expanded verification workflow branch filters so security audit branches trigger the full verification pipeline.

### Verification

- GitHub Actions run: https://github.com/Iamgetty/metadusk-identity/actions/runs/46668891094
- Candidate head: `eb6dc2754a0dbf2436c9322f53faef3423c9fdc5`
- At report creation, CLI, SDK, container/Compose, and secret/dependency/SBOM jobs had passed; service and identity-core test jobs were still running. Final CI result must be checked before acceptance.
- No local test execution is claimed.

## Finding B03-002 — Authorization code consumed before PKCE verification

**Severity:** Moderate (authorization-flow denial of service)  
**Affected components:** `apps/identity-core/src/oidc-server.mjs`, `apps/identity-core/src/postgres-persistence.mjs`

### Evidence

The authorization-code exchange path marked a code as redeemed (or deleted it from the in-memory map) before validating the supplied PKCE verifier. A party that obtained an authorization code could submit a wrong verifier first and invalidate the legitimate client's code. The PostgreSQL state-store path had the same ordering: `redeemAuthorizationCode` updated `redeemed_at` before the OIDC service checked the verifier.

### Remediation applied in candidate

- In-memory authorization codes are now checked against the PKCE S256 challenge before being deleted.
- PostgreSQL state storage exposes a non-consuming challenge lookup.
- PostgreSQL redemption now requires the already-verified challenge and repeats that challenge match inside the atomic update predicate, preserving one-time redemption under concurrent requests.
- Updated the unit test: a wrong verifier must fail without consuming the code; the correct verifier may then exchange it once; replay must fail.
- Updated the PostgreSQL integration test to exercise a wrong verifier followed by a successful correct-verifier exchange.

### Verification

- Exact candidate head: `294390b71065d254e2023ca6c14325bb7143525f`.
- Pull-request workflow run #947 (`46670650561`) completed successfully on that exact head; all seven jobs passed, including identity-core unit and PostgreSQL integration tests, service typecheck/tests, container/Compose validation, CLI, SDK, security/SBOM, and production-release gate.
- Push workflow run #946 (`46670641415`) was still pending at the time of this report update; the exact-head pull-request workflow is green.
- No local test execution is claimed.

## Remaining Batch 03 audit scope

The following still require systematic review and test evidence before Batch 03 can be accepted:

1. Authentication and session lifecycle: login, logout, expiry, revocation, cookie handling, fixation, replay, and concurrent requests.
2. Authorization boundaries: organisation membership, role changes, tenant isolation, service identities, and resource ownership.
3. OAuth/OIDC: client authentication, redirect handling, PKCE, state/nonce, token audience/issuer/type, revocation, introspection, and federation.
4. Customer identity-provider adapters: trust boundaries, claim validation, error handling, and lifecycle consistency.
5. Account recovery and MFA: reset/verification tokens, WebAuthn/TOTP challenge binding, rate limiting, and replay protection.
6. HTTP/API hardening: request limits, content types, parser errors, CORS/CSRF assumptions, security headers, and logging redaction.
7. Persistence and concurrency: transaction boundaries, uniqueness, race conditions, replay protection, and cross-tenant access.
8. Dependency and configuration risks beyond the automated supply-chain workflow.

## Limits and safety

- This is a repository source review and automated-test effort, not an external penetration test.
- No production environment, customer records, production credentials, live customer identity provider, or trust-anchor configuration was accessed or changed.
- The candidate is draft and unmerged. Production remains NOT APPROVED.
