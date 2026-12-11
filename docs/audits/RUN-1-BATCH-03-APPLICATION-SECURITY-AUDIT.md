# Run 1 — Batch 03: Independent Application Security Audit

## Status

In progress. Source review has identified ten security findings (eight moderate/high and two low) and applied candidate remediations: an authenticated identity override in HTTP authorization/consent routes, premature authorization-code consumption before PKCE verification, and federated-token resurrection after resource audience re-registration. The updated regression suite must pass on the final candidate head; this report does not claim a completed independent penetration test or a full application security sign-off.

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

- The initial workflow run and candidate SHA above are historical; they are superseded by the exact-head verification recorded under B03-002 below.
- The current branch head `99ca68a6267b16e75453ff0ce3c1f10262e71d75` has completed CI successfully: all seven distinct jobs passed, including identity-core tests, service typecheck/tests, CLI, SDK, container/Compose validation, secret/dependency/SBOM checks, and the production-release gate.
- The application-source fixes were tested at `294390b71065d254e2023ca6c14325bb7143525f`; the later commit to `99ca68a...` changed only this audit report.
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

- Application-source candidate head: `294390b71065d254e2023ca6c14325bb7143525f`.
- Pull-request workflow run #947 (`46670650561`) completed successfully on that exact source head.
- Current branch head: `99ca68a6267b16e75453ff0ce3c1f10262e71d75`. The later commit updates this audit report only; no application source changed after the successful source-head run.
- Exact-current-head check-runs were independently re-queried: all seven distinct jobs completed successfully (the API returns duplicate workflow entries for push and pull-request events).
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


## Additional source-review coverage (2026-12-01)

After the first two findings were fixed, the candidate was reviewed further across OIDC token issuance and validation, token and consent revocation, PostgreSQL state-store locking, client lifecycle, product federation, and the HTTP OAuth endpoints.

### Concurrency and lifecycle observations

- PostgreSQL OIDC state creation, consent persistence, authorization-code redemption, and token recording use transactions and lock active identities and applications. Authorization-code redemption checks the PKCE challenge again in the atomic one-time update.
- Identity suspension/closure revokes sessions, pending consents, unredeemed authorization codes, active consents, and recorded OIDC access tokens in the PostgreSQL identity-status transaction.
- Application revocation marks the client inactive and revokes its consents, pending requests, unredeemed codes, and recorded OIDC access tokens in one transaction. Subsequent client and token validation also checks active client/identity state.
- Product-federation validation rechecks resource status, allowed client membership, client status, identity status, and token revocation; revoking a resource therefore causes validation to reject its outstanding federated tokens.
- The durable adapters use row locks and transactional checks to serialize the reviewed identity/client lifecycle operations against OIDC state creation and token recording.

The additional review established B03-003 above. The lifecycle and concurrency observations below are limited to the reviewed source paths and do not replace concurrency testing under a live PostgreSQL deployment, external penetration testing, or independent reviewer acceptance.

### Remaining scope

The following areas remain open for systematic review and test evidence before Batch 03 can be accepted:

1. Customer identity-provider adapters: trust boundaries, claim validation, error handling, and lifecycle consistency.
2. Account recovery and MFA: reset/verification tokens, WebAuthn/TOTP challenge binding, rate limiting, and replay protection.
3. HTTP/API hardening: request limits, content types, parser errors, CORS/CSRF assumptions, security headers, and logging redaction.
4. Authentication/session edge cases: cookie attributes, fixation, replay, logout and concurrent expiry/revocation.
5. Federation and tenant isolation: negative tests for resource/client/owner cross-tenant combinations and race behavior.
6. Dependency and configuration risks beyond the automated supply-chain workflow.

The candidate remains draft and unmerged. Independent review from `deukleinz` is still pending. Production remains NOT APPROVED.


## Finding B03-003 — Federated tokens could survive resource revocation after audience re-registration

**Severity:** Moderate  
**Affected component:** `apps/identity-core/src/product-federation.mjs` and federation registry validation

### Evidence

