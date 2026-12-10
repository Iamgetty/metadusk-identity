# Persona backend-only integration

## Decision

Metadusk Identity must own the complete customer-facing verification experience. The target provider mode is Persona's **Transactions API / API-first verification**, not a Persona Inquiry flow.

Persona's current integration guidance says Inquiry-based verification uses Persona Hosted Flow, Embedded Flow, or Mobile SDK for end-user data collection. Persona identifies Transactions-based integration as the option when the customer supplies its own verification UI; API-only integration is restricted to Enterprise plans and requires configured Transactions and Workflows.

References:
- https://docs.withpersona.com/2026-09-29/choosing-an-integration-method
- https://docs.withpersona.com/2026-09-29/api-introduction
- https://docs.withpersona.com/2026-09-29/integration-guide-gov-id-via-api

Do not expose Persona branding, hosted pages, Inquiry UI, SDKs, or redirects to customers. The Inquiry API client and adapter in this branch are retained only as a disabled sandbox integration/test path; they are not the final backend-only verification route and must not be enabled for the current product requirements.

## Target architecture

1. The consuming Metadusk product collects consent, identity details, and required evidence through Metadusk-owned screens.
2. Metadusk Identity validates the request and country-specific evidence contract.
3. Metadusk Identity creates a Persona Transaction server-to-server using the protected country-specific Transaction Type ID, opaque reference, and mapped fields.
4. For Government ID API verification, the request must include the required ID front image, Persona `id_class`, and `address_country_code`; Persona documents multipart form submission for file evidence.
5. Persona's configured Transaction Type and Workflow run the verification.
6. Persona sends signed `transaction.status-updated` events to the MTS webhook ingress.
7. MTS verifies the signature over the raw body, validates the Transaction event, correlates the opaque reference, and relays a provider-neutral `verification.updated` event.

The existing `PersonaDatabaseAdapter` is a profile-only database-verification adapter. It accepts no document evidence and is not a substitute for the Government ID API adapter. The Government ID API path requires a dedicated evidence-capable multipart Transaction adapter before document verification can be called complete.

## Provider outcome rules

Transaction status and verification outcome must be interpreted separately. The service must not treat Transaction creation or a generic `completed` status as identity approval.

- `inquiry.approved` maps to `approved` only when the Inquiry references at least one Verification, every referenced Verification is present in the webhook's `included` array, and every related Verification has status `passed`.
- An approved Inquiry with missing, failed, canceled, or otherwise incomplete Verification evidence maps to `inconclusive`.
- `inquiry.declined` maps to `rejected`.
- `inquiry.marked-for-review` maps to `review_required`.
- `inquiry.failed` and `inquiry.expired` map to `inconclusive`.
- Created, started, transitioned, completed, and other non-decision lifecycle events remain `pending` / `processing`.

Persona's documented Inquiry statuses are `created`, `started`, `pending`, `completed`, `failed`, `approved`, `declined`, and `expired`. Verification statuses include `passed`, `failed`, and `canceled`. Related resources appear under the webhook event's `payload.included` array when configured in the webhook allowlist.

## Webhook security and delivery

- Verify `Persona-Signature` over the original raw request body using HMAC-SHA256 before JSON parsing.
- The active backend-only path must normalize Persona `transaction.*` events. Inquiry event parsing remains disabled for customer routes.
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
- Restored protected eight-country Persona Transactions API runtime composition using the sandbox API key from AWS Secrets Manager and the existing owner-protected country configuration file. The database-verification adapters remain disabled unless the protected configuration explicitly qualifies and enables them.
- API-created Inquiry client and adapter are now composed from the protected `METADUSK_PERSONA_INQUIRY_CONFIG_FILE` plus the sandbox API key supplied by the AWS Secrets Manager loader.
- The composed Inquiry adapter is registered in the authenticated asynchronous provider path but is forced disabled (`enabled: false`) and cannot be activated by its configuration file.
- Runtime composition rejects missing credentials, malformed/unknown config fields, duplicate country mappings, and unstructured Transaction configuration. The Transactions API adapter uses the existing `METADUSK_PERSONA_SANDBOX_CONFIG_FILE` contract, which requires an explicit Transaction Type ID and mapping for each of the eight countries. It uses the AWS-managed sandbox API key and keeps the adapter disabled unless the protected configuration is qualified and explicitly enabled.

