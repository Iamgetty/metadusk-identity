# Metadusk Identity provider-adapter contract

**Status: platform contract for synthetic tests and future approved adapters. No live provider is selected or configured.**

## Purpose

A provider adapter is a server-side boundary between an approved identity source and the Metadusk Identity normalized result model. It is not permission to call a provider. An adapter may be enabled only after country/product legal, provider-contract, security, privacy/transfer and operational approvals are complete.

## Customer identity session contract

For the customer-owned identity provider adapter in `apps/identity-core`, both `authenticate()` and `verifySession()` must return the original authentication timestamp as an ISO-8601 `authTime` value. It must represent the time the customer identity provider actually authenticated the user, remain stable for the lifetime of that session, and must not be later than the adapter's current time. The adapter rejects missing, malformed or future values and never substitutes the current time during session verification or login. Customer providers must persist this timestamp with their own session record and return it unchanged from `verifySession()`.

## Data handling

- Accept only the minimum evidence and context required for the requested check.
- Process evidence transiently in memory for the request lifecycle.
- Never persist, cache, log, trace, export or send evidence, government identifiers, subject references, credentials or raw provider responses to telemetry/error services.
- Do not retain raw provider response objects after mapping.
- Do not return raw provider errors, provider reference IDs, identity attributes or source payloads.
- Do not add retries that duplicate identity submissions unless the provider contract and stateless safety design explicitly support them.
- Implement the mandatory `validateEvidence(request)` adapter method. It runs before `verify()` and must fully parse actual file content, use bounded safe decoding, and reject malformed, truncated, polyglot, unsupported or policy-incompatible files. Generic MIME/base64/signature checks are only an early filter and are not full file validation.
- The service best-effort scrubs writable strings and binary buffers in the returned provider object graph after normalization or rejection (bounded to 10,000 objects and 32 levels). This cannot erase frozen/non-writable objects, copies retained elsewhere, provider-side records or physical memory; adapters remain contractually responsible for not retaining or logging data.
- Clear mutable buffers and references where practical. Do not claim guaranteed physical erasure from a managed runtime.

## Normalized output

Adapters must map provider-specific response fields into the platform's fixed outcome vocabulary:

- `verified`
- `not_verified`
- `inconclusive`
- `manual_review`
- `not_supported`

Reason codes are also a fixed platform vocabulary. Only these exact values are accepted:

`DOCUMENT_VALID`, `DOCUMENT_INVALID`, `DOCUMENT_EXPIRED`, `DOCUMENT_UNREADABLE`, `IDENTITY_MATCH`, `IDENTITY_MISMATCH`, `FACE_MATCH`, `FACE_MISMATCH`, `LIVENESS_CONFIRMED`, `LIVENESS_FAILED`, `RECORD_FOUND`, `RECORD_NOT_FOUND`, `OWNERSHIP_CONFIRMED`, `OWNERSHIP_MISMATCH`, `INSUFFICIENT_EVIDENCE`, `DATA_MISMATCH`, `MANUAL_REVIEW_REQUIRED`, `SOURCE_UNAVAILABLE`, `CONSENT_REQUIRED`.

Provider-supplied reason strings must never be forwarded directly. Map known provider outcomes to the fixed vocabulary; if no safe mapping exists, fail closed with a generic provider error. Do not encode identifiers, names, dates of birth, document numbers, raw provider messages or opaque provider references in reason codes.

The response may include only the check kind, normalized outcome, canonical reason codes, checked timestamp and configured internal provider key. It must not include the subject reference, raw provider response or provider-side lookup reference.

## Required tests for each adapter

- Valid normalized response maps to the fixed platform contract.
- Unknown provider reason strings and identifier-bearing values are rejected.
- Raw provider response fields do not survive normalization.
- Provider exceptions containing secrets or identity data are replaced with a generic error.
- Synthetic identity and provider-secret canaries never appear in console output, application logs, traces, metrics labels or error telemetry.
- Unsupported country, product, assurance level or check kind fails before provider invocation.
- Mandatory `validateEvidence()` executes before `verify()`; malformed or polyglot synthetic fixtures are rejected and provider invocation is skipped.
- Evidence content parsing, safe decoding and provider-specific limits are enforced.
- Tests use synthetic fixtures only; never use real identity data in unit or CI tests.

## Current boundary

The repository contains only the generic adapter interface and synthetic adapter tests. There is no Dojah, Smile ID, Prembly, VerifyMe or NINAuth live adapter, no provider credentials, and no approved Nigeria route. Provider selection and integration remain gated on written source authorization, named-processor approval, signed terms and verified stateless data handling.