Federated access tokens previously carried the audience and client ID but not the identity of the resource registration that authorized issuance. Validation looked up the current resource by audience. The PostgreSQL registry intentionally permits a revoked audience to be registered again and returns the active registration first. Consequently, a token issued under a revoked registration could be evaluated against a replacement registration with the same audience and client allow-list, contrary to the existing invariant that resource revocation invalidates its outstanding tokens.

### Remediation applied in candidate

- Federated tokens now include a signed `resource_id` claim identifying the exact resource registration used for issuance.
- Validation requires the current active resource registration ID to equal the signed `resource_id`; matching audience alone is insufficient.
- The token verifier rejects federated tokens without a string `resource_id`.
- Added an in-memory regression test that revokes a resource, registers a replacement with the same audience and client, and verifies the old token remains invalid.
- Extended the PostgreSQL integration test to exercise the same revoke-and-re-register sequence against the durable registry.

### Verification status

- Source and regression-test changes are committed to the Batch 03 candidate branch.
- The latest candidate head and CI results are being rechecked after these changes; this report does not yet claim that the new tests have passed.
- PostgreSQL integration coverage is present but requires the configured CI PostgreSQL service to execute it.


## Finding B03-004 — Customer session verification could refresh authentication time on every request

**Severity:** Moderate  
**Affected component:** `apps/identity-core/src/customer-identity-provider.mjs`

### Evidence

The customer identity adapter accepted a verified session response without an `authTime` and substituted the current time on every successful `authenticate(token)` call. That value is passed into the OIDC authorization flow and emitted as the ID token's `auth_time` claim. A long-lived customer session whose provider omitted its original authentication timestamp could therefore appear newly authenticated on each request, undermining relying-party checks that use `auth_time` to enforce recent authentication or step-up requirements.

### Remediation applied in candidate

- Customer `verifySession` responses must now include a valid, non-future original `authTime`.
- The adapter preserves and returns that timestamp unchanged rather than refreshing it on each session validation.
- Missing or future authentication times fail closed; the invalid customer session is revoked best-effort.
- The provider fixture now persists the original authentication timestamp across verification.
- Added regression tests for timestamp stability, missing timestamps, and future timestamps.

### Verification status

- Source and regression tests are committed to the Batch 03 candidate.
- Current-head CI must complete before this remediation is considered verified.
- Provider contract implementers must persist the authentication time associated with the customer-owned session and return it on every verification.


## B03-004 follow-up — login timestamp validation and rejected-session cleanup

A second pass found that the initial B03-004 remediation still allowed authenticate() to omit authTime at login and substituted the current time in the returned login result. It also validated the provider session before entering the cleanup block, so a malformed session response could leave a customer-issued session active.

The candidate now:
- Requires authenticate() and verifySession() to return a valid, non-future original authTime.
- Returns the provider's original timestamp unchanged; no timestamp is synthesized.
- Revokes a customer-issued session on login when the provider returns a malformed session, including missing/future authentication time, when a valid session token is present.
- Documents the requirement in docs/verification-platform/provider-adapter-contract.md.
- Adds regression tests for missing and future login timestamps and verifies rejected sessions are revoked.

The push-triggered workflow on SHA 80a0230f6f8728de26e4640fc8658906cae635b7 failed one unrelated parser test: validates PNG containers in a disposable child process timed out with EvidenceParserUnavailableError. The PR-triggered workflow on the same SHA passed all seven jobs. This is recorded as a CI discrepancy/flaky parser-isolation test, not ignored. The later strict-login changes have a new exact-head CI run pending; no test success is claimed for those later commits yet.


## B03-004 follow-up — OIDC authorization rejects missing authentication time

A defense-in-depth review found that OpenIdConnectServer.beginAuthorization() independently replaced a missing or malformed authTime with the current server time. Although the customer provider adapter now requires the original timestamp, this fallback could still manufacture a recent auth_time if another authentication-service implementation or integration omitted it.

The OIDC service now requires a valid, non-future authTime and stores that original timestamp in the authorization request; it no longer falls back to the current time. Unit coverage rejects missing and future values, and the OIDC/PostgreSQL fixtures now supply their authenticated timestamp explicitly.

