# Run 2 — Batch 08: Customer identity providers and external integrations

## Status

In progress. This candidate tightens customer identity-provider session expiry validation. It does not activate a customer provider, invoke any live customer account, provision provider credentials or send evidence to an external verification provider.

Candidate PR: pending creation; stacked on Batch 07 PR #48.

## Finding B08-001 — Customer provider session expiry accepted permissive JavaScript date strings

**Severity:** Moderate (session lifecycle / authentication policy consistency)

### Evidence
The customer identity adapter required a strict ISO-8601 original authentication time but validated session expiry using Date.parse alone. JavaScript accepts some non-ISO strings and normalizes impossible calendar dates. This made the provider contract inconsistent and allowed ambiguous expiry representations to cross the trusted-provider boundary.

### Candidate remediation
- Introduce one strict ISO timestamp validator for provider session timestamps.
- Validate timestamp shape, calendar date, time fields, timezone parsing and finite epoch.
- Require expiry to be in the future for both authenticate() and verifySession().
- Keep original authTime bounded to the past/current time and preserve it unchanged for the lifetime of the session.
- Revoke newly issued sessions when login metadata fails validation; revoke an existing provider session best-effort when verification metadata is invalid.
- Add tests for natural-language date strings, date-only strings and impossible calendar dates on both login and session verification.

## Existing customer-provider controls reviewed

- Identity provider contract version 2.0.0 requires an original authentication timestamp from both authenticate() and verifySession(); the adapter does not refresh authTime.
- Provider exceptions are mapped to generic service-unavailable errors; identity claims are reconstructed from an allowlist.
- Tenant-qualified identity IDs are checked against the configured tenant; provider conformance includes a direct cross-tenant negative test.
- Account-security operations are delegated to the customer; no local recovery secret, password reset token, TOTP seed, WebAuthn credential or customer password store is introduced.
- Account-security conformance requirements document reset-token purpose/subject/tenant binding, single use, session invalidation, TOTP replay controls, WebAuthn challenge/origin/RP ID/signature/counter validation, rate limits and generic failures.
- Customer metadata/OIDC state and KMS/HSM adapters have explicit versioned contracts and isolated conformance harnesses.
- Verification provider HTTP transport pins HTTPS host allowlists, disables redirects, bounds request/response sizes, avoids retries and normalizes transport errors.

## External integration qualification still required

1. Run identity-provider, metadata-store, account-security and signing-provider conformance against a reserved synthetic tenant and non-production provider instances. No live customer account is authorized.
2. Prove provider-side tenant isolation, multi-instance durability, concurrency, session revocation and restart recovery.
3. Prove password reset and email verification purpose/subject/email-version binding, expiry, single-use redemption, replay resistance, generic response parity and session invalidation.
4. Prove TOTP replay prevention, recovery-code single use, MFA disable step-up, WebAuthn origin/RP ID/challenge/signature/counter policy and recovery semantics.
5. Verify provider rate limits and platform edge limits are both active; prove limiter outage fails closed.
6. For each external verification provider, approve exact country/product/evidence scope, legal basis, DPA, subprocessor list, data residency/transfers, retention/deletion, incident response, SLA and provider-side logging.
7. Qualify exact adapter version, TLS/egress controls, redirects, timeouts, cancellation, response limits, no retries, redaction and non-retention with synthetic evidence.
8. Obtain provider-specific security, privacy, legal, operational and independent review evidence before any route or credential is enabled.

## Verification status

Candidate source and tests are in this branch. Exact-head CI is pending. No local test execution is claimed.

## Decision

Batch 08 remains OPEN pending exact-head CI, independent provider-boundary review, synthetic customer-provider conformance reports, external provider contract/privacy/security acceptance and operational recovery evidence.

**Production remains NOT APPROVED.**


## Exact-head CI verification — 2026-12-01

Source/test head `68c098099b6842716f8eae9e60404764f0afd10c` passed all seven jobs in both push workflow run `46695097138` and PR workflow run `46695112940`. The earlier candidate failed because the newly introduced ISO timestamp regular expression had been double-escaped, causing valid provider session expiry timestamps to be rejected. The source regex was corrected and the exact corrected head passed identity-core/PostgreSQL tests, service typecheck/tests, SDK, CLI, container/Compose, secret/dependency/SBOM and the production-release gate. This report update is documentation-only; CI for the new report head must complete. No local test execution is claimed.

PR #49 remains draft and unmerged. Actual customer provider, account-security, WebAuthn, recovery, data-retention and legal/privacy qualification remain outstanding. Production remains NOT APPROVED.
