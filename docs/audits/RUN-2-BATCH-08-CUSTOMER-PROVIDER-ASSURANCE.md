# Run 2 — Batch 08: Customer identity providers and external integrations

## Status

OPEN — candidate source changes exist in PR #49, which remains a draft and has not been merged into `main`. This report distinguishes candidate-branch evidence from current-main implementation. No customer provider has been activated, no live customer account has been invoked, no provider credentials have been provisioned, and no evidence has been sent to an external verification provider.

Candidate PR: https://github.com/Iamgetty/metadusk-identity/pull/49

## Finding B08-001 — Customer provider session expiry accepted permissive JavaScript date strings

**Severity:** Moderate (session lifecycle / authentication policy consistency)

The customer identity adapter required a strict ISO-8601 original authentication time but historically validated session expiry using `Date.parse` alone. JavaScript accepts some non-ISO strings and may normalize impossible calendar dates, creating an ambiguous provider trust boundary.

### Candidate remediation in PR #49

- Introduce one strict ISO timestamp validator for provider session timestamps.
- Validate timestamp shape, calendar date, time fields, timezone parsing and finite epoch.
- Require expiry to be in the future for both `authenticate()` and `verifySession()`.
- Keep original `authTime` bounded to the past/current time and preserve it unchanged for the lifetime of the session.
- Revoke newly issued sessions when login metadata fails validation; revoke an existing provider session best-effort when verification metadata is invalid.
- Add tests for natural-language date strings, date-only strings and impossible calendar dates on both login and session verification.

The candidate implementation is not part of current main until PR #49 is reviewed and merged. Do not treat candidate tests as current-main coverage.

## Existing customer-provider controls reviewed

The current repository contracts and integration harnesses describe:

- Identity provider contract version 2.0.0 requiring an original authentication timestamp from both `authenticate()` and `verifySession()`; the adapter must not refresh `authTime`.
- Generic provider exception handling and allowlisted identity claims.
- Tenant-qualified identity mapping and cross-tenant negative conformance tests.
- Customer-owned account-security operations; no local recovery secret, password reset token, TOTP seed, WebAuthn credential or customer password store is introduced by the delegated launch path.
- Account-security conformance requirements for reset-token purpose/subject/tenant binding, single use, session invalidation, TOTP replay controls, WebAuthn challenge/origin/RP ID/signature/counter validation, rate limits and generic failures.
- Versioned customer metadata/OIDC state and KMS/HSM adapter contracts.
- Verification provider HTTP transport controls for HTTPS host allowlists, redirect refusal, bounded request/response sizes, no retries and normalized transport errors.

These contracts and harnesses are not proof that a real external provider has implemented or passed the required controls.

## External integration qualification still required

1. Review and integrate PR #49 only after current-head CI and independent provider-boundary approval.
2. Run identity-provider, metadata-store, account-security and signing-provider conformance against a reserved synthetic tenant and non-production provider instances. No live customer account is authorized.
3. Prove provider-side tenant isolation, multi-instance durability, concurrency, session revocation and restart recovery.
4. Prove password reset and email verification purpose/subject/email-version binding, expiry, single-use redemption, replay resistance, generic response parity and session invalidation.
5. Prove TOTP replay prevention, recovery-code single use, MFA disable step-up, WebAuthn origin/RP ID/challenge/signature/counter policy and recovery semantics.
6. Verify provider rate limits and platform edge limits are both active; prove limiter outage fails closed.
7. For each external verification provider, approve exact country/product/evidence scope, legal basis, DPA, subprocessor list, data residency/transfers, retention/deletion, incident response, SLA and provider-side logging.
8. Qualify exact adapter version, TLS/egress controls, redirects, timeouts, cancellation, response limits, no retries, redaction and non-retention with synthetic evidence.
9. Obtain provider-specific security, privacy, legal, operational and independent review evidence before any route or credential is enabled.

## Verification status

PR #49's earlier candidate source/test revision passed its reported repository CI runs. The current PR head is documentation-only relative to that candidate, and the PR remains draft/unmerged. Fresh current-main integration evidence and provider-specific conformance evidence are not established by this report. No local test execution is claimed.

## Decision

Batch 08 remains OPEN pending PR #49 review/integration, synthetic customer-provider conformance reports, external provider contract/privacy/security acceptance and operational recovery evidence.

**Production remains NOT APPROVED.**


## Exact-head CI verification — 2026-12-01

Source/test head `68c098099b6842716f8eae9e60404764f0afd10c` passed all seven jobs in both push workflow run `46695097138` and PR workflow run `46695112940`. The earlier candidate failed because the newly introduced ISO timestamp regular expression had been double-escaped, causing valid provider session expiry timestamps to be rejected. The source regex was corrected and the exact corrected head passed identity-core/PostgreSQL tests, service typecheck/tests, SDK, CLI, container/Compose, secret/dependency/SBOM and the production-release gate. This report update is documentation-only; CI for the new report head must complete. No local test execution is claimed.

PR #49 remains draft and unmerged. Actual customer provider, account-security, WebAuthn, recovery, data-retention and legal/privacy qualification remain outstanding. Production remains NOT APPROVED.