Still required before calling the backend-only integration complete:

- Confirm Persona Enterprise API-only eligibility and ensure the required Transaction Types and Workflows are configured in the Persona sandbox. Persona documents API-only verification as Enterprise-only.
- Populate the protected eight-country configuration with the actual `txntp_...` Transaction Type IDs and reviewed country mappings. The GitHub/AWS Inquiry ID and `itmpl_...` Template ID are not substitutes for Transaction Type IDs.
- Implement the evidence-capable Government ID Transaction adapter using multipart file submission, exact `id_class` mappings, and required country fields. The current Transactions adapter supports profile-only database checks and rejects evidence.
- Add a complete synthetic end-to-end test covering authenticated request → mocked Transaction creation → signed `transaction.status-updated` webhook → provider-neutral callback.
- Review callback retry and event-order limitations against the no-persistence policy before production use.

## Protected runtime configuration\n\n`METADUSK_PERSONA_INQUIRY_CONFIG_FILE` points to an owner-protected JSON file (absolute path, owned by the service UID, mode `0400` or `0600`, maximum 64 KiB). The root object has exactly `environment: "sandbox"`, `enabled: false`, and `countries: [...]`. Each country entry has `countryCode`, `inquiryTemplateId`, `fields`, `required`, `productIds`, and `assuranceLevels`, plus optional `identifierType`. `fields` maps Metadusk identity-profile attributes to exact configured Persona Inquiry field names. The API credential, Inquiry Template ID and existing Inquiry ID are read only from protected AWS Secrets Manager secrets; none is accepted in this file or from request data.

The runtime reads these AWS secret names in `eu-north-1`:
- `metadusk/production/persona/api`: JSON object with exactly `PERSONA_API_KEY`.
- `metadusk/production/persona/webhook`: the existing webhook-secret JSON envelope.
- `metadusk/production/persona/templateid`: JSON object with exactly `PERSONA_SANDBOX_TEMPLATE_ID`, whose value must match the configured `itmpl_...` on every country entry.
- `metadusk/production/persona/inquiryid`: JSON object with exactly `PERSONA_SANDBOX_INQUIRY_ID`, an existing `inq_...` identifier. This is retained as a sandbox reference for later read-only validation; it is never used to create new Inquiries.

The configured Inquiry country entries retain their explicit template ID so runtime composition can fail closed if it differs from the AWS-managed template ID. A single shared template must not be assumed to support all country mappings merely because its ID is present.

The backend-only Transactions path does not use the Inquiry ID or Inquiry Template ID. It requires `transactionTypeId` values in the protected eight-country configuration file. The sandbox API key can successfully read the Transactions collection, but the account currently returns zero sandbox Transactions, so no Transaction Type IDs can be discovered from existing records. No Transaction Type ID is present in the listed Persona AWS secret names.

Persona's Government ID API integration guide says this feature is Enterprise-only, requires a configured Transaction Type and Workflow, and requires `id_front_photo`, `id_class`, and `address_country_code` at minimum. The existing profile-only adapter does not yet send these document fields. No production or sandbox route has been enabled by this PR.\n\nThe runtime deliberately refuses `enabled: true`: composition is connected, but no country has been qualified and this change does not activate a provider route. A country must remain disabled until its exact Inquiry Template, field contract, verification coverage, legal, privacy, security, and operational gates are reviewed.\n\n## Release gates

- Sandbox only until explicitly qualified.
- No real identity data in tests or logs.
- No country route activation based only on public documentation.
- No production secret access, live Persona request, merge, deployment, or production activation without explicit approval.
- PR #188 remains draft and unmerged.
