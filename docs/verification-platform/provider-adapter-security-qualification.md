# Metadusk Identity provider adapter security qualification

**Status:** required evidence checklist. No provider, country or product route is approved by this document.

## Contract and privacy gate

For each exact provider, legal entity, country, product and evidence type, obtain and independently review:

- Executed contract, DPA, controller/processor roles and lawful basis.
- Subprocessors, data locations, international transfer mechanism and support access.
- Exact retention/deletion terms for request bodies, images, derived biometrics, provider logs, fraud signals, backups and support cases.
- Provider security assurance, incident notification deadline, breach cooperation and vulnerability disclosure route.
- Permitted document types, file size, supported countries, service region, SLA, outage and escalation behavior.
- Explicit authorization for sandbox and production use, with credentials provisioned only after company/provider onboarding approval.

A statement that the Metadusk API itself is stateless does not establish provider-side non-retention.

## Adapter implementation gate

- Validate MIME, signature, structure, full decoder output, dimensions, page count and decompressed byte ceiling before network calls.
- Provider call occurs only after tenant authorization, product/country coverage and consent/request validation.
- Egress allowlist and TLS certificate validation; redirects disabled unless explicitly reviewed.
- Strict provider request/response deadlines and cancellation; provider client must honor AbortSignal or its own hard cancellation.
- Bounded provider concurrency and no blind retries for billable or non-idempotent checks.
- Parse provider response into a new allowlisted object; discard raw response, provider identifiers and debug data.
- Map all provider exceptions to generic public errors; no raw error, body, request ID or evidence bytes in logs/traces.
- Do not write temporary request/response files, cache results, store idempotency keys or retain audit records.
- Best-effort clear mutable request/response buffers and references; explicitly document that SDK copies, frozen objects and provider-side memory cannot be erased by the caller.
- Ensure SDK, proxy, WAF, APM and support tooling do not capture request/response bodies or sensitive headers.

## Mandatory automated contract tests

For each adapter, use synthetic evidence and a fake provider server to prove:

1. Invalid MIME/signature/structure never triggers a provider call.
2. Unsupported country/product/evidence scope never triggers a provider call.
3. Invalid consent and unauthorized tenant never trigger a provider call.
4. Provider redirect, DNS failure, TLS failure, timeout, abort and malformed response fail closed.
5. Oversized response and excessive nested/object payload are rejected within bounded memory/time.
6. Only approved normalized outcome and fixed reason codes are returned.
7. Canary evidence, bearer token, provider secret and raw provider response do not appear in console output, exceptions or public response.
8. Provider request/response references are not retained after completion; all observable mutable buffers are cleared best-effort.
9. No provider request is retried unless a contract-specific idempotency guarantee and explicit safe retry policy exist.
10. Provider adapter cannot enable a route without current legal, privacy, security, operations and provider approval records.

## Route activation

A route remains disabled until the exact adapter version, dependency lockfile, provider contract, legal/privacy review, country transfer approval, security review, independent evidence-decoder qualification, sandbox tests and operational contacts are reviewed. A successful mock test is not provider approval or production qualification.
