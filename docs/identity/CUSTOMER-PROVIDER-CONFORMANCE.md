# Customer-provider conformance execution

This guide covers the initial Batch 15 conformance harness. It is designed for synthetic test tenants only and does not authorize testing production customer accounts.

## Customer identity provider

The identity conformance runner is exported from `apps/identity-core/src/customer-identity-provider-conformance.mjs`. Invoke it from the customer's integration test harness after provisioning a reserved `mdi-conformance-*` tenant and a synthetic subject whose name starts with `synthetic-` or `conformance-`.

Pass:
- the loaded provider object declaring contract version `2.0.0`;
- the reserved conformance tenant ID;
- credentials for a dedicated synthetic identity;
- explicit invalid credentials for negative authentication testing;
- the expected synthetic subject;
- `allowTestWrites: true` only for that reserved tenant;
- `requireHealthCheck: true` when qualifying the self-hosted profile.

The runner checks provider contract version, credential success/failure semantics, health, session verification/revocation, invalid-session rejection, provider-side tenant isolation and a synthetic display-name update that it restores before returning. The report contains a run ID, contract version and test IDs/outcomes only; it excludes tenant IDs, subjects, profile data, credentials, session tokens and provider exception text.

The provider-side tenant-isolation test calls `getIdentity(subject, { tenantId: foreignTenant })` directly. This is intentional: testing only the Metadusk adapter's encoded identity IDs would not prove that the provider itself enforces tenant context.

## Customer identity session authentication time (contract 2.0.0)

The customer identity provider's `authenticate()` and `verifySession()` methods must return the original authentication timestamp as an ISO-8601 `authTime` value. It represents when the customer identity provider actually authenticated the user, remains stable for the lifetime of that session, and must not be later than the current time. The Metadusk adapter rejects missing, malformed or future values and never substitutes the current time during login or session verification. Customer providers must persist this timestamp with their own session record and return it unchanged from `verifySession()`.

## Customer account-security provider requirements

The account-security adapter delegates these operations to the customer's identity provider. A successful adapter shape check does not prove the provider enforces the security semantics below. Each customer implementation must demonstrate them with an isolated synthetic tenant before it can be enabled:

- Password-reset tokens must be unpredictable, purpose- and subject-bound, short-lived, single-use, stored only as a verifier/hash, and invalidated atomically on successful completion. A successful password reset must revoke existing customer sessions and refresh credentials (or advance a customer-side session/authentication version checked on every verification).
- Password-reset and email-verification request responses must not reveal whether an account or email exists. Tokens must be bound to the intended tenant, identity and operation; email-verification tokens must also be bound to the exact email/version being verified.
- MFA enrollment challenges must be short-lived, tenant/subject/method-bound and single-use. MFA must not become enabled until proof is verified. MFA disablement and recovery must require fresh step-up proof or an independently approved recovery procedure, and must invalidate affected sessions as appropriate.
- TOTP verification must enforce a bounded clock window and prevent replay of an already accepted time-step. Recovery codes must be high entropy, stored as verifiers, individually single-use and regenerated atomically.
- WebAuthn verification must validate the one-time challenge, origin, RP ID, ceremony type, credential ownership, signature, user-presence/user-verification policy and authenticator counter policy. The challenge must be bound to the intended subject and operation; a valid assertion for one enrollment/disable operation must not satisfy another.
- All recovery and MFA operations must be rate-limited by the customer provider as well as by the platform edge, with safe generic failures and no credential, token, TOTP seed, recovery code or WebAuthn response in logs or telemetry.
- Tests must cover expiry, wrong-tenant and wrong-subject use, wrong-purpose use, replay, concurrent redemption, session revocation after password reset, MFA disable step-up, and provider outage behavior. Use synthetic identities and synthetic secrets only.

The current generic conformance runner does not yet execute these account-security semantics against a real customer provider. They remain mandatory provider-qualification evidence, not a claim that a provider has already passed.

## Customer metadata and OAuth/OIDC state provider

