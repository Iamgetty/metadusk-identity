# Verification service

Standalone, provider-neutral HTTP service. It must not depend on an integrator's users, sessions, organizations or database tables.

## Product boundary

This is a headless API. It does not provide dashboards, login screens, verification forms, consent screens, document/biometric capture UX, onboarding flows or end-user portals. Integrators own those experiences. The integrator's frontend must call its own backend; that backend calls this service server-to-server. Never expose service credentials in browser or mobile code.

## Stateless data handling

Identity information is processed transiently in memory to perform a requested check and return a normalized response. Do not retain identity evidence, biometrics, government identifiers, end-user credentials or raw provider responses. Do not write sensitive values to logs, traces, analytics, metrics labels or error reports.

No database, persistence adapter, evidence/result cache, durable queue, file/object storage or other durable operational store is permitted. Mutable buffers should be cleared where practical; managed runtimes do not guarantee physical memory erasure.

## Local development

Requires Node.js 24 or later.

```sh
npm ci
npm run typecheck
npm test
npm start
```

The service listens on `0.0.0.0:8080` by default. Set `PORT` and `HOST` to override.

## Runtime and release gate

The production verification POST route intentionally returns HTTP 503 with `verification_disabled_by_no_persistence_policy`, regardless of runtime/provider configuration. Do not override this gate or introduce persistent coordination state. Process-local rate and concurrency controls are bounded defense-in-depth only; they do not provide fleet-wide quotas, distributed concurrency limits or durable replay prevention.

The production parser requires a separately approved isolated parser socket. Reference systemd units are templates only, not an approved or deployed configuration. No host, provider, country route, issuer, production key or infrastructure change is authorized by this repository.

The service's bounded JPEG decode, PNG scanline reconstruction and PDF structural parsing are not substitutes for document authenticity, face-match or liveness engines. Production use requires independent decoder qualification and security review.


## Personal identity verification products

The personal identity catalogue includes age, address, phone and email verification alongside document-based KYC. These four checks accept an opaque, customer-owned subject reference and an explicit consent record; they do not require identity evidence in the request. The integrator resolves the reference in its own backend and configures an approved provider adapter to perform the check. Do not send raw phone numbers, email addresses, dates of birth, residential addresses or customer database records to this service.

Supported product/kind pairs:

- `age-verification` → `age_verification`
- `address-verification` → `address_verification`
- `phone-verification` → `phone_verification`
- `email-verification` → `email_verification`

The provider adapter receives only the opaque subject reference, country, consent metadata and product kind. Product-specific least-privilege token scopes are required: `verification:age`, `verification:address`, `verification:phone` and `verification:email` respectively. The general `verification:create` scope does not grant access to these four products. It must use a customer-controlled lookup/provider arrangement where additional subject data is required, return a normalized result, honor cancellation, and retain no request or response data. The service does not invent provider coverage: a product remains unavailable until an approved country route and adapter are configured.


### Personal identity verification product contracts

The SDK supports the following reference-only personal identity products:

| Product ID | Request kind | Required token scope |
| --- | --- | --- |
| `age-verification` | `age_verification` | `verification:age` |
| `address-verification` | `address_verification` | `verification:address` |
| `phone-verification` | `phone_verification` | `verification:phone` |
| `email-verification` | `email_verification` | `verification:email` |

Each request uses an opaque subject reference, country code and captured consent. These products accept an empty evidence array. Integrators resolve the reference and provide any necessary source data directly to their approved provider arrangement. Do not place raw personal data in the request or in logs. A catalogue entry does not imply a live provider route; the country coverage registry and its approval gates remain authoritative.


### Screening product contracts

The reference-only screening products are also exposed through the same SDK contract:

| Product ID | Request kind | Required token scope |
| --- | --- | --- |
| `aml` | `aml_screening` | `verification:aml` |
| `sanctions` | `sanctions_screening` | `verification:sanctions` |
| `pep` | `pep_screening` | `verification:pep` |
| `fraud` | `fraud_risk_assessment` | `verification:fraud` |

These requests accept an opaque individual or business reference, captured consent and no uploaded evidence. Provider matching and source-data resolution happen within the customer-authorized provider integration. Screening outputs are normalized to allowlisted reason codes. No catalogue entry is a claim that a provider, dataset, country route or production entitlement is active.


### Transaction monitoring and Travel Rule contracts