This additional change is in the candidate after the earlier parser-test discrepancy. CI on the latest exact head is pending and must pass before the expanded remediation is considered verified.


## Customer recovery and MFA provider-boundary review

Reviewed apps/identity-core/src/customer-account-security.mjs and its HTTP tests. The adapter validates input shapes, constrains WebAuthn response fields, delegates customer-owned operations with tenant context, maps provider failures to generic errors, and exposes only normalized results. The HTTP routes have rate-limit hooks and tests for rejection/fail-closed behavior. The platform does not itself own customer reset tokens, TOTP seeds, recovery codes, WebAuthn credential state or provider-side session records.

The critical semantics therefore remain the responsibility of each customer provider: purpose/tenant/subject-bound single-use reset and verification tokens; password-reset session revocation; one-time MFA challenges; TOTP replay prevention; WebAuthn origin/RP ID/challenge/credential/counter verification; and rate limiting at the provider. The generic customer-provider conformance runner does not yet exercise these account-security semantics against a live or customer-owned provider. A new provider qualification section records the mandatory tests and evidence. This is an open qualification gate, not a claim that any external provider has passed.


## Finding B03-005 — OAuth form parser accepted duplicate security parameters

**Severity:** Moderate (protocol parameter ambiguity)

The shared OAuth form parser returned URLSearchParams without rejecting duplicate keys. The HTTP handlers use get() to select values such as grant_type, code, redirect_uri, code_verifier, client_id and token. Accepting repeated security-sensitive parameters creates ambiguous request semantics and can cause different clients, gateways or upstream components to interpret the same request differently.

The parser now rejects duplicate decoded parameter names before any OAuth/OIDC endpoint processes the form. Regression coverage submits duplicate grant_type values to the token endpoint and expects HTTP 400. This change is in the candidate; exact-head CI is pending and must pass before the remediation is considered verified.


## Candidate verification update — 2026-12-01

After updating the product-federation OIDC fixture to supply the required original authentication timestamp, push-triggered workflow run #1010 (`46676199624`) completed successfully on exact candidate SHA `80d496b7f4f9da9899015001858402094b0d0a84`. All seven jobs passed: identity-core tests (including PostgreSQL integration), service typecheck/tests, SDK, CLI, self-hosted container/Compose validation, secret/dependency/SBOM checks, and the production-release gate. The PR-triggered workflow for the same SHA was still pending at the time of this update; the successful exact-SHA push run is the completed verification evidence. No local test execution is claimed.

The PR remains draft and unmerged. Independent review has not yet been submitted. Batch 03 remains in progress pending review and completion of the remaining audit scope, including provider-side account-security qualification and further negative tenant/session/federation testing. Production remains NOT APPROVED.


## Finding B03-006 — Browser identity session cookie was not host-prefixed

**Severity:** Moderate (cookie injection/session confusion risk where sibling subdomains are not equally trusted)

The browser OIDC authorization endpoint reads the `mdi_session` cookie. Although the cookie was Secure, HttpOnly and SameSite=Lax, the name did not use the browser-enforced `__Host-` prefix. A sibling subdomain could therefore set a parent-domain cookie with the same name; when both cookies are sent, the parser selected the first matching value. This creates a cookie-tossing/session-confusion risk for browser authorization requests in deployments with less-trusted sibling subdomains.

The candidate now sets, clears and reads only `__Host-mdi_session`, with Secure and Path=/ and no Domain attribute. Regression coverage checks the prefix/attributes and verifies the legacy cookie name is not accepted by the OIDC authorization endpoint. This change is in the candidate; exact-head CI is pending.


## Candidate verification update — 2026-12-01 (host-cookie revision)

Push-triggered workflow run #1012 (`46676794724`) completed successfully on exact candidate SHA `c3b921eb320121f312864f19912a3d12b002b6de`. All seven jobs passed, including identity-core/PostgreSQL tests, service typecheck/tests, SDK, CLI, container/Compose validation, secret/dependency/SBOM checks, and the production-release gate. This exact source head includes the strict ISO authTime checks, the duplicate OAuth form-parameter rejection, the `__Host-mdi_session` cookie change and the related regression tests. The PR-triggered workflow for this SHA was pending when checked; the completed push workflow is the exact-SHA evidence. No local test execution is claimed.

