# MTS customer-owned source-data resolution boundary

**Status:** Proposed; not implemented or approved for runtime use  
**Scope:** Provider-neutral orchestration for checks that require source attributes not present in the public MTS request  
**Decision owner:** Metadusk Identity architecture and security review

## Context

MTS is a stateless, provider-independent verification service. The public request carries an opaque customer-owned subject reference, country, product kind and consent metadata. It must not accept raw government ID numbers or customer identity records merely to satisfy a provider-specific API.

Smile ID Basic KYC V1 is a provider adapter that requires a country, ID type and ID number. Its existing client accepts those values and returns a normalized result. That client must not be wired directly to the public request because the public request deliberately contains no ID number.

MTS must not create an identity database, retain evidence, cache source records, or become the customer's system of record. The customer remains the authority for the subject, consent, source records and durable verification decision.

## Decision proposed

Introduce a **customer-controlled, tenant-bound source resolver** as a private server-to-server integration seam. It is not part of the public verification request schema and is not a general-purpose customer data ingestion API.

1. The integrator submits the existing public request with its opaque subject reference and consent.
2. MTS authenticates the tenant and validates product, country, consent, route and scope gates before resolution.
3. A resolver endpoint and authentication material are provisioned out-of-band in trusted tenant runtime configuration. The request cannot supply or override a resolver URL, credential, header or callback destination.
4. MTS sends a minimal resolution request containing a random one-time resolution ID, opaque subject reference, requested attribute set, product, country, consent timestamp and notice version. It does not send a provider name or ask the resolver to return unrelated profile data.
5. The customer-controlled resolver authenticates MTS, verifies that the tenant owns the reference and that the recorded consent authorizes this specific purpose, then returns only the allowlisted attributes required for the selected route.
6. MTS validates the response against a strict product/provider input schema and immediately passes the values to the selected internal provider adapter in the same request lifecycle.
7. The provider adapter returns a provider-neutral normalized result. MTS discards the resolver response, provider request and raw provider response on completion or failure.
8. The customer receives only the normal MTS result and remains responsible for durable correlation, audit, retention, deletion, appeals and downstream decisions.

This is a proposed interface boundary, not permission to activate any resolver, provider, country or production route.

## Data minimization and protocol requirements

- Attribute allowlists are product- and route-specific. Basic KYC may require only `countryCode`, `idType` and `idNumber`; optional comparison fields must be requested only where the approved provider route requires them.
- Never request a complete customer profile, identity-document image or biometric unless a separately approved product contract explicitly requires it.
- Resolver response must be bounded by a small configured byte limit, strict content type, strict UTF-8/JSON parsing, schema validation, duplicate-key rejection where supported, and a short timeout.
- Reject redirects. Use authenticated TLS server-to-server transport; credentials are selected from trusted tenant configuration, never caller input.
- Bind each response to the one-time resolution ID, tenant, subject reference, product, country, consent record and expiry. Reject replay, stale responses, mismatches and extra fields.
- Require a purpose-specific consent assertion and ensure the customer resolver re-checks the consent record at resolution time. Consent captured in the MTS request is not proof that the customer's own consent record is valid.
- Do not put source attributes in URLs, query strings, logs, traces, metrics, exception messages, callback payloads, analytics or support telemetry.
- Do not persist resolver requests/responses, provider payloads, evidence, or raw identifiers. No database, queue, object store, cache, filesystem spool or process-restart recovery is introduced.
- Clear mutable buffers and object graphs best-effort in `finally` blocks. Document that JavaScript strings and managed-runtime copies cannot be guaranteed physically erased.
- On timeout, unavailable resolver, invalid response, consent mismatch, or schema mismatch, fail closed with a generic normalized error. Do not fall back to a second resolver or provider automatically.
- Apply strict per-tenant rate/concurrency limits and an overall request deadline. Existing process-local limits are not fleet-wide quotas or durable replay protection.
- Resolver access must be least-privilege and restricted to the tenant's own subjects. The resolver must not be able to choose a provider or change MTS routing policy.

