# Persona API + Inquiry integration

## Decision

The active Persona integration for Metadusk Identity is **API-created Inquiries + signed webhooks**. Do not implement the superseded Transaction/Transaction Type or transactionless Workflow experiments as the active route.

Persona is a backend provider. Metadusk owns the customer experience and collects consent and identity data in its own product. Do not expose Persona branding, hosted pages, Inquiry UI, SDKs, or redirects to customers.

## Architecture

1. The consuming Metadusk product collects and validates identity information and consent in its own experience.
2. Metadusk Identity creates a Persona Inquiry server-to-server with `POST https://api.withpersona.com/api/v1/inquiries`.
3. The request uses the configured Inquiry Template ID (`itmpl_...`), an opaque `reference-id`, and only the fields supported by that configured template.
4. Persona sends signed Inquiry events to `POST /internal/persona/webhooks`.
5. Metadusk verifies the signature against the original raw request bytes before parsing JSON.
6. The Inquiry webhook parser validates the event and joins the Inquiry's `relationships.verifications.data` references to the corresponding `payload.included` Verification resources.
7. Metadusk relays a provider-neutral `verification.updated` event to the consuming product.

Persona documents the Inquiry create endpoint and the JSON:API request shape. The configured template defines which fields are accepted; field names and required values must not be guessed.

## Provider outcome rules

Inquiry lifecycle and identity-check outcomes are distinct. The service must not treat `completed` as approval.

- `inquiry.approved` maps to `approved` only when the Inquiry references at least one Verification, every referenced Verification is present in the webhook's `included` array, and every related Verification has status `passed`.
- An approved Inquiry with missing, failed, canceled, or otherwise incomplete Verification evidence maps to `inconclusive`.
- `inquiry.declined` maps to `rejected`.
- `inquiry.marked-for-review` maps to `review_required`.
- `inquiry.failed` and `inquiry.expired` map to `inconclusive`.
- Created, started, transitioned, completed, and other non-decision lifecycle events remain `pending` / `processing`.

Persona's documented Inquiry statuses are `created`, `started`, `pending`, `completed`, `failed`, `approved`, `declined`, and `expired`. Verification statuses include `passed`, `failed`, and `canceled`. Related resources appear under the webhook event's `payload.included` array when configured in the webhook allowlist.

## Webhook security and delivery

- Verify `Persona-Signature` over the original raw request body using HMAC-SHA256 before JSON parsing.
- Enforce a bounded body size, timestamp freshness window, strict JSON:API shape validation, and generic errors.
- Support the configured active signing secrets during controlled key rotation.
- Use the stable hashed Persona event ID as the downstream event ID.
- Persona may deliver events out of order and retries unsuccessful deliveries. This service currently has no durable webhook inbox, replay ledger, or event-order store because of the strict no-persistence requirement. Therefore, it does not claim exactly-once processing or durable internal deduplication. The consuming product must deduplicate on `x-metadusk-event-id`.
- Do not add durable identity payload storage or an event ledger without a separately approved architecture change.

## Statelessness and privacy

Metadusk Identity must not become the system of record for customer identity profiles, Inquiry payloads, verification sessions, or product-level decisions. Do not persist customer identity data, Persona request/response bodies, or verification state in an application database, cache, local file, or durable session store. Use request-scoped memory and opaque encrypted callback state only where required; clear sensitive buffers where practical.

The consuming product remains responsible for its own customer records, consent records, progress display, and final product decision.

## Country scope and readiness

The initial engineering qualification cohort is:

| Country | Code | Readiness |
|---|---|---|
| Nigeria | NG | not_assessed |
| Kenya | KE | not_assessed |
| South Africa | ZA | not_assessed |
| Ghana | GH | not_assessed |
| Egypt | EG | not_assessed |
| Uganda | UG | not_assessed |
| Rwanda | RW | not_assessed |
| Senegal | SN | not_assessed |

This list is a planning scope only. It is not evidence that Persona supports the required Inquiry template, Verification types, data sources, or matching behavior in any of these countries. Country routes remain disabled until the exact configured template fields and supported verification capabilities are qualified. Never infer national identifier fields or country capabilities.