The candidate remains draft and unmerged. Independent reviewer submission is still outstanding. Batch 03 remains in progress until independent review and remaining provider/tenant negative tests are complete. Production remains NOT APPROVED.


## Customer-provider conformance enhancement — session tenant isolation

The existing customer-provider conformance runner checked provider-side tenant isolation for identity lookup, but did not independently test that a session issued in one tenant is rejected when verified with another tenant context. The runner now adds a dedicated `session-tenant-isolation` check using a foreign synthetic tenant context. A regression test deliberately supplies a provider implementation that ignores tenant context during `verifySession()` and confirms the conformance report fails. This remains synthetic-fixture coverage; a customer-owned provider must still be qualified in its own isolated tenant.


## Customer identity provider contract versioning

The stricter original-authTime requirement is backward-incompatible with customer identity provider contract 1.x. The candidate therefore bumps `CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION` to `2.0.0`, updates the synthetic conformance fixtures and capability matrix, and documents the migration. Providers declaring 1.x are rejected rather than silently treated as compatible. No live provider is configured or activated. Exact-head CI is pending for this versioned change.


## Finding B03-007 — S256 PKCE challenge accepted verifier-length values

**Severity:** Low (protocol validation/correctness)

The authorization endpoint reused the code-verifier length pattern for the S256 code challenge. A valid SHA-256 digest encoded as unpadded base64url is exactly 43 characters, whereas the verifier itself may be 43–128 characters. The endpoint therefore accepted malformed 44–128-character challenges that could never match a compliant verifier.

The candidate now validates S256 challenges with a separate exact-43-character base64url pattern while retaining the 43–128-character verifier rule. Regression coverage rejects a 44-character challenge. Exact-head CI is pending for this change.


## Candidate verification update — 2026-12-01 (provider v2 / PKCE revision)

Push-triggered workflow run #1016 (`46678073058`) completed successfully on exact candidate SHA `0909cadc5cd20b8b66e962f3d598b2bc5102aa37`. All seven jobs passed: identity-core tests (including PostgreSQL integration and the new session-tenant-isolation conformance test), service typecheck/tests, SDK, CLI, container/Compose validation, secret/dependency/SBOM checks, and production-release gate. This exact source head includes customer identity provider contract 2.0.0, strict ISO authTime enforcement, duplicate OAuth form rejection, host-prefixed browser session cookie, and exact S256 PKCE challenge validation. The PR-triggered workflow for the same SHA had all six verification jobs pass, with its production-release gate still running when checked. No local test execution is claimed.

The PR remains draft and unmerged. Independent reviewer submission remains outstanding. Provider-side recovery/MFA semantics and real customer-provider qualification remain open. Production remains NOT APPROVED.


## Finding B03-008 — Duplicate OIDC authorization query parameters were ambiguous

**Severity:** Moderate (authorization request parameter pollution)

The browser GET authorization endpoint read OAuth/OIDC parameters with `URLSearchParams.get()`, which silently selects one value when a parameter is repeated. This left duplicate `client_id`, `redirect_uri`, `state`, `nonce` or PKCE parameters ambiguous between intermediaries and the authorization server. The candidate now rejects any duplicate authorization query key before authenticating or creating authorization state. A browser OIDC regression test submits a duplicated `client_id` and expects `invalid_request`.

## Finding B03-009 — Recovery rate-limit keys did not distinguish email and token subjects

**Severity:** Moderate (recovery abuse-control granularity)

Password-reset requests and password-reset/email-verification completions previously invoked the rate limiter without a subject key. That forced all attempts for each action into a shared bucket and prevented the limiter from applying per-email/per-token controls. The candidate now passes a one-way SHA-256 subject key for normalized email addresses and opaque reset/verification tokens; raw email addresses and tokens are never passed as limiter subjects. New HTTP tests assert the hash format and verify rejected requests do not reach the provider.

