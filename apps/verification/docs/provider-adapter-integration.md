# Metadusk Identity provider adapter integration contract

This guide defines the implementation boundary for a future contracted provider. It is not a provider selection, approval, sandbox authorization or permission to transmit identity evidence.

## Runtime sequence

1. Country/product coverage must resolve to an explicitly approved adapter. A missing or expired approval fails closed.
2. The adapter's declared country and verification-kind capabilities must include the requested route.
3. The service invokes validateEvidence(request) before verify(request, context). A validation rejection prevents any provider call.
4. The adapter performs full file parsing, safe decoding and provider-specific constraint checks before sending evidence.
5. The provider call occurs only after contract, lawful basis, DPA, subprocessors, transfer, retention, security and operational reviews are complete.
6. The adapter maps the provider response to the platform's VerificationCheckResult vocabulary. It must not return raw provider payloads, provider transaction references, national identifiers, scores, confidence values or arbitrary reason strings.
7. The executor rebuilds an allowlisted result and best-effort scrubs the adapter-owned response graph. The stateless request executor clears subject/evidence references on success and failure.

## Required implementation behavior

Every adapter must:

- Implement ProviderAdapter from src/provider-adapter.ts and declare a stable non-secret key and narrow country/product capabilities.
- Validate the complete file format and content, not only MIME type or magic bytes. Reject malformed, truncated, polyglot, unsupported and policy-incompatible input.
- Process evidence transiently. Do not persist, cache, queue, write temporary files, log, trace, emit telemetry containing or retain evidence, biometrics, MRZ, national identifiers, credentials or raw provider responses.
- Avoid retaining request/context/response object references after verify settles. Do not retain a copy of request data in closures, promises, SDK clients, buffers or worker state.
- Use provider SDK settings that disable request/response body logging, telemetry payload capture and automatic retries unless each behavior has been reviewed and approved.
- Map provider outcomes conservatively. Unknown, ambiguous, unavailable or conflicting signals must not become verified.
- Return only fixed platform reason codes from src/provider-execution.ts. Provider messages and identifiers must never be copied into reason codes or error messages.
- Throw ProviderEvidenceValidationError for malformed or unsupported uploads. All other provider errors must be mapped to generic ProviderExecutionError by the executor.
- Enforce bounded timeouts, concurrency and payload sizes. Do not retry a check unless the provider's idempotency and duplicate-processing behavior have been contractually and technically qualified.
- Clear writable temporary buffers/references best-effort. This does not prove physical memory erasure or provider-side deletion.

## Adapter test contract

Use deterministic mock adapters and explicitly synthetic fixtures only. At minimum test:

- Country and verification-kind mismatch blocks invocation.
- Full evidence validation always precedes verify.
- Validation failure blocks provider invocation and returns only the safe validation error.
- Provider exception details, raw payloads and unknown reason codes never reach callers.
- Output normalization drops extra fields, opaque provider references and confidence/raw data.
- Nested writable strings and mutable binary response buffers are best-effort scrubbed after success and rejection.
- A provider-retained request reference observes cleared subject/evidence fields after the stateless executor completes, including provider failure.
- No identity evidence, subject reference, token, provider secret or raw provider error appears in captured console output or approved telemetry.
- A route without current country/product approvals cannot reach the adapter.
- Timeouts, malformed provider responses, unsupported outcomes and empty/ambiguous signals fail closed.

The existing mock contract coverage lives in test/provider-execution.test.mjs and test/stateless-verification.test.mjs. Keep these tests provider-neutral; never put a real identity provider credential or personal record in CI.

## Approval record required before implementation activation

For each provider route, maintain a reviewed approval record outside the identity evidence path containing only operational/legal metadata:

- Provider legal entity and contracting owner.
- Country, product, subject type, assurance level and document types covered.
- Contract, DPA, lawful basis, subprocessors, data location/transfer and retention/deletion approvals.
- Security assessment, incident contact, SLA, support and outage/fallback policy.
- Sandbox permission, credential owner, secret-manager reference and expiry/rotation plan.
- Evidence format/size constraints and parser validation plan.
- Approved reason-code mapping, timeout/concurrency limits and retry/idempotency policy.
- Test evidence, reviewer sign-off, effective date, expiry/re-review date and route kill-switch owner.

No provider is enabled by adding an adapter class alone. The route must remain disabled until the approval record, mock contract tests, provider-approved sandbox qualification and explicit activation authorization are complete.


## Bounded outbound HTTP transport

Future adapters may use `src/provider-http-transport.ts` as a low-level transport primitive. It is intentionally provider-neutral and does not register or enable an adapter.