The transaction products use a dedicated bounded transaction context rather than collecting names, account credentials or identity documents in the MTS API request.

| Product ID | Request kind | Required token scope |
| --- | --- | --- |
| `transaction-monitoring` | `transaction_monitoring` | `verification:transaction-monitoring` |
| `travel-rule` | `travel_rule` | `verification:travel-rule` |

The transaction context contains asset code/type, a positive decimal amount, origin and destination country codes, opaque originator and beneficiary references, and optional network/transaction hash metadata. The customer or its approved provider resolves party references. This API does not claim to provide VASP directory coverage, blockchain analytics or live Travel Rule network connectivity; those capabilities require separately approved adapters and country/product routes.


For cross-border transaction products, `countryCode` must match the transaction origin country. The origin and destination countries must each have a current live coverage record for the same product and transaction subject type, and both records must approve the same provider adapter. The response policy version combines both jurisdiction policy versions. An approved origin route alone cannot authorize a cross-border transaction.


### Smile ID asynchronous callback handoff

For Smile ID Web API jobs, the customer supplies an HTTPS callback URL whose exact hostname is allowlisted in the server-side integration configuration. The MTS helper signs and submits the job, uploads the in-memory evidence archive, and returns opaque provider/job references only. It does not host a callback receiver or retain job state.

The callback normalizer verifies the provider signature and returns the provider job reference, user reference, job type, result code, finality flag, timestamp and allowlisted action values. When the provider echoes `PartnerParams.customer_correlation_id`, the normalized result exposes it as `correlationId`; this value must be an opaque customer-generated key, never personal data. Customers must correlate the callback against their own job record and implement durable idempotency, replay handling, progressive-result updates and final decision policy in their own systems. A valid signature alone does not establish that a callback is fresh, expected or final. Do not treat intermediate callbacks as a completed decision, and do not assume that provider job creation means verification passed.


### Smile ID country ID-type activation

Basic KYC is fail-closed by country and exact provider ID-type identifier. Configure
`SMILE_ID_ENABLED_ID_TYPES_JSON` only after the Smile ID partner administrator has
confirmed that each listed ID type is activated for the relevant partner account.
The value is a JSON array, for example:

```json
[
  {
    "countryCode": "NG",
    "idTypes": ["EXACT_PARTNER_ID_TYPE"],
    "partnerActivationConfirmed": true,
    "partnerEvidenceRef": "partner-ticket:SMILE-12345",
    "partnerConfirmedAt": "2026-12-03T12:00:00.000Z",
    "partnerConfirmedBy": "partner_admin"
  }
]
```

The example identifier is a placeholder, not a claim that a Nigerian ID route is
enabled. No country or ID type is pre-enabled in code. The registry requires a non-empty opaque partner evidence reference, a canonical UTC confirmation timestamp no more than 365 days old, and an explicit partner-administrator confirmation role. A boolean assertion alone is insufficient. The registry rejects
unconfirmed or stale activations, unknown rollout countries, duplicate entries and
malformed identifiers. A missing setting creates an empty registry and Basic
KYC requests are rejected before contacting Smile ID. Document verification,
government-database lookup, face matching, liveness and legal/provider approval
remain separate launch qualifications.


Smile ID evidence image preflight validates bounded dimensions and file structure before
ZIP packaging. PNG chunks and CRCs are checked and the compressed scanline stream is
inflated within a strict output bound and PNG scanlines are reconstructed; JPEG marker/segment and scan framing are checked before a pinned MozJPEG WebAssembly decoder fully decodes baseline and progressive JPEG pixels in the disposable parser process.
JPEG pixel decoding is now implemented in the disposable parser worker, but the implementation is not yet a qualified decoder release. This remains input hardening, not document-authenticity
engine, malware scanner or biometric/liveness engine. Those remain separate
isolated-engine qualification gates.


## Product capability and release contract

The product capability endpoint, `GET /v1/products/:productId/capabilities`, exposes the contract boundary for each product. In addition to implementation status, it reports the exact least-privilege token scope, supported subject types, evidence policy, consent requirement, jurisdiction/provider approval gates and the customer-data retention policy.

The registry is descriptive and fail-closed: every product currently reports `providerIntegrationStatus: not_configured`, `operationalStatus: disabled`, and `customerDataRetention: none`. These values are not environment-overridable. A product cannot become operational because its request schema or SDK type exists. A live route still requires an enabled adapter, current country/product coverage, matching subject and assurance capabilities, and all required legal, provider-contract, security, operations and privacy approvals.