## Finding B03-010 — ISO-shaped timestamps could contain impossible calendar dates

**Severity:** Low (timestamp validation correctness)

The customer-provider `authTime` and account-security session metadata validators relied on `Date.parse()` after a shape check. JavaScript normalizes some impossible dates (for example, February 30) instead of rejecting them. The candidate now validates calendar day/month/leap-year and clock components before parsing. Regression tests reject impossible dates for authentication time and session metadata.

The fixes and regression tests above are candidate changes. Exact-head CI is pending.


## Candidate update — recovery/MFA conformance and final exact-head CI (2026-12-01)

The candidate now includes a dedicated importable customer account-security conformance runner at `apps/identity-core/src/customer-account-security-conformance.mjs`, with synthetic fixture tests. It verifies generic known/unknown recovery-request response parity, reset and email-verification token tenant/purpose binding, expiry, concurrent single-use redemption, replay rejection, subject binding, session invalidation after password reset, MFA challenge tenant/subject binding and expiry, TOTP enrollment/step-up replay, and session invalidation after MFA disablement. It requires explicit synthetic-write authorization, reserved conformance tenant/identity identifiers, `.test` email addresses, synthetic mail-sink tokens and session-observation callbacks. Reports omit tenant IDs, subjects, emails, tokens and provider errors. Documentation explicitly states that fixture tests do not qualify a live customer provider and that WebAuthn cryptographic verification and recovery-code lifecycle still require provider-specific evidence.

The HTTP/account-security regression suite now also verifies hashed email/token rate-limit subjects and that rejected requests do not reach the customer provider. The strict calendar-date validators reject impossible dates in customer `authTime` and session metadata.

**Exact source head:** `5d6761152c44ba300fcc0370bc86c3e2d407ea22`. Push workflow run #1025 (`46681716388`) completed successfully with all seven jobs passing: Identity Core tests (including PostgreSQL integration), service typecheck/tests, SDK, CLI, self-hosted container/Compose validation, secret/dependency/SBOM checks, and the production-release gate. The PR-triggered workflow for the same SHA was still running its aggregate release gate when this report was prepared. Earlier intermediate CI failures were caused by incomplete synthetic fixtures and test expectations while the conformance runner was being added; those were corrected, and the latest exact source head passes the complete push workflow. No local test execution is claimed.

PR #44 remains draft and unmerged. Independent review remains outstanding. The account-security runner tests only synthetic fixtures; no customer-owned provider has been activated or qualified. WebAuthn cryptographic-origin/RP-ID/signature/counter checks and recovery-code issuance/consumption remain provider-specific qualification requirements. Production remains NOT APPROVED.


## Finding B03-011 — Encoded delegated identity subjects bypassed control-character validation

**Severity:** Low (input-validation consistency and downstream handling)

### Evidence

`customerIdentityId()` rejects NUL, C0 control characters and DEL when creating a delegated identity identifier. The inverse `decodeCustomerIdentityId()` previously checked canonical base64url encoding, tenant binding and subject length, but did not repeat that character restriction. The account-security adapter contained a separate decoder with the same gap. A caller able to submit a crafted `mdi_ext_` identifier could therefore pass a subject containing control characters to customer-provider lookup or account-security methods. This is not evidence of a cross-tenant authorization bypass; it is an inconsistent validation boundary that could produce unsafe downstream handling.

### Remediation in PR #172

- Both delegated identity decoders now reject NUL, C0 controls and DEL.
- Regression tests verify malformed encoded subjects are rejected before provider methods are called.
- Exact branch head at initial PR creation: `a49f75edaa9bc30374212d500a36fa39557479df`; documentation updates and their exact-head CI are pending.

### Verification limits

No local test execution is claimed. No live customer provider, database, infrastructure, secret or production environment was accessed. Batch 03 remains in progress; this finding does not complete the remaining session, tenant-isolation, HTTP hardening, federation and provider qualification scope.


## 2026-12-08 — B03-011 merged and B03-012 identified

