# Passport passive-authentication implementation decision

Status: implementation selection; production use is not approved.

## Decision

Use **PKIjs 4.0.1** with its required, explicitly pinned **asn1js 4.x peer dependency** as the candidate standards implementation for CMS SignedData and X.509 parsing, signature verification, and certification-path validation.

Reasons:
- PKIjs implements CMS (RFC 5652), X.509, certificate-path validation, CRLs and OCSP, and delegates cryptographic operations to WebCrypto rather than shipping a separate cryptographic primitive implementation.
- PKIjs 4.x is ESM and supports Node.js `^20.19.0 || >=22.12.0`; this service already requires Node.js >=24 and uses TypeScript NodeNext/ESM.
- Its `SignedData.verify` API exposes signer selection, trusted certificates, chain checking, and a verification date. Its certificate-chain validation API exposes trusted certificates, a validation date, CRLs, and OCSP responses.
- PKIjs 4.0.1 is BSD-3-Clause. The package declares `asn1js` as a peer dependency; the service must use one compatible shared copy.

This is a library selection for a controlled implementation, not a claim that PKIjs alone provides a complete ICAO passive-authentication policy.

## Required implementation boundaries

1. Parse EF.SOD as bounded DER CMS ContentInfo and require the SignedData content type. Reject trailing bytes, malformed/non-canonical DER, unsupported content types, excessive nesting/element counts, excessive certificate counts, and unexpected signer cardinality.
2. Parse the LDS Security Object from the encapsulated content and validate its ASN.1 structure, supported version, digest AlgorithmIdentifier parameters, and unique DG number/hash entries. Do not re-encode signed bytes before signature verification.
3. Verify the CMS signer signature over the exact CMS-defined signed content/attributes using PKIjs and Node's WebCrypto implementation. Enforce an explicit algorithm allowlist and parameter rules; do not silently downgrade or accept unknown algorithms.
4. Build the signer path only to an explicitly provisioned, independently trusted CSCA anchor. Never trust a certificate merely because it is embedded in EF.SOD. Require path validation at the policy-selected validation time and apply explicit certificate constraints, key usage, basic constraints, document-signer profile and country/document-type policy.
5. Define revocation behavior explicitly. A missing CRL/OCSP status must not be silently treated as good. Until a qualified revocation policy and source are in place, the result must be inconclusive rather than verified.
6. Hash each supplied raw EF.DG byte sequence with the algorithm declared by the authenticated LDS Security Object and compare it to the corresponding DG hash using constant-time comparison. Reject duplicate/malformed entries and unknown algorithms.
7. Parse DG1 and compare the chip MRZ with independently extracted MRZ/document evidence. Structural DG1 parsing alone is not an authenticity check.
8. Keep CSCA trust anchors in a versioned, signed and access-controlled trust-store release process with provenance, effective dates, rollover, rollback protection and audit metadata. No trust-on-first-use, network-fetched trust anchors, or implicit operating-system root store.
9. Enforce bounded CPU, memory, certificate/path depth, ASN.1 node counts and execution time. Keep chip bytes and parsed identity material transient, out of logs, traces, analytics, crash reports and persistence.
10. Keep the existing production 503 gate and fail-closed behavior until independent qualification, representative test vectors, trust-store operations and security review are complete.

## Implementation progress

The first isolated integrity component is now implemented in `src/passport-lds-security-object.ts` with synthetic tests in `test/passport-lds-security-object.test.mjs`.

It:
- Parses a bounded LDS Security Object DER structure, validates supported versions, AlgorithmIdentifier parameters, DG number ranges, duplicate entries and digest lengths.
- Supports SHA-256, SHA-384 and SHA-512. SHA-1 and unknown algorithms return an unavailable/inconclusive assessment until a separate legacy policy is approved.
- Hashes the supplied raw EF.DG bytes and compares digests with constant-time comparison.
- Verifies each supplied raw EF.DG against its corresponding authenticated LDS hash. The consuming app may upload a selected subset (DG1 remains mandatory at the request boundary); omitted groups are not asserted as verified. Duplicate inputs are rejected, unlisted supplied groups and altered bytes fail.
- Returns only a normalized status and reason code; it does not return parsed identity data.

**Critical limitation:** this helper accepts LDS Security Object bytes only after a separate CMS/SOD signature and signer-trust verification has authenticated them. It does not parse EF.SOD, verify CMS signatures, build a CSCA chain, assess revocation, or compare DG1 with independently extracted document evidence. It is not wired into the production verification route. Never treat its result as passport authenticity by itself.

### DG1 versus independent document MRZ consistency

A separate comparison helper is implemented in `src/passport-dg1-consistency.ts`, with synthetic cases in `test/passport-dg1-consistency.test.mjs`.

It parses raw chip DG1 through the existing ICAO DG1/TD3 parser, requires valid MRZ check digits and calendar fields on both sides, and compares the normalized MRZ fields against independently extracted document-image MRZ data. The comparison returns only a normalized assessment code; it does not return names, document numbers or other MRZ fields. Temporary comparison buffers are cleared in a `finally` block.