The transport requires a fixed HTTPS endpoint and an exact hostname allowlist supplied by reviewed server-side adapter configuration. Each call is a single POST with redirects disabled, cookies and ambient credentials omitted, caching disabled, and no automatic retry. Request and streamed JSON response sizes are bounded; non-2xx responses, redirects, non-JSON bodies, malformed JSON, and stream failures become a generic transport error without exposing provider response text.

Provider-specific authentication headers are passed only by the adapter at call time. Do not log them. The request body must be constructed from already-validated evidence and must remain in memory only for the request lifecycle. The transport does not retain the parsed response after returning it; the adapter must immediately map it into the fixed platform result vocabulary and discard provider-specific fields.

This helper is not an egress firewall and does not by itself qualify DNS resolution, TLS trust configuration, provider retention, proxy/APM body capture, or network-level destination enforcement. Production egress must also be restricted by the deployment network to the exact reviewed provider destinations. Do not supply real provider endpoints or credentials, register an adapter, or enable a country route until the provider-specific approval and activation gates have been separately completed.


## Reusable HTTP adapter composition

`src/http-provider-adapter.ts` provides a small composition factory for a future provider-specific adapter. The provider implementation must still supply:

- Complete evidence parsing and validation.
- A minimal request encoder for the provider's documented protocol.
- Short-lived authentication headers from an approved secret source.
- A strict response mapper that returns only the platform's normalized result fields.

The factory wires those callbacks to the fixed-destination bounded transport, clears its encoded request buffer after the call, and best-effort scrubs the raw parsed provider response immediately after mapping. The normal `executeProviderCheck` boundary remains responsible for validating and rebuilding the returned result.

The factory does not provide a default provider, endpoint, credential, request schema, or outcome mapping. Do not fill those in with assumptions. A provider-specific implementation must not be registered in the coverage registry until the approval record and activation authorization described above exist.


Cancellation requirements for HTTP adapter callbacks:

- `encodeRequest` and `getHeaders` receive the operation's `AbortSignal`. Implementations must pass it to any cancellable work and stop promptly when aborted.
- The adapter checks cancellation again after each asynchronous preparation step, so an encoder or credential resolver that completes after cancellation cannot start the provider request.
- The encoded request buffer is scrubbed in the adapter's `finally` path even when preparation or transport fails.
- Declared oversized response bodies are cancelled before parsing, just like streamed responses that exceed the configured byte cap.

Cancellation is cooperative. A callback that ignores its signal may continue internal work after the service has timed out; this is why adapters must be reviewed and tested, not treated as a sandbox.


## Reviewed runtime registration boundary

`src/provider-runtime-registry.ts` validates and snapshots adapter instances before they enter the service runtime. `loadVerificationRuntimeFromEnv` accepts those instances only through its typed dependency-injection argument. Provider modules are not selected by environment variable, imported dynamically, or constructed from user-controlled configuration.

The executable service currently calls the runtime loader without injected adapters. Therefore its provider registry remains empty. A future provider implementation must be statically imported and constructed in reviewed source, then passed through the same validation boundary only after its provider-specific approval record and activation authorization exist. The presence of an adapter instance is not, by itself, permission to transmit identity evidence: the independent country/product coverage registry and route approvals remain mandatory.

The registry snapshots country, product, assurance and verification-kind metadata, rejects duplicate or inconsistent declarations, and preserves disabled status. It does not store credentials, evidence, customer attempts, provider responses or any end-user identity data. Do not add dynamic module loading or provider endpoint/secret values to the coverage registry as a shortcut.


## Smile ID V3 authentication boundary (sandbox qualification only)

The Smile ID V3 token exchange is implemented as a separate sandbox-only primitive in `src/smile-id-v3-auth.ts`:

- `mintSmileIdV3SandboxToken` calls only the documented sandbox `POST /v3/token` endpoint using the partner-ID and API-key headers. It has bounded time and response size, rejects redirects, validates the returned JWT shape, and maps all failures to a generic error.
- `buildSmileIdV3RequestHeaders` constructs the documented `SmileID-Partner-ID` and `SmileID-Token` headers for a future V3 resource request. It rejects production configuration and malformed tokens.
- Tokens are returned to the immediate caller only. The module has no token cache, persistence, logging, or job-submission behavior. JavaScript strings cannot be guaranteed to be physically zeroized; callers must keep token lifetimes short and must not retain or log them. The temporary multipart claim fields are deleted in a `finally` block after the exchange completes; this is best-effort memory hygiene, not a physical zeroization guarantee.
- Automated tests use synthetic fixtures and mock fetchers only. They do not contact Smile ID or submit verification jobs.