The guarded CLI command is `npm run conformance:metadata` from `apps/identity-core`.

Required environment:
- `NODE_ENV=staging` or `test`;
- `IDENTITY_CUSTOMER_METADATA_STORE_MODULE` pointing to the trusted provider module;
- `IDENTITY_CUSTOMER_TENANT_ID` for the isolated synthetic tenant;
- `IDENTITY_CONFORMANCE_TEST_IDENTITY_ID` for a pre-provisioned synthetic identity;
- `IDENTITY_CONFORMANCE_TEST_CLIENT_ID` for a dedicated test application;
- `IDENTITY_ALLOW_CONFORMANCE_WRITES=true` to explicitly authorize test writes.

The module must export `createCustomerMetadataStore()` or a default factory. The CLI refuses production mode, requires a provider health check, and never prints provider exceptions or tenant/identity/client identifiers.

The current metadata conformance runner exercises consent round-trip, pending-consent identity binding/single-use/concurrency/expiry, authorization-code single-use/concurrency, token revocation, consent-revocation cascade, concurrent token-recording/revocation safety and tenant isolation. It hashes pending request and authorization-code handles before storage. Cleanup revokes the test consent and removes pending and unused authorization-code state; issued test-token records are left revoked and expire according to the provider's retention policy.

**Important limitation:** unit tests exercise the conformance runner against tenant-bound in-memory fixtures. A customer-owned provider must still be run through the CLI in its isolated test tenant. A single invocation cannot prove multi-process durability or provider restart behavior; repeat from separate processes/instances and retain that evidence.

Never run these commands against production. The explicit write flag is a safety guard, not a substitute for a dedicated test tenant and synthetic test application.


## Customer KMS/HSM signing-key provider

The signing-key conformance command is `npm run conformance:signing` from `apps/identity-core`. It is restricted to `NODE_ENV=staging` or `test` and requires all of the following:

- `IDENTITY_SIGNING_KEY_PROVIDER_MODULE` pointing to an absolute trusted provider module path;
- `IDENTITY_CONFORMANCE_TENANT_ID` set to a reserved `mdi-conformance-*` tenant;
- `IDENTITY_CONFORMANCE_SIGNING_KEY_NAMESPACE` set to exactly the same synthetic tenant identifier (the provider factory receives both values);
- `IDENTITY_ALLOW_CONFORMANCE_SIGNING=true`;
- `IDENTITY_ALLOW_CONFORMANCE_ROTATION=true`;
- a provider factory exported as `createSigningKeyProvider()` or the default export;
- a dedicated non-production KMS/HSM key namespace where signing and rotation are safe.

The runner checks the provider contract version, public-only Ed25519 key metadata, active-key publication, health, synthetic JWT signing/verification, signature tampering rejection, unknown-key rejection and rotation overlap. It verifies that the previous public key remains available for verification after rotation and that a new token uses the new active key. Reports contain test IDs and outcomes only.

Do not run this command against production keys or a production KMS/HSM namespace. Passing the local synthetic fixture proves the adapter contract and test harness; it does not qualify a vendor's KMS/HSM configuration, access policy, key custody, backup, region failover or compromise-recovery process.


### Contract 1.x migration note

Customer identity provider contract 2.0.0 is a breaking change from 1.x: both `authenticate()` and `verifySession()` must return the original, strict ISO-8601 `authTime`, and the adapter no longer synthesizes it. Existing 1.x provider modules must be updated and explicitly declare `contractVersion: '2.0.0'`; 1.x modules are rejected rather than silently treated as compatible. No production provider is currently selected or activated.


## Customer account-security conformance runner

The account-security conformance runner is exported from `apps/identity-core/src/customer-account-security-conformance.mjs`. It is an importable integration harness; it does not activate a provider or create a production integration. Run it only against a reserved `mdi-conformance-*` tenant, a `synthetic-*` or `conformance-*` identity, and a `.test` email address, with `allowTestWrites: true` explicitly set.