Expiry is deliberately not treated as an authenticity mismatch; expiry belongs to a separate document-validity policy. Missing/invalid independent MRZ evidence is unavailable, malformed chip MRZ is failed, and a field mismatch is failed.

**Critical limitation:** this helper is not yet composed into the authenticity stage. The independent MRZ input must come from the document-image extraction path, not from the chip data itself. It does not replace image authenticity, document classification, or other identity checks.

### Isolated EF.SOD CMS signature verifier

A second isolated component is implemented in `src/passport-sod-cms.ts`, with synthetic CMS fixtures in `test/passport-sod-cms.test.mjs`.

It:
- Applies a 2 MiB input cap and bounded definite-length DER framing checks (maximum depth 32 and 20,000 ASN.1 nodes); rejects indefinite lengths, non-minimal length encodings, truncation and trailing bytes.
- Requires CMS `ContentInfo/SignedData`, ICAO LDS Security Object eContent OID `2.23.136.1.1.1`, exactly one signer, and bounded embedded certificate/CRL/OCSP set sizes.
- Enforces matching CMS and signer digest declarations, SHA-256/SHA-384/SHA-512 only, and an explicit RSA PKCS#1 v1.5 / ECDSA signature OID allowlist with algorithm-parameter checks.
- Uses PKIjs to verify the CMS signature over the CMS-defined signed content/attributes and returns the authenticated eContent bytes plus the signer certificate.
- Returns only normalized failure/unavailable reason codes for rejected input; it does not expose parser exceptions.

**Critical limitation:** signature verification is intentionally performed with chain checking disabled. The embedded signer certificate is not trusted merely because it appears in EF.SOD. This component does not validate the certificate path to an independently provisioned CSCA trust anchor, enforce the complete document-signer certificate profile, assess CRL/OCSP revocation, compare DG1 to independently extracted MRZ evidence, or establish chip authenticity. It is not connected to the production stage. A valid CMS signature alone must never produce a verified passport decision.

The synthetic tests use generated test keys/certificates only; they are not real passport test vectors and do not qualify the implementation for production.

### Explicit CSCA path assessment (not a final trust decision)

A separate path-assessment component is implemented in `src/passport-signer-chain.ts`, with synthetic certificate-chain tests in `test/passport-signer-chain.test.mjs`.

It:
- Requires an explicit, non-empty CSCA trust-anchor set; no OS roots, network fetching or trust-on-first-use.
- Bounds the trust-anchor set to 256 certificates, 1 MiB per certificate and 8 MiB total; requires each supplied anchor to parse and pass PKIjs CA-flag checking.
- Uses the verified signer certificate and bounded certificates embedded in EF.SOD as path-building candidates only. Only the separately supplied CSCA set is passed as trusted.
- Validates the certification path at an explicit caller-supplied date.
- Applies the conservative core Document Signer profile helper after path validation.
- Accepts independently obtained CRLs (maximum 32, 2 MiB each and 8 MiB total) and performs a second PKIjs chain validation with missing revocation treated as failure.
- Returns `failed` with `DOCUMENT_SIGNER_REVOKED` when PKIjs reports a revoked certificate; missing, malformed, stale, incomplete or otherwise unacceptable CRL evidence remains unavailable/inconclusive.
- Returns `passed` only when the explicit CSCA path, core DSC profile and CRL coverage all pass. The result fields separately report path, profile and revocation status.

**Critical limitation:** this is a combined core path/profile/CRL assessment, not the complete production trust policy. OCSP is still an isolated helper and is not composed into this result. Full Doc 9303 profile and country/document-type rules, CRL/OCSP source qualification and conflict policy, CSCA trust-store provenance, and production-stage wiring remain outstanding. A pass from this component alone cannot authorize passport verification.

### Document Signer certificate profile core checks

A separate conservative profile helper is implemented in `src/passport-document-signer-profile.ts`, with synthetic profile fixtures in `test/passport-document-signer-profile.test.mjs`.

It checks a bounded core of the ICAO eMRTD Document Signer profile:
- Exactly one critical Key Usage extension with `digitalSignature` asserted and CA-signing/CRL-signing bits not asserted.
- No Basic Constraints or Extended Key Usage extension on the Document Signer certificate.
- Exactly one two-letter uppercase country attribute in both issuer and subject, with the country values matching.
- Duplicate extensions and missing/unparseable country identity fail closed or return unavailable.

