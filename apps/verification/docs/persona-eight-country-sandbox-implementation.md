# Persona eight-country sandbox integration

## Metadusk Identity architecture: headless and stateless

**Non-negotiable platform requirement:** Metadusk Identity is headless identity infrastructure, not a customer-facing identity product. It exposes APIs and authenticated machine-to-machine interfaces only. It must not require, host, embed, or redirect customers to a Metadusk Identity frontend, dashboard, hosted verification page, or provider-branded interface.

**Statelessness requirement:** Metadusk Identity must not become the system of record for customer identity profiles, verification sessions, or product-level verification decisions. It must not persist customer identity payloads, provider request/response bodies, or verification state in an application-owned database, cache, local file, or durable session store. Request-scoped memory needed to validate and transmit a request is transient and must be cleared where practical. Runtime configuration and cryptographic keys are infrastructure configuration, not customer identity state.

The consuming Metadusk product remains responsible for collecting identity information, obtaining consent, retaining its own product records where appropriate, presenting progress, and deciding how to act on provider-neutral outcomes. Metadusk Identity processes an authenticated request, performs the permitted provider operation, and returns or relays a provider-neutral result. Correlation must use opaque references and self-contained authenticated/encrypted state where necessary; it must not create a hidden customer identity database or session store.

This requirement also applies to Persona integration: Persona is called server-to-server as an invisible database-verification source. Persona's hosted UI, Inquiry screens, templates, SDKs, branding, and customer redirects are prohibited.


## Product architecture: Persona is an invisible backend provider

**Non-negotiable product requirement:** Persona is never exposed to Metadusk customers. Metadusk owns the entire identity experience: screens, data collection, consent, validation, progress, errors, review state, and final customer-facing decision. Do not embed Persona UI, redirect to Persona, expose Persona branding, or require customers to interact with a Persona Inquiry or Template.

The selected integration is Persona's **Transactions API with Database Verification**:
1. Collect identity details in Metadusk's own UI and backend.
2. Submit the minimum required identity attributes server-to-server to Persona's Transactions API.
3. Persona runs the configured Database Verification workflow against the authoritative data sources available for the submitted country.
4. Receive the signed `transaction.status-updated` webhook (or use a controlled API read/reconciliation path).
5. Translate the provider result into Metadusk's provider-neutral verification state and make the customer-facing decision inside Metadusk.

Persona's Transaction API is the backend-only integration method; it is not a customer-facing transaction screen. The Transaction Type ID is provider-side workflow/schema configuration, not a customer template and not a transaction record that must be manually created per customer. Each actual verification attempt is created by Metadusk through the API. The configured Transaction Type and Workflow must exist in the Persona organisation before the API can run the database checks.

**Explicitly out of scope:** Persona Inquiries, Inquiry Templates, hosted/embedded flows, Persona mobile SDKs, Persona-hosted collection screens, and any Persona customer redirect. Do not implement or merge the separate Dynamic Flow experiment.

This integration verifies submitted identity attributes against Persona's configured authoritative database sources. It is not a general-purpose unrestricted query into every national identity registry. Available sources, fields, matching thresholds, and supported countries are determined by Persona's contracted coverage and configured workflow.


## Scope

Metadusk Identity owns the country routing, normalized identity profile, field mapping, request validation, callback-state correlation, webhook verification, and country readiness gates for this initial scope:

| Country | ISO 3166-1 alpha-2 | Local profile state |
|---|---|---|
| Nigeria | NG | not_assessed |
| Kenya | KE | not_assessed |
| South Africa | ZA | not_assessed |
| Ghana | GH | not_assessed |
| Egypt | EG | not_assessed |
| Uganda | UG | not_assessed |
| Rwanda | RW | not_assessed |
| Senegal | SN | not_assessed |

This is an implementation scope, not evidence that Persona's Database Verification product or matching data sources support these countries. No country is qualified by being present in this list.

## Persona API contract (API version 2026-09-29)

Persona's Database Verification via API guide documents:

- Sandbox transactions are created using the sandbox API key.
- Create a transaction with `POST https://api.withpersona.com/api/v1/transactions`.
- The request's `data.attributes` includes `transaction_type_id`, `reference_id`, and `fields`.
- `reference_id` is the caller's correlation identifier.
- The documented field names include:
  - Required in the guide's example schema: `name_first`, `name_last`, `birthdate`, `address_street_1`, `address_city`, `address_postal_code`, `address_subdivision`, `address_country_code`, and `tax_identification_number`.
  - Optional in the guide: `name_middle`, `address_street_2`, `document_number`, `email_address`, and `phone_number`.
  - Sandbox-only test control: `debug`, with `passed` or `failed`.
- Persona states that required and optional inputs depend on the configured requirements for each country. The actual country-specific set must therefore be recorded from the configured workflow/account, not inferred from this generic field list.
- The transaction type ID is required. The API guide says the organisation must have the requisite transaction type and workflow configured and directs customers to their Persona team for support. The account's statement that dashboard transaction records do not need to be created manually does not remove the API's transaction-type requirement.

Official references:
- https://docs.withpersona.com/2026-09-29/integration-guide-database-verification-via-api
- https://docs.withpersona.com/2026-09-29/transactions
- https://docs.withpersona.com/2026-09-29/api-reference/transactions/

## Country mapping policy

The internal canonical identity attributes are provider-neutral. Each country mapping must be a reviewed translation from those attributes to the exact Persona field names accepted by the configured transaction type.

For each of NG, KE, ZA, GH, EG, UG, RW, and SN, record these values only after verifying them against the sandbox account's configured workflow or a successful synthetic API response:

1. Exact transaction type ID for the Database Verification workflow.
2. Exact required fields for that country.
3. Optional fields accepted by that country's workflow.
4. Whether a national identifier is required, its exact Persona field name, and the verified identifier type/format.
5. Address/subdivision requirements and accepted formats.
6. Synthetic sandbox test fixture instructions and expected outcomes.
7. Confirm the country workflow performs backend database matching only. Persona UI fallback inquiries are prohibited for Metadusk.

Do not use national identifiers such as NIN, BVN, Ghana Card, Kenyan ID, or other country-specific identifiers as assumptions. The identifier mapping must be based on Persona's country-specific workflow requirements. Do not put real identity data in tests, logs, or the evidence register.

The protected runtime configuration must contain exactly one country mapping per country, a real transaction type ID, and the exact reviewed field mapping. Keep `enabled: false` and each qualification at `not_assessed` until the evidence gate is met. Placeholder IDs or guessed field mappings are not deployable configuration.

## Transaction submission idempotency boundary

The transaction client derives Persona's optional `Idempotency-Key` deterministically from the Transaction Type ID and the exact encrypted `reference_id`. Replaying the same immutable request therefore reuses the same key. A newly constructed callback-state token has a fresh encryption nonce and is a different request identity, so this mechanism does not deduplicate a higher-level resubmission that rebuilds the token. The transport deliberately performs one POST and no automatic retries.

Before adding automatic retries or claiming end-to-end duplicate prevention, the service needs a stable operation identity and a way to reuse the exact prepared request across attempts. The current no-persistence design does not provide that guarantee. Keep automatic retries disabled; treat ambiguous network timeouts as unresolved until the original webhook or a separately approved reconciliation process establishes the outcome.

## Webhook contract

Persona recommends the `transaction.status-updated` event for determining the transaction outcome. The documented status values include:

- `created`
- `approved`
- `declined`
- `needs_review`
- `errored`
- `pending_fallback_inquiry` is a provider configuration exception for Metadusk: the customer-invisible database-only workflow must not hand off to Persona UI. Never expose its inquiry ID or redirect the user.

The current relay normalizes `pending_fallback_inquiry` to `processing` / `pending`; it does not treat the event as approval or rejection. Operations must investigate and correct the Persona workflow configuration; Metadusk must not surface a Persona inquiry.

Webhook processing must:

- Verify `Persona-Signature` against the raw request body using HMAC-SHA256 and the webhook secret.
- Parse every space-separated signature set and accept a matching `v1` signature from any currently active secret during rotation.
- Validate the timestamp and apply a bounded replay window.
- Preserve a stable opaque event ID so downstream consumers can deduplicate redeliveries.
- The current verification service is deliberately no-persistence and has no durable webhook inbox/replay ledger. It therefore does **not** claim exactly-once processing or durable internal deduplication; customer callback consumers must deduplicate on `x-metadusk-event-id`. A durable inbox/outbox and per-transaction event ordering gate are required before enabling production webhook delivery.
- Not assume event delivery order; use the event's `created-at` value where ordering matters. The current relay validates event age but does not persist a last-seen timestamp, so it does not yet reject older-but-valid events after a newer event.
- Return a successful 2xx response quickly and move longer processing to the asynchronous callback path.

Official references:
- https://docs.withpersona.com/webhooks
- https://docs.withpersona.com/webhooks-best-practices

## Implementation note

The current versioned Create a Transaction API reference uses kebab-case top-level attributes `transaction-type-id` and `reference-id`. The Database Verification integration guide shows snake_case in its example, so the documentation is inconsistent on this point. The implementation follows the endpoint-specific Create a Transaction reference for the top-level JSON:API attributes; the keys inside `fields` remain the exact configured custom field names (the Database Verification guide illustrates snake_case field names). The `Key-Inflection` header controls response casing.

## Qualification states

The existing readiness state machine remains authoritative:

- `not_assessed`: no account-specific evidence.
- `coverage_confirmed`: product, country, transaction type, field requirements, and sandbox availability are evidenced for that country.
- `sandbox_qualified`: a synthetic transaction and authenticated webhook have passed the complete staging test sequence for that country.
- `production_approved`: separate production legal, privacy, security, provider-contract, and operational approvals are complete.

A generic Persona API key or webhook menu does not qualify a country. Sandbox qualification for all eight countries is required before the existing all-country sandbox activation gate can open. Production remains a separate approval decision.

## API-only integration mode and identifier distinction

Persona documents an API-only integration mode for Enterprise plans. It does not require Metadusk to create or maintain a Persona-hosted Inquiry UI flow. The recommended backend flow is to submit a Transaction through the Transactions API and consume the transaction status webhook (or poll the API).

There are two different identifiers and they must not be conflated:

- A **Transaction record ID** (returned by Persona after a successful create request) identifies one verification attempt. Metadusk does not need to pre-create this record in the Dashboard; Persona creates it in response to the API request.
- A **Transaction Type ID** identifies the configured verification workflow/schema used by the create request. Persona's documented Create a Transaction contract requires this value in `data.attributes.transaction-type-id`. It is configuration metadata, not a pre-existing transaction record.

Therefore, the integration is API-driven and does not depend on manually creating transaction records. The current client correctly creates the transaction record through the API. It still accepts the configured Transaction Type ID as protected runtime configuration because the published API contract requires it. No Transaction Type ID is hardcoded or fabricated.

Persona's API introduction states that API-only integration is available on Enterprise plans and recommends Transactions to trigger subsequent verifications/reports through Workflows. This implementation remains on the documented Transactions API path for the Database Verification product. It does not silently substitute an Inquiry Template ID or an undocumented direct-verification endpoint.

Official references:
- https://docs.withpersona.com/2026-09-29/api-introduction
- https://docs.withpersona.com/2026-09-29/api-reference/transactions/create-a-transaction
- https://docs.withpersona.com/2026-09-29/integration-guide-database-verification-via-api

## No manual dashboard record prerequisite

The application can create transaction instances through the Transactions API. Metadusk does not need an operator to manually create a transaction record for each user in the dashboard. However, the API still requires a configured transaction type and associated workflow. The absence of dashboard transaction records is not a blocker; the absence of the configured transaction type/workflow is.

## Current state

- Sandbox API and webhook dashboard access: operator-reported available.
- Eight-country internal scope: defined.
- Country-specific Persona workflow IDs and matching requirements: not verified.
- Country-specific field mappings: not yet approved.
- Country qualification: all eight remain `not_assessed`.
- Sandbox activation: disabled.
- Production activation/deployment: not authorized.


## Implemented internal eight-country defaults