The harness requires synthetic reset, expired-reset, email-verification, TOTP enrollment, TOTP disable and expired-MFA-challenge and one-time recovery-code fixtures, including two distinct synthetic MFA login challenge tokens. Reset and verification tokens must be obtained from a dedicated synthetic mail sink. It also requires callbacks that verify pre-existing synthetic sessions are invalid after password reset and MFA disablement, and that a supplied synthetic recovery code is stored only as a one-way verifier. The runner exercises generic recovery response parity for known/unknown email addresses, tenant and purpose binding, expired-token rejection, concurrent single-use redemption, replay rejection, MFA challenge tenant/subject binding, challenge expiry, TOTP step-up replay, recovery-code verifier storage, cross-tenant rejection, concurrent one-time recovery-code consumption and session revocation. It records only check IDs and outcomes; fixture tokens, email addresses, tenant IDs, subject IDs and provider errors are never included in the report.

A successful fixture test proves the harness detects the defined contract behavior; it does not prove a customer-owned provider has passed. The provider must run the harness in its isolated non-production tenant and retain evidence. WebAuthn cryptographic origin/RP ID/signature/counter policy and recovery-code issuance/consumption still require separate provider-specific conformance evidence; the generic adapter does not claim to validate those cryptographic operations.


## Distributed account-security rate-limiter conformance

The guarded command is `npm run conformance:rate-limiter` from `apps/identity-core`. It must run against the actual isolated non-production rate-limiter provider, not the process-local test fixture.

Required environment:
- `NODE_ENV=staging` or `test`;
- `IDENTITY_CONFORMANCE_RATE_LIMITER_MODULE` pointing to a trusted module exporting `createAccountSecurityRateLimiter()` or a default factory;
- `IDENTITY_CONFORMANCE_TENANT_ID` set to a reserved `mdi-conformance-*` tenant identifier;
- `IDENTITY_CONFORMANCE_RATE_LIMIT_SUBJECT` set to a `synthetic-*` or `conformance-*` subject;
- `IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES=true` to explicitly authorize the synthetic counter writes.

The runner requires a health check that returns exactly `true`. It issues concurrent synthetic attempts for the `authentication_login` and `password_reset_request` policies and verifies the configured subject and IP thresholds are enforced atomically. It also verifies that unknown actions are rejected. The reports contain check IDs and outcomes only; the tenant, subject and TEST-NET IP addresses are never emitted.

The runner deliberately leaves only hashed rate-limit bucket counters in the selected customer-owned test authority until their configured expiry. The current PostgreSQL adapter expires counters after two policy windows. Run it only against a dedicated isolated non-production schema/tenant; do not use a production account or a shared live customer namespace. Repeat the command from separate processes or service instances against the same provider to collect multi-instance evidence.

A passing in-memory unit fixture proves the conformance harness behaves as intended. Only a successful run against the actual customer-owned distributed provider, combined with cross-instance and outage tests, qualifies the provider. The HTTP server must continue to fail closed with HTTP 503 when the configured rate limiter throws or is unavailable; HTTP tests cover that boundary.


## Guarded customer identity and account-security conformance commands

Two CLI entrypoints now make the previously importable provider conformance runners executable against isolated customer implementations:

- `npm run conformance:identity-provider`
- `npm run conformance:account-security`

Both commands are restricted to `NODE_ENV=staging` or `test`, require explicit write authorization, and print only redacted check reports. They must never be pointed at a production tenant.

### Identity provider CLI

Required environment:
- `IDENTITY_CONFORMANCE_PROVIDER_MODULE` — trusted module exporting `createCustomerIdentityProvider({ tenantId, env })` or a default factory;
- `IDENTITY_CONFORMANCE_TENANT_ID` — reserved `mdi-conformance-*` tenant;
- `IDENTITY_CONFORMANCE_EXPECTED_SUBJECT` — `synthetic-*` or `conformance-*` subject;
- `IDENTITY_CONFORMANCE_CREDENTIALS_FILE` — absolute path to a JSON file owned by the service user, mode 0400 or 0600, containing exactly `credentials` and `invalidCredentials` objects;
- `IDENTITY_ALLOW_CONFORMANCE_WRITES=true`.

