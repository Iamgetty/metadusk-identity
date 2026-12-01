# Audit Run 2 — Batches 06–10

**Status:** In progress; confirmed OIDC lifecycle defects fixed, exact-head CI pending.
**Audit branch:** `feature/audit-run-2-batches-06-10`
**Base:** Batch 15 current head `a85945bdad58a7975dd2910fad0bbfcaf9116efa`
**Scope:** 06 OIDC, 07 Federation, 08 Customer-Owned Infrastructure, 09 Signing Keys/Cryptography, 10 API & HTTP Security.

## Batch progress
| Batch | Area | Status |
|---|---|---|
| 06 | OpenID Connect | In progress — confirmed defects fixed; tests pending |
| 07 | Federation | In progress — confirmed audience-validation defect fixed; tests pending |
| 08 | Customer-Owned Infrastructure | Source review in progress |
| 09 | Signing Keys & Cryptography | Source review in progress |
| 10 | API & HTTP Security | Source review in progress |

## Confirmed findings

3. **Federation token audience was optional during validation:** the validator could return a federated token as valid without the caller supplying an expected audience. This risks resource-server misuse of tokens intended for a different API. Validation now requires an explicit canonical HTTPS audience; existing call sites/tests updated and regression coverage added.

## Confirmed OIDC findings
1. **Identity deactivation race at authorization-code exchange:** exchange validated client status but did not re-check the subject identity's current active status before issuing access and ID tokens. Added active-identity check immediately before token issuance; regression test covers suspended identity.
2. **Consent approval race:** a pending consent request could be approved after the identity or client became inactive. Added rechecks at consent approval; regression tests cover inactive identity and revoked client.

These changes are on the audit branch, not integrated into production.

## CI
Verification platform CI and security/SBOM checks have been triggered for the current branch. Results are pending. Do not mark these fixes passed until the exact current commit finishes successfully.

## Integration guard
No production providers, customer databases, trust anchors or deployments were accessed. No merge or deployment performed.