The source module `src/persona-country-defaults.ts` now provides a typed, isolated mapping for all eight MTS launch countries from the organisation's configured Persona Transaction Type ID. It uses the field keys documented in Persona's Database Verification API guide:

| Internal attribute | Persona field |
|---|---|
| givenName | `name_first` |
| middleName | `name_middle` |
| familyName | `name_last` |
| dateOfBirth | `birthdate` |
| addressLine1 | `address_street_1` |
| addressLine2 | `address_street_2` |
| addressCity | `address_city` |
| addressRegion | `address_subdivision` |
| addressPostalCode | `address_postal_code` |
| addressCountryCode | `address_country_code` |

The baseline required set is given name, family name, date of birth, and address country code. Address components are mapped when present. Persona's guide says requiredness is controlled by the country-specific configured workflow; this baseline is a software mapping default, not a claim that Persona accepts or can verify every field in every country.

The defaults intentionally do not map a national identifier to `tax_identification_number` or `document_number` without a matching Transaction Type field schema. This prevents semantically incorrect identifiers from being submitted.

## Country-specific public documentation found

Persona publishes off-the-shelf Database Verification input guidance for these initial launch countries:

| Country | Published default input groups |
|---|---|
| Nigeria (NG) | Name, birthdate, national ID (Driver's License, Voter Identification Number, BVN, NIN, or VNIN), address |
| Kenya (KE) | Name, birthdate, national ID (Kitambulisho, Passport Number, or Alien Card Number), address |
| South Africa (ZA) | Name, birthdate, South African Identification Number, address |

For Ghana (GH), Egypt (EG), Uganda (UG), Rwanda (RW), and Senegal (SN), this implementation does not invent country-specific national identifier rules. The same provider-neutral profile and documented common API field mapping is prepared, while national identifier mapping remains absent until the actual Transaction Type field schema and the Persona account's coverage details identify the accepted provider field and identifier types.

Public country references:
- Nigeria: https://help.withpersona.com/articles/4mqz5Maigq6eNmOmyK6JGT/
- Kenya: https://help.withpersona.com/articles/2gTrt2bnoBlFumtloD1c6s/
- South Africa: https://help.withpersona.com/articles/qQoTTJj7lgX8nJD9YHck5/

The general Persona Database Verification guide says the absolute minimum is two of full name, national ID (where available), birthdate, address, phone, and email. Country-specific minimums and match requirements vary. The default country articles above describe four input groups for their respective off-the-shelf templates.

## API-driven transaction type schema

Persona's Retrieve a Transaction Type endpoint returns the configured Transaction Type ID and its `field-schemas`, including each field's key, type, and required flag. This is the authoritative way to validate the organisation's configured field keys before sending transactions:

`GET https://api.withpersona.com/api/v1/transaction-types/{transaction-type-id}`

The current public API reference documents retrieval by known ID; it does not document a list-all-transaction-types endpoint. The integration therefore accepts the real organisation-specific Transaction Type ID through protected configuration and must validate its returned schema before enabling submissions. No sample/documentation ID is used as a real credential.

Official reference:
- https://docs.withpersona.com/2026-09-29/api-reference/transaction-types/retrieve-a-transaction-type

## Current implementation boundary

- Eight internal country route mappings are now defined in code using Persona's documented common field vocabulary.
- A shared configured Transaction Type ID can be used when its schema and Workflow support country routing; separate IDs remain possible in protected per-country configuration.
- No national identifier field is guessed.
- All country qualification states remain `not_assessed`.
- Sandbox activation remains disabled until each country passes synthetic transaction and signed webhook qualification.


## Runtime configuration for the shared Transaction Type path

The runtime can now compose the eight default country adapters without a country JSON file when these two values are supplied by protected server configuration:

- `METADUSK_PERSONA_SANDBOX_TRANSACTION_TYPE_ID`: the organisation's actual sandbox Transaction Type ID (for example, an ID beginning with `txntp_`; never use a documentation sample).
- The sandbox API key is passed to the runtime from protected secret storage as the in-memory API-key override; it is not read from a customer request or written to the country configuration.

This defaults path always creates eight **disabled** adapters. It does not bypass country qualification or enable API submissions. The full owner-protected country configuration file remains available for per-country Transaction Type IDs, custom field mappings, and qualification evidence. Do not store the sandbox API key in source control or expose it in logs.


## Implemented read-only Transaction Type preflight

The sandbox API client now has a read-only retrieval path for the documented endpoint:

`GET https://api.withpersona.com/api/v1/transaction-types/{transaction-type-id}`

The request uses the sandbox credential, fixed Persona HTTPS origin, DNS/IP-pinned TLS transport, bounded response consumption, timeout/cancellation handling, and generic errors. It does not follow redirects or perform retries. The returned JSON:API `field-schemas` are normalized to field key, type, and required flag.

`validatePersonaCountryMappingAgainstTransactionType` verifies each country map against that retrieved schema. It rejects absent fields, incompatible types, duplicate/malformed schema entries, and provider-required fields that are not mapped. `validatePersonaCountryMappingsWithRetriever` provides an explicit preflight for exactly eight country mappings and retrieves each distinct Transaction Type only once.

This preflight is an explicit operator/staging action; it is not run during application startup or on a production request. No API request has been made against the operator's Persona account in this implementation session, so the actual account schema remains unverified. All routes remain disabled and all country readiness states remain `not_assessed`.

Automated tests were added for response normalization, malformed responses, cancellation, schema compatibility, missing fields, required fields, and shared-Transaction-Type preflight. The full verification-service CI workflow passed on commit `6bf08cf65561532d866b8cac70c3c34909fd1f45` (Node 24 typecheck, no-persistence checks, compilation, and all service tests). This validates the implementation against synthetic/local fixtures only; it does not establish a successful request to the operator's Persona sandbox or country coverage.


## Webhook status handling update

The event normalizer accepts Persona's documented `pending_fallback_inquiry` status defensively. The Metadusk callback maps it to `processing` / `pending` without forwarding the provider inquiry ID or any customer redirect. This state is an operational configuration exception, not an alternate user journey; the backend-only workflow must be corrected before country qualification.


## Webhook retry budget and persistence boundary

Persona's current webhook quickstart documents a five-second acknowledgement window and up to seven additional delivery attempts with exponential backoff when a 2xx response is not received. The current ingress keeps its customer relay timeout below that acknowledgement budget and returns a retryable 503 when the customer destination is unavailable. It must not return 2xx before the synchronous relay succeeds because this runtime has no durable queue to take ownership of later delivery.

Persona also explicitly warns that deliveries can arrive out of creation order. The event's `data.attributes.created-at` is the provider ordering timestamp; the signature timestamp is only the request-authentication/replay-window timestamp and must not be used as event ordering data.

**Current no-persistence boundary:** the service validates event age and emits a stable opaque event ID, but it cannot persist a processed-event ledger, a last-applied timestamp, or a retry/outbox record. Therefore:
- duplicate deliveries may cause repeated customer callbacks;
- an older but still fresh event may be relayed after a newer event;
- customer consumers must deduplicate using `x-metadusk-event-id`;
- this service must not claim exactly-once delivery, durable retry, or monotonic transaction state.

**Required stateless production webhook contract:** do not add an inbox, outbox, event ledger, customer session store, or any other durable state to Metadusk Identity. Production webhook delivery can be qualified only with an explicit consumer contract: the consuming Metadusk product must persist its own product-level verification state, deduplicate repeated callbacks using `x-metadusk-event-id`, and apply updates monotonically using the provider event `occurredAt` timestamp for the relevant correlation ID. The Metadusk Identity relay remains synchronous and stateless: it returns 2xx only after the consumer acknowledges successful receipt; otherwise it returns a retryable failure so Persona can redeliver. The consumer must be idempotent because duplicate deliveries are expected. This preserves the platform's stateless boundary while assigning durable business state to the consuming product. No persistence exception is permitted in Metadusk Identity.

Persona references:
- https://docs.withpersona.com/2026-09-29/quickstart-webhooks
- https://docs.withpersona.com/2026-09-29/webhooks-best-practices
