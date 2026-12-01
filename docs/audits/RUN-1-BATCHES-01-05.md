# Audit Run 1 — Batches 01–05

**Status:** Completed for the reviewed snapshot; re-audit against the latest Batch 15 head is required before integration  
**Audit target:** `feature/production-hardening-batch-15` at `0e04edbb91d27cbb56a9c0b786ba14b4055bd13b` (reviewed snapshot); audit fixes are isolated on the working branch  
**Working branch:** `feature/audit-run-1-batches-01-05`  
**Scope:** Identity Core, Authentication, Account Security, Sessions & Access Control, OAuth 2.0.

This audit is separate from the 15 implementation batches. Existing completed work is not reopened unless a defect is found.

## Audit batch results

| Batch | Status | Notes |
|---|---|---|
| 01 — Identity Core | Passed | Validation and lifecycle reviewed; suspension/closure invalidates sessions and OIDC grants; regression coverage added. |
| 02 — Authentication | Passed | Login and registration throttling added before password verification/hash work; CI passed. |
| 03 — Account Security | Passed | Customer-provider delegation and MFA input validation reviewed; provider-specific recovery/WebAuthn qualification remains an external gate. |
| 04 — Sessions & Access Control | Passed | Session lifecycle and active-organisation enforcement reviewed; service-identity HTTP authentication/token issuance remains unfinished. |
| 05 — OAuth 2.0 | Passed | Token validation, durable revocation behavior reviewed; revoked-client token validation defect fixed and tested. |

## Confirmed findings

| Audit area | Finding | Severity | Status |
|---|---|---:|---|
| Authentication | The unauthenticated `POST /v1/sessions` login route did not invoke the configured account-security rate limiter. The self-hosted profile requires a distributed limiter, but login attempts bypassed it, leaving password verification exposed to repeated credential-guessing and CPU-exhaustion attempts. | High | Fixed with hashed account key + request-IP context; CI pending |
| Identity Core / Account Security | The public `POST /v1/identities` registration route did not invoke the configured rate limiter before password hashing, allowing repeated unauthenticated scrypt work. | Medium | Fixed with hashed account key + request-IP context; CI pending |
| OAuth 2.0 / OIDC | In the in-memory OIDC state path, consent revocation invalidated issued access tokens but left pending consent requests and unredeemed authorization codes usable. This differed from the PostgreSQL state-store behavior and allowed a code issued before revocation to be redeemed afterward. | High | Fix committed; CI verification pending |
| Account Security | TOTP enrollment accepted an `otpauth://hotp/` provisioning URI even when the requested MFA method was TOTP. | Medium | Fixed; CI pending |
| Identity Core / Sessions | In-memory identity suspension did not revoke existing sessions or OIDC grants. A session or token that was not used during the suspended period could become valid again after reactivation. PostgreSQL lifecycle handling already revoked sessions/tokens; the in-memory adapter did not match it. | High | Fixed in memory and aligned PostgreSQL consent revocation; CI pending |
| OAuth 2.0 / OIDC | After identity suspension, PostgreSQL retained a revoked consent row; renewing consent merged the old scope list into the new grant, potentially restoring scopes the user had not re-approved. | High | Fixed; renewed consent replaces revoked scope set; CI pending |
| Sessions & Access Control | Authorization decisions checked membership/service status but did not check whether the organisation itself was active. | High | Fixed; both human and service decisions now fail closed for inactive organisations; CI pending |

## Changes made

- Added the `authentication_login` limiter action to `POST /v1/sessions`, before password verification.
- Added the `identity_registration` limiter action to `POST /v1/identities`, before password hashing.
- Both actions use a SHA-256 pseudonymous account identifier plus request IP context; raw email addresses are not passed to the limiter. Limiter denial returns the existing 429 response and limiter failure returns the existing fail-closed 503 response.
- Added regression tests asserting that denied login and registration requests never reach the authentication or identity service.
- Updated in-memory OIDC consent revocation to remove pending consent requests and unredeemed authorization codes for the revoked identity/client pair, matching the durable PostgreSQL state-store behavior.
- Added regression coverage proving that an authorization code and pending consent request cannot be used after consent revocation.
- Tightened TOTP enrollment response validation to accept only `otpauth://totp/` provisioning URIs; added a regression test rejecting HOTP URIs.
- Added an identity lifecycle hook for the in-memory runtime. Suspension/closure now revokes all sessions, pending OIDC consent, unused authorization codes, stored consent and active OIDC access tokens; reactivation cannot revive old credentials. The PostgreSQL adapter now also revokes OIDC consent in the same identity-lifecycle transaction.

## Verification

- Source-level review completed for batches 01–05 on the audited snapshot.
- Latest audit branch SHA: `2da622026edc0012dfe944dbeb1cab077452dc63`.
- Verification platform CI: [46598083986](https://github.com/Iamgetty/metadusk-identity/actions/runs/46598083986) — all six jobs passed (identity core tests, service typecheck/tests, SDK build/tests, CLI tests, release gate, container/Compose validation).
- Security scan and SBOM: [46598084040](https://github.com/Iamgetty/metadusk-identity/actions/runs/46598084040) — passed.
- OAuth client-revocation regression test included in the verified SHA.
- CI confirms code and automated tests; external provider qualification is not included.
- No production provider, database, trust anchor, or deployment was accessed.
- No merge or deployment performed.

## Open gaps and hardening recommendations

These are not being reported as confirmed vulnerabilities; they require product/contract decisions or follow-up implementation:

- **Service identities:** credentials can be created, rotated, revoked and verified by the registry, but there is no HTTP authentication/token-issuance route for service-identity credentials. The public authorization-decision route currently evaluates the signed-in human identity only. Machine-identity authentication and authorization therefore remain an integration gap.
- **Session response model:** `POST /v1/sessions` sets an HttpOnly cookie and also returns the bearer token in JSON. This supports bearer-token clients, but browser JavaScript can read the token; decide whether browser and native clients need separate response modes.
- **Password hashing profile:** the local adapter uses scrypt `N=16384, r=8, p=1` with a 64 MiB max-memory setting. Compare this with the current password-storage standard for the intended deployment hardware and add a versioned rehash/migration strategy before production enablement.
- **OAuth client revocation (fixed):** synchronous token validation/introspection previously did not check whether the issuing client application had been revoked. Added synchronous lookup for the in-memory registry, fail-closed validation, and regression coverage. Durable/provider-backed clients must use the async validation path.

## Integration caveat

The audit branch is based on an earlier reviewed snapshot (`0e04edbb91d27cbb56a9c0b786ba14b4055bd13`). It has diverged from the current Batch 15 branch head (`a85945bdad58a7975dd2910fad0bbfcaf9116efa`). Audit Run 1 is complete for its reviewed snapshot, but fixes should be reconciled/re-audited against the latest Batch 15 changes before merge. No merge or deployment has been performed.

## Remaining work in this run

- Batch 01: complete identity-core validation, lifecycle, persistence-boundary and data-exposure review.
- Batch 02: finish authentication flow, credential handling, login/session issuance and abuse-control review.
- Batch 03: review recovery, email verification, MFA/WebAuthn and account-security provider delegation.
- Batch 04: review session lifecycle, revocation, organisation membership and authorization enforcement.
- Batch 05: review OAuth 2.0 token issuance, validation, introspection, revocation and durable-state behavior.

Each batch will be marked Passed, In progress, Failed or Blocked only after relevant tests and evidence have been checked.