Evidence policies are explicit:

- `required`: the product requires bounded evidence input validated before provider execution.
- `reference_only`: the request carries only an opaque customer-owned subject reference, country and consent; the customer/provider resolves any additional source data.
- `transaction_context`: the request carries bounded transaction metadata and opaque party references, not identity records or account credentials.

The registry is checked against the least-privilege scope catalogue. Scope drift, duplicate product identifiers, empty operation/kind/subject declarations, or an attempt to advertise provider activation, operational availability or customer-data retention causes registry validation to fail. The endpoint returns defensive copies of all public arrays.

This capability contract is part of implementation batch 6. It does not activate a provider, alter the production no-persistence gate, enable a country route or claim any product is ready for production.


## Provider orchestration and routing policy

For a live country/product route, `approvedAdapterKeys` is an ordered policy list. MTS evaluates adapters in that declared order and selects the first adapter that is enabled and matches the country, product, assurance level and exact requested verification kind. The runtime registration order cannot silently change the provider selected for a jurisdiction.

This ordering is not an automatic fallback after a provider failure. A provider execution failure returns a normalized error; MTS does not retry another provider unless a future explicit policy and idempotency-safe contract authorize that behavior. This avoids duplicate or conflicting verification submissions. Country policy remains the authority for provider priority, and every candidate must still satisfy all approval and capability checks.

This routing behavior is part of Batch 7 implementation. It does not activate any adapter or change the current no-live-routes-by-default posture.


## Implementation batches 6–10 — current engineering boundaries

- **Batch 6 — architecture/capabilities:** the capability registry is validated at module initialization. Each product publishes a least-privilege scope, subject types, evidence policy and explicit consent/provider/country approval gates. Provider activation and operational availability remain hard-coded off until a separately reviewed release mechanism exists.
- **Batch 7 — API/orchestration:** country policy controls deterministic provider priority. The service does not silently retry a second provider after a failed submission. Transaction amounts remain decimal strings and are validated without floating-point conversion.
- **Batch 8 — documents/evidence:** PDF parsing, PNG scanline reconstruction and full baseline/progressive JPEG pixel decoding run in a disposable bounded process. The JPEG decoder is pinned to `@jsquash/jpeg@1.6.0` (MozJPEG WebAssembly); decoded pixels are discarded immediately. This is not malware scanning, document-authenticity verification or liveness determination. Independent fuzzing, reproducible build/provenance review and security sign-off remain outstanding.
- **Batch 9 — privacy/statelessness:** response caching is disabled; source-level architecture tests prohibit database, cache, object-storage and durable filesystem dependencies. Best-effort cleanup traverses ordinary objects, arrays, typed arrays, ArrayBuffers, Maps and Sets for request, provider and native-stage output graphs.
- **Batch 10 — personal identity:** age, address, phone and email checks accept only evidence-free individual-subject requests with explicit consent and opaque customer-owned references. Provider reason codes are allowlisted; arbitrary provider text is never copied into the result.

These controls reduce exposure but do not guarantee physical erasure of immutable JavaScript strings or managed-runtime copies. They also do not establish provider qualification, country approval, legal basis, operational readiness or production approval. MTS remains disabled for production verification under the current no-persistence release policy.


The isolated document decoder qualification gate and its acceptance criteria are maintained in [DOCUMENT-PROCESSING-QUALIFICATION.md](./DOCUMENT-PROCESSING-QUALIFICATION.md). Third-party decoder licensing is recorded in [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md). The implementation now exercises real baseline and progressive JPEG decoding, but the overall gate remains open pending adversarial qualification and independent review.


The customer-owned Smile ID callback receiver, durable correlation, replay and idempotency contract is documented in [customer-callback-receiver-contract.md](./docs/customer-callback-receiver-contract.md). MTS deliberately does not host or persist callback state.


The current Smile ID public document catalogue and the separate partner-account activation evidence required for the eight-country cohort are recorded in [SMILE-ID-PARTNER-COVERAGE-QUALIFICATION.md](./SMILE-ID-PARTNER-COVERAGE-QUALIFICATION.md). The deterministic 256-case JPEG mutation regression is in `src/jpeg-adversarial-corpus.test.ts`; it is not a substitute for coverage-guided fuzzing or independent parser review.
