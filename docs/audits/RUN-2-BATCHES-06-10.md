# Audit Run 2 — Batches 06–10

**Status:** Audit and verification complete on the isolated audit branch. Integration is still pending; this is not a merge or deployment approval.
**Audit branch:** `feature/audit-run-2-batches-06-10`
**Verified head:** `b2bcac0411e22cf90056c9b8e26f6fd37932d25b`
**Base:** Batch 15 current head `a85945bdad58a7975dd2910fad0bbfcaf9116efa`
**Scope:** 06 OpenID Connect, 07 Federation, 08 Customer-Owned Infrastructure, 09 Signing Keys/Cryptography, 10 API & HTTP Security.

## Batch status

| Batch | Area | Result |
|---|---|---|
| 06 | OpenID Connect | Reviewed; confirmed defects fixed; regression and PostgreSQL integration tests passed |
| 07 | Federation | Reviewed; audience-validation and resource-registration defects fixed; regression tests passed |
| 08 | Customer-Owned Infrastructure | Reviewed; no additional confirmed defect in the reviewed adapters/conformance paths |
| 09 | Signing Keys & Cryptography | Reviewed; no additional confirmed defect in the reviewed key-store, JWKS, signing and rotation paths |
| 10 | API & HTTP Security | Reviewed; federation error mapping fixed; regression tests passed |

## Confirmed findings and fixes

### Batch 06 — OpenID Connect
1. **Inactive identity at authorization-code exchange:** identity status is re-checked before access and ID tokens are issued. Suspended identities cannot complete an outstanding code exchange.
2. **Consent approval after identity/client deactivation:** approval re-checks both the identity and application status and rejects unavailable parties.
3. **Confidential-client authentication consumed a code on failure:** client lookup, active-state check and confidential-client authentication now occur before single-use code redemption. A failed secret check no longer burns the legitimate code.
4. **Wrong client or redirect URI could consume a code:** redemption now binds the expected client ID and exact redirect URI before marking the code used. Both in-memory and PostgreSQL stores enforce this. The customer OAuth-state provider contract was upgraded to **1.1.0** so external customer-owned stores must implement the stronger atomic binding semantics.

### Batch 07 — Federation
1. **Expected audience was optional during external validation:** validation now requires a canonical HTTPS audience and rejects mismatches.
2. **Revocation broke after audience became mandatory:** internal revocation verification uses a separate path that still validates the signed token, canonical token audience, issuer, token-use and expiry. External validation continues to require the caller's expected audience.
3. **Resource registration accepted non-canonical audiences in the PostgreSQL path:** canonical HTTPS origin validation now occurs at the federation service boundary, independent of the backing registry. The PostgreSQL integration fixture now uses a canonical origin.
4. **Federation HTTP errors surfaced as server errors:** `INVALID_TOKEN_TYPE` and `INVALID_TARGET` are mapped to HTTP 400, with regression coverage.

### Batches 08–09 — Customer-owned infrastructure and cryptography
- Reviewed customer identity-provider and metadata-store adapters, tenant isolation, lifecycle/session authority boundaries and conformance-write safeguards. No additional confirmed defect was found in the reviewed paths.
- Reviewed managed Ed25519 key-store validation, public-only JWK handling, JWKS publication, signature verification and rotation overlap. No additional confirmed defect was found in the reviewed paths.

### Batch 10 — API and HTTP security
- Reviewed HTTP runtime limits/timeouts, request parsing, cookie/bearer handling, OAuth/OIDC routes, error sanitization and authorization paths.
- The confirmed federation error-mapping defect is fixed and covered by HTTP regression tests.

## Exact-head verification

All results below correspond to the same verified branch head, `b2bcac0411e22cf90056c9b8e26f6fd37932d25b`.

- **Verification Platform CI: passed** — [run 46603457002](https://github.com/Iamgetty/metadusk-identity/actions/runs/46603457002)
  - Identity Core unit and PostgreSQL integration tests: **180 passed, 0 failed**
  - Service typecheck and tests: passed
  - SDK build and tests: passed
  - CLI tests: passed
  - Self-hosted container build and Compose validation: passed
  - Production-release gate verification: passed
- **Security scanning and SBOM: passed** — [run 46603457185](https://github.com/Iamgetty/metadusk-identity/actions/runs/46603457185)

## Integration guard

- No merge or deployment performed.
- No production provider activated.
- No customer/production database accessed.
- No trust anchors or production issuer keys changed.
- Run 1 remains a separate audit branch and must be reconciled with the Batch 15 base before integrating audit work.