The CLI loads the trusted provider module only after its mode and write-authorization gates pass. Credential fixture bytes are bounded and cleared after parsing; credential objects are cleared after the runner completes. Provider modules may expose `close()` for cleanup.

### Account-security CLI

Required environment:
- `IDENTITY_ACCOUNT_SECURITY_CONFORMANCE_MODULE` — trusted module exporting `createAccountSecurityConformanceFixture({ env })` or a default factory;
- `IDENTITY_CONFORMANCE_TENANT_ID` — reserved `mdi-conformance-*` tenant, which must match the fixture tenant;
- `IDENTITY_ALLOW_ACCOUNT_SECURITY_CONFORMANCE_WRITES=true`.

The fixture factory returns the provider, synthetic subject/email identifiers, synthetic recovery/MFA token fixtures and the four observation callbacks required by the account-security runner. The module is trusted deployment code; it must source test tokens from a dedicated synthetic mail sink and must not use production identities, credentials, MFA secrets or sessions. The CLI clears fixture token objects after execution and invokes an optional fixture `close()`.

These commands make the provider tests runnable; they do not mean any customer provider has passed. Retain the redacted reports and separately verify restart durability, cross-instance concurrency, recovery, revocation and provider-outage behavior against the actual selected implementation.


## Latest CLI safety hardening — 2026-12-06

The metadata/OAuth and signing conformance commands now validate all safety gates before importing the customer-supplied provider module.

For metadata conformance, the CLI requires an absolute trusted module path, staging/test mode, explicit write authorization, a reserved `mdi-conformance-*` tenant, an identity ID whose encoded tenant matches that tenant and whose subject is synthetic, and a dedicated `mdi_app_conformance_*` client ID. An optional provider `close()` is called after the run.

For signing conformance, the CLI requires staging/test mode, explicit signing and rotation authorization, an absolute trusted module path, a reserved synthetic tenant, and a key namespace exactly matching that tenant. The factory receives `{ tenantId, keyNamespace, env }`; an optional provider `close()` is called after the run. Never point the namespace at production keys.

The new CLI tests verify production refusal, missing authorization and invalid/mismatched tenant or namespace are rejected before provider module code is imported. These are guard tests, not evidence that an actual customer metadata or KMS/HSM provider has passed conformance.


The guarded CLI requires an absolute trusted module path and validates the reserved tenant and synthetic subject before importing the provider module. It creates two distinct limiter clients from the same factory and alternates concurrent requests across them. Both clients must pass health checks and observe the same atomic subject/IP counters. Two independent in-memory stores fail this cross-client test. The CLI closes both clients when supported. This improves independent-client qualification but is not a substitute for running separate OS processes/instances against the real shared authority and retaining restart/failover evidence.


## WebAuthn provider qualification

Run `npm run conformance:webauthn` only in an isolated staging/test tenant. The command requires:
- `NODE_ENV=staging|test`;
- `IDENTITY_ALLOW_WEBAUTHN_CONFORMANCE_WRITES=true`;
- an absolute trusted `IDENTITY_WEBAUTHN_CONFORMANCE_MODULE`;
- `IDENTITY_CONFORMANCE_TENANT_ID` matching the reserved `mdi-conformance-*` pattern;
- `IDENTITY_CONFORMANCE_WEBAUTHN_SUBJECT` matching a synthetic subject;
- a fixture factory named `createCustomerWebAuthnConformanceFixture({tenantId, expectedSubject, env})` (or default export) returning the same tenant/subject, provider, positive registration/assertion vectors, at least four negative registration vectors, at least five negative assertion vectors, an expired challenge ID, and a callback confirming sessions are invalid after disablement.

