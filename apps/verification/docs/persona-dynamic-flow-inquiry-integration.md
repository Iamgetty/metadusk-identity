# Persona Dynamic Flow (Inquiry) integration

## Chosen integration model

Metadusk Identity uses Persona Inquiries / Dynamic Flow, not Database Verification Transactions. A verification attempt is represented by a Persona Inquiry created with POST /api/v1/inquiries and an existing published Dynamic Flow Inquiry Template ID (itmpl_...). This flow does not require a Transaction Type ID.

The server-side client sends only:
- inquiry-template-id: operator-provisioned Persona Dynamic Flow template.
- reference-id: short-lived encrypted Metadusk callback state. It must not contain a raw user ID, email, phone number, or identity attribute.

No identity data is prefilled by this adapter. Persona's template controls the collection screens and verification checks. Country-specific document options, supported jurisdictions, and decisioning must be configured and qualified in Persona itself; this repository does not infer or invent them.

## User journey

1. An authorized user requests identity verification in Metadusk.
2. Metadusk creates an Inquiry immediately before the user begins the flow.
3. The backend returns the validated Persona hosted-flow one-time link to the authenticated Metadusk client.
4. The user completes Persona's hosted Dynamic Flow.
5. Persona sends signed Inquiry lifecycle webhooks to /internal/persona/webhooks.
6. Metadusk maps only inquiry.approved to approval. inquiry.completed means the configured verification steps finished; it is mapped to review-required, not approved. inquiry.declined is rejection. Failed/expired events are inconclusive.

## Required Persona dashboard configuration

Create and publish a Dynamic Flow template in Sandbox under Inquiries > Templates. Use an itmpl_ ID. Persona explicitly blocks both the list-all and retrieve-template API endpoints from Sandbox; they require a production API key. Therefore, use the Sandbox Dashboard to obtain the template ID rather than switching to a production key. The template must be reviewed for intended countries, document types, selfie/liveness checks, decisioning, expiration and user experience. Do not use a legacy tmpl_ template.

Configure the Sandbox webhook endpoint to send at least:
- inquiry.created
- inquiry.started
- inquiry.completed
- inquiry.marked-for-review
- inquiry.approved
- inquiry.declined
- inquiry.failed
- inquiry.expired

Keep the webhook signing secret in protected secret storage. Never paste it into chat or commit it.

## Safety and outstanding integration work

- The Inquiry API client is sandbox-only, uses the fixed Persona HTTPS origin and pinned DNS/TLS transport, has bounded request/response sizes, timeout/cancellation, one POST and no automatic retries.
- Idempotency is deterministic for the exact template/reference pair. A fresh encrypted callback token is a new request identity; the application must not silently create a second inquiry after an ambiguous timeout.
- Hosted-flow URLs are returned only when HTTPS and on an explicit Persona-owned host allowlist.
- The webhook normalizer does not trust inquiry.completed as a final approval.
- The active server route, provider adapter, protected runtime configuration, webhook dispatch, and CI workflow still need to be switched from transaction-specific composition to Inquiry composition before this replaces the previous adapter end-to-end.
- No real template ID has been retrieved or validated; no live Persona request, transaction, inquiry, or user verification has been performed.
- Production remains disabled. Do not enable routes until template configuration, webhook delivery, decision mapping, privacy, retention and durable event/replay handling are separately qualified.