- Token minting accepts an allowlisted V3 `product` claim and an optional opaque `user_id` claim, encoded as multipart form fields. A user claim without a product claim is rejected. Mint a fresh token for each verification request; do not share or cache tokens between jobs.
- The adapter deliberately does not expose Smile ID's token `payload` claim, because that claim can bind identity and consent fields. MTS must not accept raw PII as a token claim.
- The request-header helper requires an explicit `includePartnerIdHeader` decision from the exact endpoint contract. Do not assume that the partner-ID header is universally required or universally optional; follow the current Smile ID API operation specification for the selected product.


This V3 primitive is intentionally **not wired into** the existing V1 Basic KYC (`/v1/id_verification`) or Web API job (`/v1/upload`) paths. Do not replace V1 signing or request formats with V3 headers based on endpoint-version assumptions. Before a V3 verification product is enabled, confirm the partner account's V3 entitlement, the exact product endpoint/schema, callback semantics, supported countries/document types, and data-processing approvals with Smile ID. Implement and qualify a separate V3 product adapter and callback contract, then require the same independent country/product activation gate described above.

Sandbox token minting is not proof of a successful identity check, provider product qualification, country coverage, or production authorization.


## V3 product endpoint inventory — not yet wired

The current official Smile ID Go server SDK exposes these V3 product routes and product scopes. This is an API inventory only; the Metadusk runtime does not yet submit these requests.

| Product | V3 route(s) | Partner-ID header in the SDK operation |
|---|---|---|
| Basic KYC | `POST /v3/basic_kyc`, `POST /v3/basic_kyc/sync` | Not set by the generated operation |
| Enhanced KYC | `POST /v3/enhanced_kyc`, `POST /v3/enhanced_kyc/sync` | Not set by the generated operation |
| Document verification | `POST /v3/document_verification` | Required |
| Enhanced document verification | `POST /v3/enhanced_document_verification` | Required |
| Residency document verification | `POST /v3/residency_document_verification` | Required |
| Biometric KYC | `POST /v3/biometric_kyc` | Required |
| Smart Selfie | `POST /v3/registration`, `POST /v3/authentication`, `POST /v3/compare` | Not set by the generated operation |
| AML | `POST /v3/aml`, `POST /v3/aml/sync`, `POST /v3/aml/monitoring` | Not set by the generated operation |
| Phone verification | `POST /v3/phone` | Not set by the generated operation |
| Address verification | `POST /v3/address` | Not set by the generated operation |

The generated SDK also exposes status, replay, fraud-reporting and service-catalogue operations. The exact endpoint contract must determine which token product claim, partner-ID header, user-ID header, multipart fields and response-signature validation are required.

Source: https://github.com/smileidentity/smileid-sdk-go/blob/main/generated/operations/operations.go

The existing V1 Basic KYC and V1 Web API job routes remain unchanged. Do not switch them to V3 merely by changing the host or adding a token header. A separate product-specific V3 adapter and callback/result-verification implementation must be qualified with synthetic tests before any sandbox verification job is considered. No V3 verification endpoint has been called by this work.


## V3 response authenticity and retry semantics

- Smile ID's official server SDK exposes `Response-Signature` and `Response-Timestamp` on synchronous V3 responses but explicitly leaves signature verification to the integrator. The same signature method is used for the provider callback.
- The existing V1 signature verifier uses Smile ID's documented HMAC-SHA256 construction: HMAC key = API key; message = the exact raw timestamp string followed by partner ID followed by `sid_request`; encoded as base64. The V3 helper `verifySmileIdV3ResponseSignature` now applies that verifier in sandbox only, requires a canonical base64 signature and ISO timestamp, and uses constant-time comparison. It deliberately does not normalize or re-serialize the timestamp.
- The verifier has synthetic tests for valid signatures, tampered signatures, malformed headers, production-environment rejection and timestamp normalization mismatch. It has not yet been wired into a V3 callback endpoint or product request flow; no provider result is trusted by a live route as a consequence of this helper alone.
- Official SDK guidance warns that V3 synchronous verification requests can return 408, 424 or 500 after the job may already have run. If an error includes a job ID, retrieve that job's outcome; do not automatically resubmit because it may create and bill a second lookup. A 500 with no job ID indicates no job was created.
- The V3 synchronous Basic KYC and Enhanced KYC endpoints ignore the default callback URL. Asynchronous upstream callbacks must target an MTS-owned receiver, never a customer endpoint. MTS must authenticate and normalize the event before forwarding the provider-neutral MTS callback contract. The customer-owned authority remains responsible for durable idempotency, correlation and final result state; MTS must not create a persistent job ledger. The relay is not implemented or enabled yet.

Official SDK sources:
- https://github.com/smileidentity/smile-identity-core-js/blob/main/src/signature.ts
- https://github.com/smileidentity/smileid-sdk-go/blob/main/resources.go
- https://github.com/smileidentity/smileid-sdk-go/blob/main/generated/models/models.go
