# Audit Runs 1–2 Reconciliation — Batches 01–10

**Integration branch:** `integration/audit-runs-1-2`
**CI branch:** `feature/audit-runs-1-2-reconciled`
**Reconciled code head:** `7b51a933d949f862822c4f3e9ce3b20dca8fc21a`
**Base:** `feature/production-hardening-batch-15` at `a85945bdad58a7975dd2910fad0bbfcaf9116efa`
**Review:** [Draft PR #22](https://github.com/Iamgetty/metadusk-identity/pull/22)

## Reconciliation method

Run 1 was audited against an older Batch 15 snapshot (`0e04edbb91d27cbb56a9c0b786ba14b4055bd13b`). The current Batch 15 branch had advanced by 22 commits after that snapshot. Run 1 was therefore not merged wholesale.

Run 2 was based on the current Batch 15 head. A new integration branch was created from the verified Run 2 head, then Run 1's confirmed fixes were ported selectively. Run 2 OIDC, federation, customer-provider contract and PostgreSQL fixture changes were preserved.

## Run 1 fixes ported

- Login and identity-registration rate limiting before password verification or password hashing.
- In-memory identity suspension/closure revokes sessions and OIDC pending consent, unused authorization codes, consent grants and active access tokens.
- Consent revocation invalidates outstanding in-memory pending consent and authorization codes.
- PostgreSQL identity lifecycle revokes consent grants; renewed consent replaces previously revoked scopes instead of merging them back.
- TOTP enrollment accepts only `otpauth://totp/` provisioning URIs.
- Human and service authorization decisions fail closed for inactive organisations.
- Synchronous OAuth validation rejects tokens issued by revoked applications.

## Run 2 fixes retained

- OIDC identity/client active-state checks and confidential-client authentication ordering.
- Authorization-code redemption bound to expected client ID and exact redirect URI in memory and PostgreSQL.
- Customer OAuth-state provider contract v1.1.0 and conformance tests for atomic client/redirect binding.
- Federation audience validation, revocation path and canonical resource-audience validation.
- HTTP 400 mapping for invalid federation token types and targets.
- Customer-owned identity, metadata and signing-key conformance work.

## Regression coverage

- Login and registration rate-limit HTTP tests.
- TOTP/HOTP validation test.
- Identity suspension/session invalidation test.
- Inactive-organisation authorization test.
- Revoked OAuth client token validation test.
- OIDC consent revocation and identity-suspension tests.
- PostgreSQL consent revocation and scope-reset-on-re-consent assertions.
- Existing Run 2 OIDC, federation, OAuth HTTP and customer metadata conformance tests retained.

## Safety boundary

This reconciliation is code and synthetic-test work only. No merge, deployment, production provider activation, customer/production database access or trust-anchor change has been performed.