**Critical limitation:** this is a core profile subset, not complete Doc 9303 or issuing-country policy validation. It does not yet validate every mandatory/forbidden extension, name encoding, signature/key algorithm strength, private-key usage period, country-specific policy, or the current normative appendix/supplements. The ICAO PKI guidance distinguishes CSCA and Document Signer profiles and specifies key usage and end-entity constraints; production policy must be checked against the current normative Doc 9303 edition and applicable country rules. This helper is now composed into the signer-chain assessment, but the complete authenticity stage remains unwired. [ICAO PKI guidance](https://www.icao.int/Security/FAL/PKD/Documents/PKDTechnicalDocuments/GuidanceDocument-PKIforMachineReadableTravelDocuments.pdf)

### Isolated OCSP response assessment

An isolated OCSP helper is implemented in `src/passport-ocsp.ts`, with synthetic signed response cases in `test/passport-ocsp.test.mjs`.

It:
- Caps the OCSP response at 1 MiB and embedded responder certificates at 16; requires a successful OCSPResponse containing BasicOCSPResponse and exactly one SingleResponse.
- Uses PKIjs to verify the BasicOCSPResponse signature, responder certificate path and responder authorization against the separately authenticated issuer certificate. It does not trust a responder merely because it is embedded in the response.
- Checks the SingleResponse CertID against the exact target certificate and issuer after authenticating the response.
- Requires producedAt/thisUpdate to be within a five-minute clock-skew allowance, thisUpdate to be no more than 24 hours old, and nextUpdate to be present and later than the validation time.
- Returns passed only for an authenticated, fresh `good` status; `revoked` returns failed; unknown, unmatched, stale, malformed or unauthenticated responses remain unavailable.

**Critical limitation:** the helper accepts an already obtained response; it does not fetch OCSP data from AIA URLs, qualify responder endpoints, manage nonce policy, or establish source provenance. It currently requires one SingleResponse and a strict nextUpdate freshness window. It is not yet composed with the signer-chain decision. CRL/OCSP conflict resolution, fallback policy and trust-store operations remain to be specified. PKIjs documents that status extraction must follow successful response authentication, and its BasicOCSPResponse verification checks responder signature, chain and authorization. [PKIjs OCSPResponse API](https://pkijs.org/docs/api/classes/OCSPResponse/) [PKIjs BasicOCSPResponse API](https://pkijs.org/docs/api/classes/BasicOCSPResponse/)

### First-party authenticity composition (dependency-gated)

A composition layer is now implemented in `src/passport-authenticity-verifier.ts`, with fail-closed boundary tests in `test/passport-authenticity-verifier.test.mjs`.

It composes the isolated helpers in this order:
1. Decode canonical Base64 evidence and verify the EF.SOD CMS signature.
2. Request independently validated CSCA trust material and CRLs from a mandatory injected trust-material provider.
3. Assess the signer certification path, core Document Signer profile and CRL coverage.
4. Verify every supplied raw EF.DG against the authenticated LDS Security Object hashes.
5. Compare DG1 MRZ with a separately extracted document-image MRZ from a mandatory injected extractor.
6. Return only the four normalized assessments expected by the existing fail-closed authenticity-stage contract.

The trust-material provider contract explicitly requires a signature-validated, currently effective trust-store release. The document-MRZ extractor contract explicitly requires independent document-image evidence; it must not read the comparison MRZ from the chip bundle. No default or permissive implementation is supplied for either dependency. Invalid/unavailable SOD evidence prevents trust-store and OCR calls. Owned SOD, DG and authenticated LDS content buffers are cleared in `finally`.

**Critical limitation:** this composition layer is not yet registered in the production verification pipeline. The repository still needs a qualified signed CSCA trust-store implementation/release process and an independently qualified document-image MRZ extraction adapter. OCSP remains isolated and is not combined with CRL policy. The new verifier does not make the production stage available, change the HTTP 503 gate, or authorize persistence. Its tests use invalid/synthetic boundary inputs and do not constitute end-to-end real-passport qualification.

## Qualification gates before connecting a production stage

- Positive and negative vectors covering CMS SignedData, signed attributes, signer identifier forms, DER edge cases, supported signature/digest algorithms, and real EF.SOD structures.
- Altered SOD/signature, altered DG bytes, missing DG, duplicate DG, incorrect hash, wrong signer, untrusted CSCA, expired/not-yet-valid certificates, invalid certificate constraints, unsupported algorithms, malformed DER, and resource-exhaustion tests.
- Trust-store provenance and update/rollback tests; revocation policy tests.
- Explicitly sourced/licensed public test vectors and synthetic private-key fixtures. Never use real passport data in tests.
- CI typecheck, complete tests, npm audit, secret scanning and SBOM on the exact PR head.
- Independent cryptographic and operational review.

## Scope and non-goals

- MCS Security remains a first-party, headless verification service. This choice does not introduce an identity vendor or external verification provider.
- The consuming application continues to perform NFC BAC/PACE locally and sends raw EF.SOD/EF.DG files only. BAC/PACE keys, CAN, PIN and session keys must never reach this service.
- This record does not add or enable a production cryptographic verifier, provision CSCA trust, change deployment settings, or relax the production 503 gate.
- Passive authentication authenticates the SOD and the supplied data groups against the issuing PKI; it does not by itself prove that a chip is uncloned or replace physical/document and face checks.
