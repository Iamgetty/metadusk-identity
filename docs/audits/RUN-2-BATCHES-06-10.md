# Audit Run 2 — Batches 06–10

**Status:** In progress; OIDC and federation defects patched; exact-head CI pending after corrective test updates.
**Audit branch:** `feature/audit-run-2-batches-06-10`
**Base:** Batch 15 current head `a85945bdad58a7975dd2910fad0bbfcaf9116efa`
**Scope:** 06 OIDC, 07 Federation, 08 Customer-Owned Infrastructure, 09 Signing Keys/Cryptography, 10 API & HTTP Security.

## Batch progress
| Batch | Area | Status |
|---|---|---|
| 06 | OpenID Connect | In progress — confirmed defects fixed; tests pending |
| 07 | Federation | In progress — confirmed audience-validation defect fixed; tests pending |
| 08 | Customer-Owned Infrastructure | Reviewed — no confirmed defect found in reviewed paths; CI pending |
| 09 | Signing Keys & Cryptography | Reviewed — no confirmed defect found in reviewed paths; CI pending |
| 10 | API & HTTP Security | Reviewed — federation HTTP error mapping fixed; CI pending |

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

## Additional findings and corrective work (Dec 1)
4. **Federated-token revocation was broken after audience became mandatory:** both synchronous and durable revocation paths called the verifier without an expected audience, so tokens could not be revoked. The verifier now has an internal revocation-only mode that still validates the signed token, canonical token audience, issuer, token-use, and expiry, while external validation still requires an explicit audience. Both revocation paths updated.
5. **CI exposed outdated integration test expectations:** the PostgreSQL OIDC integration passed a client secret when exchanging a code for a public client, which is now correctly rejected. Removed that secret from the public-client exchange fixture. Federation validation tests now pass the explicit expected audience.


6. **Public OIDC client integration fixture:** the PostgreSQL durability test was incorrectly changed to send a client secret on a public-client code exchange. Both public-client exchanges now omit the secret; confidential-client authentication remains covered by the dedicated client-credentials and federation assertions.

7. **Confidential OIDC authorization-code exchange rejected valid client secrets:** the public-client secret rejection was attached as an `else if` to the identity-active check, so it ran for every active identity—including confidential clients that had just authenticated successfully. Scoped the rejection to `app.type === 'public'`; the PostgreSQL integration fixture's confidential-client exchange now exercises this path. Exact-head CI is pending.

8. **Follow-up diagnosis of the confidential-client fixture:** the PostgreSQL test's application is explicitly created as `type: 'confidential'`; the prior fixture edit incorrectly removed its rotated client secret while treating it as a public client. Restored `rotated.clientSecret` for both the initial code exchange and the single-use/replay exchange. The OIDC implementation now correctly requires authentication for confidential clients and rejects secrets only for public clients. Re-running CI on the corrected fixture.

9. **Durable OAuth/federation integration fixtures omitted confidential-client credentials:** after the OIDC exchange fixture was corrected, CI advanced and exposed two more calls in the same PostgreSQL integration scenario that invoked `issueClientCredentials()` and `ProductFederationService.exchange()` without the rotated secret. Restored `rotated.clientSecret` to both calls. These are confidential-client flows by construction; no production code change was needed. Re-running exact-head CI.

10. **Federation HTTP errors were incorrectly surfaced as server failures:** the token-exchange route's error mapper omitted `INVALID_TOKEN_TYPE` and `INVALID_TARGET`, causing unsupported token types and untrusted target resources to return HTTP 500 instead of client errors. Added explicit HTTP 400 mappings and an OAuth HTTP regression test covering both cases.

## Batches 08–10 review notes
- **08 Customer-owned infrastructure:** reviewed identity-provider and metadata-store adapters plus both conformance suites. Tenant context is immutable and delegated, credential/session authority stays customer-owned, public identity claims are allow-listed, and conformance writes require explicit isolated synthetic fixtures. No additional confirmed defect found in the reviewed paths.
- **09 Signing keys & cryptography:** reviewed managed Ed25519 provider adapter, JWKS publication, signing/verification and rotation conformance. Public-only JWK enforcement, active/published key matching, signature verification and rotation overlap checks are present. No additional confirmed defect found in the reviewed paths.
- **10 API & HTTP security:** reviewed runtime timeout/limits, body parsing, cookie/bearer handling, OAuth/OIDC endpoints, error sanitization and authorization routes. The federation error mapping defect above is fixed with regression coverage; review remains open pending final verification.

## Latest verification snapshot
- Latest branch head: `1a7cd4f5fb2ff3e6f16ba01345d210187354dbd5`.
- Security scanning/SBOM: **passed** on this exact head — [run 46601740792](https://github.com/Iamgetty/metadusk-identity/actions/runs/46601740792).
- Verification platform CI: queued/pending with no jobs reported yet — [run 46601740778](https://github.com/Iamgetty/metadusk-identity/actions/runs/46601740778). Do not mark the audit run complete until this run finishes successfully.
- No merge, production provider activation, customer database access, trust-anchor changes or deployment performed.