The runner exercises the same customer account-security adapter used by the HTTP service. It checks challenge creation and expiry, tenant/subject binding, concurrent single-use registration and disablement, replay rejection and session revocation. Negative vectors must be syntactically valid WebAuthn credentials signed/constructed for the synthetic RP but invalid in one security dimension (for example origin, challenge, RP ID hash, attestation policy, signature, user-verification requirement or authenticator counter). The customer provider is responsible for full WebAuthn cryptographic verification and policy enforcement; the adapter's structural input validation is not cryptographic verification.

The harness emits only check IDs and random run IDs. Fixture material is best-effort cleared and the fixture's `close()` is called when present. Passing synthetic fixtures does not qualify the real provider until the command is run against the selected customer implementation and reviewed. It also does not replace independent WebAuthn protocol/security review.


The rate-limiter CLI now starts two separate Node.js worker processes, each independently importing and initializing the configured provider module. It runs atomic subject/IP concurrency tests across those processes, then seeds a synthetic subject counter, closes one worker, starts a replacement process and verifies the replacement observes the pre-restart counter. This provides cross-process and process-restart conformance evidence against the same configured authority. It still does not simulate host loss, multi-region failover, provider data loss, network partitions or real infrastructure recovery; those require an isolated customer staging deployment and an approved exercise.


The customer identity adapter now supports a provider-issued MFA challenge from `authenticate()` and routes completion through the account-security provider's `completeMfaLogin` capability. The HTTP login endpoint returns a challenge without issuing a session cookie; the MFA endpoint accepts `method: "webauthn"` plus the credential response, and only issues the customer session after the provider validates the ceremony. The customer provider must return a bounded challenge lifetime and a session bound to an active identity. The adapter rejects malformed/expired sessions and revokes an issued session if the identity is no longer active.

The WebAuthn conformance command also checks registration and disable ceremonies. Provider-side cryptographic verification remains authoritative: it must validate challenge, origin, RP ID hash, ceremony type, attestation/signature, user presence/verification, credential ownership and authenticator counter/replay policy. Syntactically valid negative vectors must be supplied by the customer fixture. Do not treat the adapter's shape validation or synthetic mock-provider CI as proof of real cryptographic qualification.


## Delegated account deletion and recovery

The delegated adapter is `apps/identity-core/src/customer-account-deletion.mjs`. The customer identity provider owns:
- `requestAccountDeletion(subject, {requestId}, {tenantId})`: enforce ownership-transfer blockers, move the account to `pending_deletion`, revoke sessions/refresh credentials and consent/grants as required, and return a fixed 30-day requested/scheduled timestamp pair;
- `verifyCurrentMfa(subject, {method, proof}, {tenantId})`: enforce current, unused step-up proof for an authenticated deletion request; return explicit `{required, verified}` semantics (no configured MFA must return `required:false, verified:true`);
- `cancelPendingDeletion({email, password, mfaMethod, mfaProof, requestId}, {tenantId})`: atomically verify credentials and MFA, cancel only within the 30-day window, restore active status, preserve all prior revocations, and issue a fresh customer-owned session;
- `getIdentity` and `revokeSession` for validating and cleaning up the new session.

The HTTP API accepts TOTP or WebAuthn step-up proofs with a 64 KiB bounded request body. The adapter verifies the tenant-bound identity reference, exact 30-day interval, session token/timestamps, recent authentication time and active identity; it revokes a newly issued session if the provider returns malformed or inactive identity state. It never restores previously revoked sessions. The first-party PostgreSQL implementation remains separate.

These adapter checks do not prove the customer provider's ownership blockers, atomic transaction semantics, retention/deletion policy, session revocation or 30-day scheduling. Run the provider's integration tests against synthetic pending-deletion identities and retain evidence for: owned-resource blocking; active-to-pending transition; 30-day scheduling; revocation of sessions, refresh tokens and grants; cancellation before expiry; rejection after expiry; concurrent cancellation; no resurrection of old sessions; and fresh-session issuance after password+MFA recovery. Production provider qualification remains open.
