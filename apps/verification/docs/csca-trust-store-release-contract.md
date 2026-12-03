# Governed CSCA trust-store release contract

Status: design and implementation contract; production trust-store release is not approved.

## Purpose and trust boundary

Passport signer-chain assessment accepts a separately supplied CSCA certificate byte set. Production must not accept caller-provided anchors, EF.SOD-embedded certificates as trust anchors, OS root stores, trust-on-first-use, or unvalidated network downloads.

A CSCA trust release is a signed, immutable artifact produced by an authorized trust-store maintainer process. The verification service is configured with the trust-store signing public key (or keys) through a separately controlled deployment mechanism. That key is not embedded in the release artifact itself.

## Release envelope (proposed)

- format: fixed identifier, metadusk-csca-trust-release-v1
- releaseId: unique immutable release identifier
- sequence: monotonically increasing integer, used to prevent rollback
- createdAt, effectiveFrom, expiresAt: UTC timestamps
- issuer: maintainer identity/key identifier (non-sensitive operational identifier)
- payload: deterministic canonical JSON containing country-scoped trust-anchor records
- signature: detached signature over the exact canonical payload bytes

Each trust-anchor record contains:
- ISO 3166-1 alpha-2 issuing-country code
- DER certificate encoded in canonical Base64
- SHA-256 certificate fingerprint (hex)
- source/provenance reference and acquisition date
- effective/expiry dates and status

The signature algorithm is selected by a fixed release policy and key configuration, not by untrusted envelope fields. No unknown fields or duplicate JSON keys are allowed. Canonicalization and signature-byte rules must be implemented and independently tested before artifacts are issued.

## Acceptance checks

A release must be rejected (and the trust provider return unavailable) unless all of these pass:

1. Signature validates under an externally configured, authorized trust-store signing key.
2. Envelope schema, release identifier, sequence and all timestamps are valid; timestamps are monotonic and release is currently effective.
3. Release is not expired; clock validity is independently monitored.
4. Sequence is at least the highest accepted sequence; rollback is rejected.
5. Every anchor certificate passes bounded definite-length DER framing checks (minimal tag/length framing and no trailing bytes), parses under the X.509 schema and is within byte/count limits. This framing check is not a substitute for full independent DER canonicality and certificate-profile test vectors.
6. Certificate fingerprints exactly match the manifest values and are computed from the DER bytes.
7. Certificates pass CA/basic-constraints and key-usage policy; CSCA constraints are checked against current ICAO normative guidance and country-specific policy.
8. Country scoping is explicit. Each CSCA certificate subject countryName must match its signed release record countryCode. A trust anchor must not be used for countries outside its release scope without approved cross-country policy.
9. Duplicate anchors, duplicate fingerprints, duplicate country records and malformed/unknown fields are rejected.
10. Any failure makes the release unavailable; it never falls back to untrusted anchors or an older release automatically.

The service must not mark a release active until it is validated in a separate staging/approval step. Last-known-good trust is not an automatic fallback: fallback is allowed only through an explicitly authorized, still-effective release decision that preserves anti-rollback controls.

## Release lifecycle and controls

- Acquisition: trust material comes from documented, qualified sources; preserve source/provenance and hashes.
- Review: two-person review of source, country scope, expiry, policy and fingerprints.
- Signing: release signature produced by a protected signing key with rotation/revocation controls.
- Promotion: immutable artifact promoted through staging and production approval; environment promotion does not modify bytes.
- Activation: record release ID, sequence, fingerprints, country scope, activation actor, time and approval evidence.
- Rollback: controlled emergency procedure with signed rollback authorization and anti-rollback exception record; never silently decrease sequence.
- Refresh: scheduled review before expiry and on security advisories; stale trust must cause an inconclusive result, not a pass.
- Revocation/removal: urgent removal release and invalidation of affected active anchors, with audit trail and incident process.
- Audit: log release metadata only. Do not log identity evidence, passport data, MRZ, DG files, SOD or verification inputs.

## No-persistence boundary and anti-rollback limitation

The validator is stateless: it accepts a trusted `highestAcceptedSequence` input and rejects a release whose sequence is not greater. It does not store, update, or remember that value. The value must never come from the verification request, passport evidence, or an untrusted caller. The trusted control plane must bind each accepted sequence to exactly one immutable release ID and payload digest: the same sequence may be reused only for that exact artifact, and a different artifact with an already accepted sequence must be rejected. The validator accepts an equal sequence for repeat validation of the currently accepted artifact; the control plane, not this stateless helper, enforces sequence-to-artifact uniqueness.

The current Metadusk Identity product architecture prohibits adding a database, object store, cache, queue, durable audit log, or other persistent operational store. Therefore this contract does not authorize a persistence adapter or an in-service anti-rollback counter. Before any trust material can be used, the product/security owners must approve a separate control-plane mechanism that supplies the sequence floor through trusted deployment configuration or another explicitly approved non-identity control. That mechanism must define an atomic compare-and-swap promotion of the monotonic sequence floor, uniqueness of the active release for a country, rollback resistance that survives control-plane restart/restore, backup/recovery, signing-key rotation and key-compromise handling. A mutable deployment variable without protected monotonic update semantics is not sufficient. If no approved sequence-floor source is available, the trust provider must return unavailable; it must not assume a zero floor or silently accept an older release.

Release lifecycle metadata and audit history must not be persisted by the verification runtime under the current no-persistence policy. Any future requirement for durable trust-release audit/state needs a separate product-owner privacy and architecture decision before implementation. Trust-release bytes, certificates and sequence metadata are operational trust material, not passport identity evidence, but their storage and governance still require explicit approval.

## Runtime interface expectations

The eventual provider must return only a country-filtered, release-validated CSCA trust set and independently obtained revocation evidence. It must:

- Be read-only and deterministic for a given release and validation-time policy.
- Return release metadata for audit (release ID, sequence, trust fingerprints) without exposing identity evidence.
- Validate activation/effective dates and anchor status.
- Check the verification cancellation signal.
- Return null/unavailable on stale, invalid, missing, or ambiguous release data.
- Never fetch trust anchors from URLs during a passport-verification request.
- Never write passport data, MRZ, DG files, SOD or results to persistent storage.

## Rollout phases

1. Contract/schema and threat-model review.
2. Signed release parser and signature verification.
3. Certificate/fingerprint/profile validation.
4. Anti-rollback and activation-state policy.
5. Synthetic tests for malformed, tampered, expired, future-dated, duplicate, wrong-country and rollback releases.
6. Independent test vectors and reviewer sign-off.
7. Staging-only integration; production remains gated.

## Not production-ready

This contract is not a trust store implementation, does not contain actual CSCA certificates or signing keys, does not select source countries, does not activate verification, and does not authorize production deployment. Current passport path helper remains a low-level component requiring externally supplied trusted CSCA material.
