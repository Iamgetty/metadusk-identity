# Customer provider boundary

## Contract rule

Customers integrate only with Metadusk Identity (MTS). Upstream identity, document, biometric, screening and transaction-verification providers are private implementation dependencies selected and operated by MTS. Provider names, logos, domains, API paths, credentials, tokens, job/user identifiers, callback formats, result codes and provider-specific errors must never appear in customer-facing MTS pages, public API responses, SDK types, integration guides, generated examples or customer support instructions.

## Request and result boundary

1. Customer backend authenticates to MTS and submits the versioned MTS request schema.
2. MTS validates tenant authorization, consent, product, country, evidence policy and route approvals.
3. MTS selects an approved internal adapter using trusted server-side configuration.
4. The adapter communicates with its upstream provider using server-held credentials and fixed HTTPS destinations.
5. MTS validates and rebuilds the adapter output using the allowlisted MTS outcome and reason-code vocabulary.
6. MTS returns only the MTS response contract. The public checks source provider value is the constant metadusk-identity; internal adapter keys are never serialized.
7. Provider failures become generic MTS errors. Raw provider response bodies, headers, tokens and exception text are discarded and must not be logged.

## Asynchronous events

Asynchronous customer callbacks are implemented behind the MTS-owned callback boundary but remain disabled in the current release pending partner-account qualification, independent network/security review and explicit release approval. When separately enabled, the flow is:

- MTS creates the upstream job with a callback destination owned by MTS, never the customer.
- MTS authenticates and validates the upstream callback privately.
- MTS validates the opaque customer correlation value and event semantics without creating durable MTS state.
- MTS maps the event to a versioned, provider-neutral MTS event schema.
- MTS forwards only that normalized event to the customer's configured callback destination.
- The customer owns durable job correlation, idempotency, replay protection, final decisions and audit records.

Customers must never receive upstream callback payloads or need to implement an upstream provider's signature, retry or event semantics. The synthetic end-to-end test covers the request-to-callback boundary using fake upstream and customer transports; no real provider job is submitted.

## Adapter and provider replacement

Provider selection is server-side and statically registered through reviewed adapters. Adapter keys, endpoint allowlists, credential references, protocol details and qualification records are internal configuration. Replacing an upstream provider must not require a customer API, SDK, schema or application change. Route changes remain disabled until the applicable country, product, security, privacy, operational and contractual approvals are complete.

## Statelessness and data handling

MTS customer-installed runtime remains headless, stateless and database-free. Requests, evidence, credentials, upstream responses and normalized results are transient in memory only. MTS must not create durable queues, callback stores, idempotency tables, evidence stores, result caches or customer audit records. Customers retain their own durable records. Best-effort memory cleanup is not a guarantee of physical zeroization in a managed runtime.

## Release checks

Automated contract tests must assert that:

- serialized success responses contain no internal adapter key or upstream provider identifier;
- public errors never contain provider exception messages, headers, tokens, endpoint details or raw response content;
- customer docs and SDKs contain no upstream provider-specific integration instructions;
- asynchronous callbacks remain unavailable until the MTS relay and applicable activation gates are approved;
- provider replacement leaves the customer-facing contract unchanged;
- production routes remain disabled until all route and release gates are approved.
