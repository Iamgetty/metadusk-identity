# Provider capability and compatibility matrix

This matrix defines the adapter boundary for the delegated customer-owned identity architecture. Provider modules are trusted executable code and must be reviewed, root-controlled in self-hosted installations, and qualified in an isolated synthetic tenant before production use.

## Capability matrix

| Provider boundary | Contract version | Required operations | Optional capabilities | Authority and limits |
|---|---:|---|---|---|
| Customer identity provider | `2.0.0` | `authenticate`, `verifySession`, `revokeSession`, `getIdentity`, `updateProfile` | `healthCheck`; MFA challenge result from `authenticate` when the account-security provider implements `completeMfaLogin` | Customer owns credentials, password hashes, MFA/recovery secrets, sessions, account status and profile source of truth. |
| Customer metadata store | `1.1.0` | Applications, organisations, service identities and federation registry methods in `customer-metadata-store.mjs` | `healthCheck` outside strict self-hosted profile | Customer owns app/org/service/federation metadata and tenant isolation. No in-memory fallback in delegated mode. |
| Customer OAuth/OIDC state store | `1.1.0` (nested `oauthState` group) | Consent, pending state, authorization codes, issued-token records, token revocation and consent revocation methods | None | Customer owns durable protocol state, atomic single-use semantics, expiry, consent state and revocation persistence. |
| Managed signing-key provider | `1.0.0` | `getActiveKey`, `getPublicKeys`, `sign` | `rotate`, `healthCheck` outside strict self-hosted profile | Customer selects and controls KMS/HSM/remote signer. Private keys must never be returned or persisted by Metadusk Identity. Qualify an isolated provider with `npm run conformance:signing`; never run test rotation against production keys. |
| Account-security provider | Current delegated account-security method contract | Password reset, email verification, session listing/revocation, `completeMfaLogin`, `verifyCurrentMfa`, MFA TOTP/WebAuthn enrollment/disable and recovery-code consumption | Provider-specific delivery, anti-abuse and risk signals | Customer executes credential/recovery operations, verifies TOTP/WebAuthn ceremonies, issues the customer-owned session only after MFA succeeds, and returns recovery codes once while storing only verifiers. Metadusk stores no recovery secrets. |
| Distributed rate limiter | Callback contract from Batch 11 | Atomic allow/deny decision for each supported account-security action | Provider health check | Production enforcement must be shared/distributed or at an approved edge; process-local rate limiting is not accepted. |
| Customer account-lifecycle provider | Delegated lifecycle contract | `requestAccountDeletion`, `cancelPendingDeletion`, `getIdentity`, `revokeSession` | None for the deletion/recovery paths | Customer owns the 30-day deletion state, ownership blockers, credential/session revocation, retention/finalization and atomic password+MFA recovery. The adapter never restores old sessions. |
| PostgreSQL adapter | Optional development/test adapter | Migration and persistence interfaces when explicitly selected | None | Not required for delegated customer-provider mode; never a Metadusk-owned customer credential database. |

## Health-check policy

- In general runtime integrations, health checks are optional capabilities and readiness checks fail closed whenever a configured check returns anything other than exactly `true`.
- The self-hosted systemd and container profiles set `IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK=true`. They require the customer identity provider, customer metadata store, managed signing-key provider and distributed rate limiter to expose `healthCheck()`; startup fails when any is missing.
- Liveness checks only process/HTTP responsiveness. Readiness checks dependency availability. Do not treat liveness as dependency health.

## Compatibility policy

- Provider modules must declare the exact contract version required by the runtime. Missing or mismatched versions are rejected; no compatibility is inferred from method names alone.
- Major version changes are breaking and require a migration guide plus an explicit compatibility window.
- Minor version changes may add optional capabilities or fields only; existing required method semantics must remain compatible.
- Patch changes may fix implementation defects without changing method signatures or semantics.
- The runtime does not silently adapt an unsupported provider version, downgrade a contract, or fall back to process-local state.
- Provider upgrades must pass the conformance suite in an isolated synthetic tenant before the new module is deployed.
- Contract version bumps require updating this matrix, provider examples, conformance fixtures, SDK/CLI integration tests and the release evidence report.

## Unsupported production configurations

- Metadusk-owned customer credential or recovery-secret vaults.
- Process-local identity/session/OAuth state as a production persistence substitute.
- Production signing with an ephemeral in-memory key store.
- Automatic cross-tenant trust, wildcard audience grants or implicit federation allow-lists.
- Production activation with an unqualified customer provider, signing provider, distributed rate limiter or unverified recovery process.
- Enabling production mode solely because CI is green.

## Evidence expected from a customer integration

- Provider contract versions and capability report.
- Isolated tenant conformance report with test IDs and pass/fail outcomes.
- Tenant-isolation and multi-instance concurrency evidence.
- KMS/HSM key custody, rotation and compromise-recovery evidence.
- Backup/restore and revocation-state recovery evidence.
- Monitoring, alerting and incident-response ownership.
- Independent security assessment scope, findings and retest evidence.