### B03-011 disposition
PR #172, `security(dii): reject control characters in delegated identity subjects`, merged to `main` at `183d3e0a2f315a821e87051f7504f7514e8e2ea7`. The exact PR head completed its three required GitHub Actions workflows successfully and had an approval before merge. Both delegated identity decoders now reject NUL, C0 controls and DEL before invoking customer provider methods. This supersedes the earlier text in this audit describing the finding as awaiting CI/merge.

### Finding B03-012 — OIDC ID-token audience/authorized-party claim validation was incomplete

**Severity:** Low (OIDC protocol validation consistency; requires a signed token from the configured identity provider)

The built-in OIDC authorization-code provider previously checked that the configured client ID appeared in `aud`, and checked `azp` only when there were multiple audiences. It did not require every audience value to be a non-empty string, reject duplicate audience values, or reject an incorrect `azp` when a single audience was present. This accepted malformed or contradictory audience metadata from a signed ID token rather than enforcing the OIDC audience/authorized-party contract.

**Candidate remediation in PR (pending):**
- Require `aud` to be a non-empty string or a non-empty array of unique non-empty strings.
- If `azp` is present, require it to equal the configured client ID; continue requiring it for multiple audiences.
- Add synthetic RSA/JWKS regression tests for a valid single audience, non-string array members, incorrect single-audience `azp`, and missing multi-audience `azp`.

No provider credentials, customer accounts, databases, infrastructure, production routes or deployment were used. The tests are synthetic and do not qualify a real customer identity provider. Exact-head CI and review are pending.


## 2026-12-08 — Circle 1 Batch 03 first-half disposition

The first-half Batch 03 implementation and regression scope for Circle 1 is complete on `main`. This disposition supersedes the earlier pending statements for B03-011 and B03-012 and historical candidate-only descriptions where they conflict with merged state.

### Merged implementation
- PR #172 — B03-011 delegated identity subject control-character validation — merged as `183d3e0a2f315a821e87051f7504f7514e8e2ea7`.
- PR #173 — B03-012 OIDC audience and authorized-party claim validation — merged as `3ab22a02eb0210f983e77d9c24dffc2bb39d0a9a`.
- PR #175 — durable OIDC client-version invalidation and stale refresh-token-family revocation — merged as `074aa2e9e8d3ffb96ecc14750531436600d9b831`.
- PR #176 — session-creation/suspension race regression, cross-organisation session-administration denial, duplicate OAuth form rejection and invalid OAuth content-type rejection — merged as `425116cacafb7db54a22523a2680f4f35090ab7e`. Exact tested source head: `9041b17625e844f1a72031a0bb873fb6e5ee4495`.

### Exact-head verification
- PR #176 Verification Platform CI run `48121372146` completed successfully, including Identity Core tests, service tests/typecheck, SDK and CLI tests, container/Compose validation, MTS isolated-image qualification, parser seccomp checks, dependency/SBOM checks and the production-release gate.
- PR #176 GitHub-hosted staging runtime smoke run `48121372102` completed successfully, including first-party PostgreSQL account-security integration and synthetic provider runtime/HTTP smoke.
- PR #176 dedicated DII signer Worker configuration validation run `48121372173` completed successfully; validation did not deploy the Worker.
- PR #175 exact-head runs `48119741110`, `48119741352` and `48119741433` completed successfully. PR #173 exact-head CI and approval were completed before merge.
- No local test execution is claimed. Evidence is GitHub-hosted CI and synthetic staging only.

### Circle 1 boundary and limits
- Circle 1 includes the already-integrated Batch 1 and Batch 2 work plus the first-half Batch 03 security implementation and regression work described above.
- The merged work preserves DII database-free/delegated operation and optional customer-owned database operation; it does not introduce a mandatory Metadusk-owned database.
- This is not a declaration that all of Batch 03, the full Run 1 security audit, independent penetration testing, live customer-provider qualification, privacy/legal acceptance, operational recovery qualification, or production launch gates are complete.
- No production deployment, public route activation, live customer provider credential use, AWS/Cloudflare infrastructure mutation, MTS policy relaxation, or paid infrastructure was performed.

**Circle 1 status: COMPLETED (source integration and exact-head CI/staging evidence). Production launch remains separately gated.**