## Repository implementation status

Implemented on PR #188:

- Sandbox-only server-side Inquiry API client with a fixed Persona origin, pinned HTTPS transport, bounded request/response handling, strict resource validation, and deterministic idempotency key.
- Strict Inquiry webhook event normalizer for documented event names and statuses.
- Related Verification resource correlation using the Inquiry relationship and webhook `included` resources.
- Signed webhook ingress dispatch to the Inquiry normalizer and provider-neutral callback relay.
- Approval gating requiring complete, passing linked Verification resources.
- A provider adapter that builds API Inquiry input from explicitly configured `itmpl_` template IDs and template-specific field names; it is disabled by default and has synthetic field-mapping and request-validation tests.
- Persona Transaction adapter composition has been removed from the active runtime loader. Legacy Transaction configuration is rejected rather than creating Transactions.
- API-created Inquiry client and adapter are now composed from the protected `METADUSK_PERSONA_INQUIRY_CONFIG_FILE` plus the sandbox API key supplied by the AWS Secrets Manager loader.
- The composed adapter is registered in the same authenticated asynchronous provider execution path used by the service, so its `submitAsync` implementation creates the Inquiry through the pinned Persona API client and the existing signed webhook ingress relays the resulting decision.
- Runtime composition rejects missing credentials, malformed/unknown config fields, duplicate country mappings, and any config attempting to set `enabled: true`. All Persona Inquiry adapters remain disabled until country/template qualification and a separately reviewed activation change.

Still required:

- Add a complete synthetic end-to-end test covering authenticated request → mocked Inquiry creation transport → signed webhook → provider-neutral callback. Current tests separately cover the adapter/runtime composition and webhook dispatch; they do not yet prove the complete chain in one test.
- Add an end-to-end synthetic test covering authenticated request → Inquiry creation transport → signed webhook → provider-neutral callback.
- Remove or clearly archive obsolete Transaction implementation modules and update any remaining Transaction-specific preflight workflow so it cannot be mistaken for the selected integration.
- Review callback retry and event-order limitations against the no-persistence policy before production use.

## Protected runtime configuration\n\n`METADUSK_PERSONA_INQUIRY_CONFIG_FILE` points to an owner-protected JSON file (absolute path, owned by the service UID, mode `0400` or `0600`, maximum 64 KiB). The root object has exactly `environment: "sandbox"`, `enabled: false`, and `countries: [...]`. Each country entry has `countryCode`, `inquiryTemplateId`, `fields`, `required`, `productIds`, and `assuranceLevels`, plus optional `identifierType`. `fields` maps Metadusk identity-profile attributes to exact configured Persona Inquiry field names. The API credential, Inquiry Template ID and existing Inquiry ID are read only from protected AWS Secrets Manager secrets; none is accepted in this file or from request data.

The runtime expects these AWS secret names in `eu-north-1`:
- `metadusk/production/persona/api`: JSON object with exactly `PERSONA_API_KEY`.
- `metadusk/production/persona/webhook`: the existing webhook-secret JSON envelope.
- `metadusk/production/persona/templateid`: JSON object with exactly `PERSONA_SANDBOX_TEMPLATE_ID`, whose value must match the configured `itmpl_...` on every country entry.
- `metadusk/production/persona/inquiryid`: JSON object with exactly `PERSONA_SANDBOX_INQUIRY_ID`, an existing `inq_...` identifier. This is retained as a sandbox reference for later read-only validation; it is never used to create new Inquiries.

The configured country entries retain their explicit template ID so runtime composition can fail closed if it differs from the AWS-managed template ID. A single shared template must not be assumed to support all country mappings merely because its ID is present.\n\nThe runtime deliberately refuses `enabled: true`: composition is connected, but no country has been qualified and this change does not activate a provider route. A country must remain disabled until its exact Inquiry Template, field contract, verification coverage, legal, privacy, security, and operational gates are reviewed.\n\n## Release gates

- Sandbox only until explicitly qualified.
- No real identity data in tests or logs.
- No country route activation based only on public documentation.
- No production secret access, live Persona request, merge, deployment, or production activation without explicit approval.
- PR #188 remains draft and unmerged.