## Provider adapter boundary

The resolver is a source-data authority, not a verification provider. The provider adapter remains responsible for:
- provider-specific request construction, signing and endpoint selection;
- country/ID-type activation checks;
- provider response signature and correlation validation;
- strict result-code normalization; and
- removal of provider-specific fields from the MTS result.

For Smile ID Basic KYC, the raw ID number must exist only transiently between successful resolver validation and completion of the provider request. It must never enter the public MTS request/response type, SDK, persistent state or customer callback. The Smile ID client must not log or return it.

A resolver must not be allowed to claim that an identity is verified. Only a qualified provider adapter and MTS policy can produce a normalized verification outcome.

## Alternatives considered

### Customer calls the provider directly

This preserves a clean MTS boundary but makes each customer integrate and secure every provider independently. It is suitable where customers already have their own provider contract and do not need MTS provider orchestration. It does not satisfy the intended MTS-managed provider adapter use case.

### Customer sends raw attributes in the MTS request

Rejected. It expands the public contract, increases exposure across SDKs, API gateways and request-processing layers, and undermines the opaque-reference boundary.

### MTS-owned identity database or durable resolver cache

Rejected. It makes MTS a new identity-data custodian, adds retention/deletion and breach obligations, and conflicts with the stateless/no-persistence architecture.

### Provider receives only the opaque subject reference

Not sufficient for providers such as Smile ID Basic KYC that require the actual national identifier. An opaque reference is meaningful only to the customer or a specifically authorized customer-controlled resolver.

## Security and privacy gates before implementation

- Threat model covering tenant isolation, SSRF, resolver endpoint takeover, credential rotation, replay, confused-deputy attacks, consent revocation, response substitution, timing and denial of service.
- SSRF controls: resolver destinations must be provisioned and allowlisted by trusted operations; reject loopback, link-local, private and metadata-service destinations unless an explicitly reviewed private network route is configured; pin DNS resolution safely and revalidate redirects (which should be rejected).
- Independent review of the tenant configuration model, authentication, schema validation, redaction and memory lifecycle.
- Data protection assessment and customer contract language establishing controller/processor roles, purpose limitation, lawful basis, retention and deletion responsibilities.
- Provider contract and country/ID-type entitlement checks remain separate. A public catalogue entry or customer resolver response does not prove provider entitlement.
- Staging tests with synthetic identifiers only; production credentials and live identity data are not required for interface qualification.
- The production no-persistence release gate remains unchanged. No provider, resolver, country route or verification POST endpoint may be activated by this ADR.

## Consequences

MTS can orchestrate provider-specific checks without becoming the source of identity records or changing its public opaque-reference contract. Customers retain authority over identity data and durable records. The trade-off is an additional customer-operated server-to-server dependency, which must be available and secure at verification time.

## Implementation sequence if separately approved

1. Define versioned resolver request/response schemas and attribute allowlists.
2. Threat-model and independently review tenant-bound endpoint configuration and authentication.
3. Implement a resolver client with bounded transport, strict validation, cancellation, redaction and best-effort cleanup; keep it unregistered by default.
4. Add synthetic tests for tenant/subject/product/country/consent binding, replay, malformed/oversized responses, redirects, timeouts, cancellation and secret/data leakage.
5. Add a provider-neutral orchestration seam that accepts only the validated ephemeral result.
6. Add Smile ID Basic KYC as one adapter consumer without changing the public MTS contract.
7. Keep all routes disabled until legal, provider, security, operational and explicit release approvals are independently recorded.

## Non-goals

- Building a customer identity database, KYC dashboard, end-user portal or consent UI.
- Copying Smile ID's private customer database, account model or commercial workflows.
- Exposing Smile ID identifiers, result codes, callbacks or credentials through MTS.
- Claiming production readiness, partner activation or country coverage.
- Changing DII, the public MTS request schema, the production no-persistence gate or infrastructure.
