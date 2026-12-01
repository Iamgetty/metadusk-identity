# Customer-provider conformance execution

This guide covers the initial Batch 15 conformance harness. It is designed for synthetic test tenants only and does not authorize testing production customer accounts.

## Customer identity provider

The identity conformance runner is exported from `apps/identity-core/src/customer-identity-provider-conformance.mjs`. Invoke it from the customer's integration test harness after provisioning a reserved `mdi-conformance-*` tenant and a synthetic subject whose name starts with `synthetic-` or `conformance-`.

Pass:
- the loaded provider object declaring contract version `1.0.0`;
- the reserved conformance tenant ID;
- credentials for a dedicated synthetic identity;
- explicit invalid credentials for negative authentication testing;
- the expected synthetic subject;
- `allowTestWrites: true` only for that reserved tenant;
- `requireHealthCheck: true` when qualifying the self-hosted profile.

The runner checks provider contract version, credential success/failure semantics, health, session verification/revocation, invalid-session rejection, provider-side tenant isolation and a synthetic display-name update that it restores before returning. The report contains a run ID, contract version and test IDs/outcomes only; it excludes tenant IDs, subjects, profile data, credentials, session tokens and provider exception text.

The provider-side tenant-isolation test calls `getIdentity(subject, { tenantId: foreignTenant })` directly. This is intentional: testing only the Metadusk adapter's encoded identity IDs would not prove that the provider itself enforces tenant context.

## Customer identity session authentication time

The customer identity provider's `authenticate()` and `verifySession()` methods must return the original authentication timestamp as an ISO-8601 `authTime` value. It represents when the customer identity provider actually authenticated the user, remains stable for the lifetime of that session, and must not be later than the current time. The Metadusk adapter rejects missing, malformed or future values and never substitutes the current time during login or session verification. Customer providers must persist this timestamp with their own session record and return it unchanged from `verifySession()`.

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

- `IDENTITY_SIGNING_KEY_PROVIDER_MODULE` pointing to a trusted provider module;
- `IDENTITY_ALLOW_CONFORMANCE_SIGNING=true`;
- `IDENTITY_ALLOW_CONFORMANCE_ROTATION=true`;
- a provider factory exported as `createSigningKeyProvider()` or the default export;
- a dedicated non-production KMS/HSM key namespace where signing and rotation are safe.

The runner checks the provider contract version, public-only Ed25519 key metadata, active-key publication, health, synthetic JWT signing/verification, signature tampering rejection, unknown-key rejection and rotation overlap. It verifies that the previous public key remains available for verification after rotation and that a new token uses the new active key. Reports contain test IDs and outcomes only.

Do not run this command against production keys or a production KMS/HSM namespace. Passing the local synthetic fixture proves the adapter contract and test harness; it does not qualify a vendor's KMS/HSM configuration, access policy, key custody, backup, region failover or compromise-recovery process.
