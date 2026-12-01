# Audit Run 1 — Batches 01–05

**Status:** In progress  
**Audit target:** `feature/production-hardening-batch-15` at `0e04edbb91d27cbb56a9c0b786ba14b4055bd13b` (reviewed snapshot); audit fixes are isolated on the working branch  
**Working branch:** `feature/audit-run-1-batches-01-05`  
**Scope:** Identity Core, Authentication, Account Security, Sessions & Access Control, OAuth 2.0.

This audit is separate from the 15 implementation batches. Existing completed work is not reopened unless a defect is found.

## Confirmed findings

| Audit area | Finding | Severity | Status |
|---|---|---:|---|
| Authentication | The unauthenticated `POST /v1/sessions` login route did not invoke the configured account-security rate limiter. The self-hosted profile requires a distributed limiter, but login attempts bypassed it, leaving password verification exposed to repeated credential-guessing and CPU-exhaustion attempts. | High | Fix committed; CI verification pending |
| Identity Core / Account Security | The public `POST /v1/identities` registration route did not invoke the configured rate limiter before password hashing, allowing repeated unauthenticated scrypt work. | Medium | Fix committed; CI verification pending |\n| OAuth 2.0 / OIDC | In the in-memory OIDC state path, consent revocation invalidated issued access tokens but left pending consent requests and unredeemed authorization codes usable. This differed from the PostgreSQL state-store behavior and allowed a code issued before revocation to be redeemed afterward. | High | Fix committed; CI verification pending |\n| Account Security | TOTP enrollment accepted an `otpauth://hotp/` provisioning URI even when the requested MFA method was TOTP. | Medium | Fix committed; CI verification pending |\n| Identity Core / Sessions | In-memory identity suspension did not revoke existing sessions or OIDC grants. A session or token that was not used during the suspended period could become valid again after reactivation. PostgreSQL lifecycle handling already revokes these records; the in-memory adapter did not match it. | High | Fix committed; CI verification pending |

## Changes made

- Added the `authentication_login` limiter action to `POST /v1/sessions`, before request-body processing and password verification.
- Added the `identity_registration` limiter action to `POST /v1/identities`, before request-body processing and password hashing.
- Both actions use the request IP context and a null pre-authentication subject; limiter denial returns the existing 429 response and limiter failure returns the existing fail-closed 503 response.
- Added regression tests asserting that denied login and registration requests never reach the authentication or identity service.\n- Updated in-memory OIDC consent revocation to remove pending consent requests and unredeemed authorization codes for the revoked identity/client pair, matching the durable PostgreSQL state-store behavior.\n- Added regression coverage proving that an authorization code and pending consent request cannot be used after consent revocation.\n- Tightened TOTP enrollment response validation to accept only `otpauth://totp/` provisioning URIs; added a regression test rejecting HOTP URIs.\n- Added an identity lifecycle hook for the in-memory runtime. Suspension/closure now revokes all sessions, pending OIDC consent, unused authorization codes, stored consent and active OIDC access tokens; reactivation cannot revive old credentials. The PostgreSQL adapter retains its existing transactional lifecycle handling.

## Verification

- Source-level review completed for the first-pass findings.
- Regression tests added; execution is pending CI.
- No production provider, database, trust anchor, or deployment was accessed.
- No merge or deployment performed.

## Remaining work in this run

- Batch 01: complete identity-core validation, lifecycle, persistence-boundary and data-exposure review.
- Batch 02: finish authentication flow, credential handling, login/session issuance and abuse-control review.
- Batch 03: review recovery, email verification, MFA/WebAuthn and account-security provider delegation.
- Batch 04: review session lifecycle, revocation, organisation membership and authorization enforcement.
- Batch 05: review OAuth 2.0 token issuance, validation, introspection, revocation and durable-state behavior.

Each batch will be marked Passed, In progress, Failed or Blocked only after relevant tests and evidence have been checked.
