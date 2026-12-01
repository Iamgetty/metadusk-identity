# MCS Security — Metadusk Cloud Service Security

## Product boundary

MCS Security is Metadusk's own identity-verification and security service. It is not a reseller wrapper for Smile ID or any other identity-verification vendor. The service owns its public API contract, consent and evidence preflight, verification orchestration, policy enforcement, normalized outcomes, operational readiness and release controls.

The repository currently names one execution boundary `ProviderAdapter` for historical compatibility. That name describes an internal adapter interface; it does not mean MCS has selected or depends on an external commercial provider. Do not infer a vendor, endpoint, credentials, data-sharing relationship or supported country from the existence of this interface.

## Current implemented foundations

The current codebase includes:

- A headless verification service and versioned request/result contracts.
- Stateless request orchestration and evidence preflight.
- An execution boundary that validates capabilities, enforces timeouts/cancellation, and rebuilds results from a fixed allowlist.
- A normalized outcome and reason-code vocabulary.
- A first-party passport passive-authenticity decision boundary that requires four explicit results: SOD signature validation, document-signer trust-chain validation, data-group hash validation, and MRZ-to-DG1 consistency.

The passport authenticity boundary is deliberately an enforcement adapter, not a cryptographic implementation. The injected verifier must implement the CMS/SOD, certificate-chain/CSCA trust, data-group hash and DG1 consistency checks. Missing, duplicate, unknown or unavailable checks cannot produce a pass; a failed check produces a negative result. Chip authentication is not inferred from passive authentication and remains a separate capability. The new tests use synthetic assessments only. No production authenticity engine, CSCA trust store or qualified passport corpus is claimed by this code.
- SDK and CLI integration surfaces.
- Readiness endpoints that expose the existing disabled verification state.

These are platform foundations. They do not establish that every verification capability (document authenticity, identity matching, face comparison, liveness, business registry or ownership) is implemented or qualified. A capability must not be advertised as operational merely because its type exists in the API contract.

## MCS-owned verification versus optional external integrations

MCS-owned capabilities are implemented, tested and governed as part of this platform. The internal execution interface may dispatch to a first-party engine or a separately approved integration, but that implementation detail must not change the MCS API contract or expose raw source responses.

External integrations are optional extensions, not the product definition. Before any external integration can transmit identity evidence, it requires its own documented business decision, contract and data-processing review, lawful-basis and jurisdiction review, security assessment, sandbox permission, destination/egress controls, retention/deletion commitments, test qualification and explicit route activation approval.

The bounded HTTP transport and HTTP adapter composition are generic technical primitives for a future, separately approved integration. They do not select or activate a vendor and are not required for MCS's first-party core.

## Required behavior

- Preserve the strict no-persistence rule: identity evidence, biometrics, national identifiers, credentials and raw verification responses are transient only. Do not write them to databases, object storage, files, caches, queues, logs, traces, analytics or telemetry.
- Keep verification fail-closed. Missing capability, unsupported jurisdiction, invalid evidence, ambiguous signals, unavailable engines and unknown outcomes must never produce `verified`.
- Return only the fixed MCS result vocabulary. Never expose raw engine/vendor payloads, opaque source references, confidence scores or arbitrary error strings.
- Keep consent, policy versioning, evidence validation and result normalization inside the MCS-controlled service boundary.
- Keep health/readiness distinct from verification readiness.
- Do not add persistent abuse controls or other durable identity state under the current no-persistence product rule.
- Do not provision production credentials, configure real external endpoints, enable country/product routes or deploy production verification as part of generic engineering work.

## Release state

The production verification route remains intentionally disabled and returns HTTP 503 under the accepted no-persistence policy. Unit tests and successful CI do not authorize production operation. Any future release requires the independently approved legal, privacy, security, parser/engine assurance, operational and deployment gates recorded in the release-gates documentation.

## Naming guidance

Use **MCS Security** for the product/service and **Metadusk Identity** for this repository/platform where repository naming is needed. Use **first-party verification engine** for MCS-owned verification logic. Reserve **external provider integration** for an optional third-party service. The existing `ProviderAdapter` symbol may remain for compatibility until a deliberate, separately tested API refactor is approved.
