# Run 2 — Batch 07: Cryptography, signing keys and issuer trust

## Status

In progress. This candidate tightens the managed Ed25519 signing-key adapter and its conformance tests. It does not provision, rotate or access any customer KMS/HSM key, certificate authority, CSCA trust anchor, issuer secret or production signing service.

Candidate PR: pending creation; branch is stacked on Batch 06 PR #47.

## Finding B07-001 — Managed signing adapter trusted provider-returned signature shape without verifying the signature

**Severity:** High (token integrity / availability)

### Evidence
The managed adapter previously checked that the provider returned an 86-character base64url string, then assembled and returned a JWT. A faulty or compromised provider adapter could return a well-formed but cryptographically invalid signature. The service would issue a token it could not verify with the corresponding published key, and downstream relying parties would reject it. A malformed last base64url quantum could also be accepted by a shape-only check.

### Candidate remediation
- Decode the signature and require exactly 64 bytes.
- Require canonical base64url round-trip encoding.
- Verify the signature against the exact signing input and active public Ed25519 key before returning the JWT.
- Clear the temporary signature byte buffer in a finally block.
- Add regression tests for well-formed invalid signatures and non-canonical encodings.

The signing provider still holds the private key and performs signing; the application verifies only with the public key.

## Finding B07-002 — Managed signing-key adapter accepted ambiguous/unexpected public JWK metadata

**Severity:** Moderate (key identity and trust metadata integrity)

### Evidence
The adapter previously rejected known private asymmetric JWK members but did not reject symmetric k, unknown members such as key_ops, or a kid embedded in the JWK that conflicted with the provider record. It also checked the public-key coordinate with a length/pattern test without explicitly enforcing a canonical 32-byte Ed25519 encoding.

### Candidate remediation
- Accept only kty, crv, x, and the supported optional use, alg, kid members.
- Require OKP/Ed25519, canonical base64url, exactly 32 decoded bytes, use=sig and alg=EdDSA when present.
- If JWK kid is present, require it to equal the enclosing provider record key ID.
- Reconstruct a minimal public JWK before publication, ensuring provider metadata cannot smuggle additional properties into JWKS.
- Add regression tests for symmetric key material, unknown members, mismatched key IDs and malformed public coordinates.

## Existing controls reviewed

- Production startup remains explicitly gated in the identity-core entrypoint.
- Self-hosted staging preflight requires a trusted absolute signing-provider module path, file/directory ownership and write-permission checks, and health checks.
- Managed provider contract version is pinned to 1.0.0; private key material is never returned by the contract.
- The provider exposes only public JWK records and signs through an external KMS/HSM/remote signing operation.
- Rotation conformance requires explicit authorization for synthetic staging/test signing and key rotation, checks old/new verification overlap and redacts provider errors and key material from reports.
- PostgreSQL schema constrains stored signing JWKs to public Ed25519 metadata and rejects private/symmetric JWK fields. The database stores a provider key reference, not private key bytes.
- The in-memory Ed25519 implementation is a development/test fallback. The self-hosted profile requires an external managed signing-key provider.

## Trust and operational limitations

1. No customer KMS/HSM, remote signer, issuer or signing key has been provisioned or accessed.
2. No actual key rotation, signing operation, issuer JWKS publication or relying-party verification has been performed.
3. A provider's getPublicKeys() must return the active key and all previous keys that remain within their relying-party verification overlap window. Key retirement timing must be aligned with maximum token lifetime, clock skew and JWKS cache TTL.
4. Key backup, disaster recovery, dual control, key deletion, compromise response, audit trails and KMS/HSM IAM policy require customer/provider evidence and independent review.
5. CSCA trust-release validation has strong source-level checks for signatures, country scope, DER framing, certificate CA constraints, validity windows and sequence rollback. The trust-release signing key and durable anti-rollback high-water mark still require externally controlled provisioning and persistence. No real national trust anchor or document was used.
6. Do not place private keys, KMS credentials, PKCS#11 PINs or provider secrets in the repository, environment logs, conformance reports or the identity database.

## Verification status

Candidate code and regression tests are in this branch. Exact-head CI is pending. No local test execution is claimed.

## Decision

Batch 07 remains OPEN pending exact-head CI, independent cryptography review, provider contract acceptance, customer-controlled KMS/HSM evidence, rotation/overlap proof, issuer trust review and approved recovery/compromise procedures.

**Production remains NOT APPROVED.**


## Exact-head CI verification — 2026-12-01

Source/test head `839531ab37161647c1e05017add01e87932ec115` passed all seven jobs in both push workflow run `46693582843` and PR workflow run `46693599275`. The runs passed Identity Core/PostgreSQL tests, verification service typecheck/tests, SDK, CLI, self-hosted container/Compose validation, secret/dependency/SBOM checks and the production-release gate. The earlier candidate had one failing regression fixture: the mutated Ed25519 coordinate was still a canonical valid coordinate, so the test reached the active-key/published-key mismatch assertion. The fixture was corrected to use a guaranteed non-canonical final base64url quantum; the exact corrected head passed. The report update itself is documentation-only and needs its own CI. No local test execution is claimed.

PR #48 remains draft and unmerged. Independent cryptography review and actual customer KMS/HSM qualification remain outstanding. Production remains NOT APPROVED.
