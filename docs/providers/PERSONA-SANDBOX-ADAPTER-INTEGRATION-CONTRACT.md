# Persona Sandbox Adapter — Internal Verification Source Contract

Status: implementation specification. No Persona API request has been made; no adapter or provider route is enabled.

## Non-negotiable product rule

Persona and every other third-party verification provider are completely invisible to Metadusk customers. Metadusk is the only identity, brand, API, workflow, and customer relationship.

A provider's sole role is as an external verification data source: it checks the minimum necessary identity attributes/evidence against its verification records and returns a result to MTS. It is not a customer-facing verification experience, identity platform, account, or workflow.

Therefore:
- Never redirect a customer to Persona or expose Persona-hosted inquiry/session URLs, SDKs, widgets, domains, branding, names, inquiry IDs, or provider-specific errors.
- Do not return a provider URL or provider identifier in any customer-facing API response or callback.
- Customer submits information through Metadusk-controlled interfaces and APIs only. MTS makes server-to-server provider requests.
- MTS returns only Metadusk's normalized verification status and approved reason codes. Provider identity and raw response remain internal.
- Do not claim that a provider is never given personal data. The minimum data required for a check is transmitted under the applicable consent, contract, privacy notice, and data-processing terms.
- If Persona's product/API requires an end-user hosted flow or provider-branded interface for a given check, that capability is not compatible with this requirement and must not be used. Select a server-to-server data-check capability or another provider instead.

## Persona sandbox technical boundary

Persona's API supports Inquiry creation at `POST https://api.withpersona.com/api/v1/inquiries`, using a sandbox bearer API key and operator-configured Inquiry Template ID. That API capability alone does not establish that Persona can perform every desired database-only/server-to-server check. Before coding a specific check, verify that the selected Persona template and API endpoint accept the required server-submitted attributes/evidence without requiring a customer-facing Persona flow.

Keep Persona separate from Smile ID credentials, adapters, callback normalizers, and result mappings.

## Required implementation

1. **Configuration**
   - Dedicated owner-protected sandbox configuration: sandbox API key, template/check configuration, webhook signing secret if webhooks are required, fixed API origin, explicit sandbox mode.
   - Reject production credentials, unknown fields, unapproved templates and endpoints.
   - Never accept credentials, template IDs, endpoint URLs, or provider choices from customer requests.
   - Do not reuse Smile ID secrets.

2. **Server-to-server verification**
   - Customer submits identity data only to Metadusk.
   - MTS validates consent, purpose, country policy, field schema, evidence bounds and tenant authorization before any provider call.
   - Use fixed HTTPS destinations, pinned/allowlisted transport, no redirects, bounded request/response sizes, strict timeouts and cancellation.
   - Send only the minimum fields required for the selected check. Never send an opaque reference containing PII; use a random correlation value.
   - Validate provider response schema and map only explicit, documented outcomes. Inquiry creation, submission acceptance, unknown status, timeout, or missing result is never approval.
   - Keep provider identifiers, names, URLs, payloads and errors out of customer responses, callbacks, logs and public capability metadata.

3. **Webhook (only if the server-to-server check is asynchronous)**
   - Capture exact raw request bytes before parsing.
   - Verify Persona's documented signature over the raw body and timestamp using constant-time comparison; enforce narrow timestamp tolerance and support controlled secret rotation.
   - Correlate through a short-lived authenticated-encryption token carrying only opaque tenant/correlation and callback-routing state.
   - Validate event type, provider object ID format, status and timestamps. Map only documented terminal states. Unknown, stale, nonterminal or out-of-order events must never become approval.
   - Keep the flow stateless: no DB, Redis/KV, queue, file, retained event/result, evidence store, or durable replay table. Because durable replay protection is unavailable under this constraint, document the limitation and require customer-side idempotency. Never pretend the service provides durable exactly-once delivery.

4. **Metadusk API contract**
   - Keep the existing public request and response provider-neutral.
   - Return only Metadusk verification ID, normalized state/outcome, approved reason codes, and timestamps.
   - Do not add a hosted-flow handoff field. Do not expose Persona inquiry IDs or URLs.
   - Provider selection is internal policy, not a customer-selectable field.

5. **Qualification and release**
   - Unit tests: config validation, request minimization, transport allowlist, response schema, timeout/cancellation, body limits, secret scrubbing, signature verification/rotation, timestamp skew, malformed/unknown events, terminal-state mapping, encrypted correlation tampering/expiry, tenant isolation and duplicate/out-of-order delivery.
   - Sandbox qualification must exercise a genuine server-to-server check and signed result callback, with redacted test evidence only.
   - If Persona cannot meet the server-to-server-only model, stop this adapter and evaluate another provider capability. Do not weaken the invisibility rule to make integration easier.
   - Keep disabled until sandbox qualification and legal, privacy, data-transfer, provider-contract, security and operational approvals exist for the exact checks and countries.

## Architecture invariants

- MTS remains stateless, zero-database and no-retention. No Redis/KV, queues, local files, database, event store, or hidden result store.
- Provider is never visible or selectable by the customer.
- No country/check route is enabled from credentials alone.
- No synthetic result is represented as a real identity verification.
- No production credentials, production routes, deployment, infrastructure mutation, or secret provisioning in this change.
- Existing Smile ID functionality remains separate; do not silently convert its hosted-flow behavior into the Persona contract.

## External inputs required

The operator must provide sandbox credentials and the approved check/template configuration through the approved secret/configuration process, never source code or chat. Before implementation proceeds beyond the generic adapter boundary, confirm from Persona's current documentation and account configuration that the selected capability is truly server-to-server and does not require a Persona-hosted customer journey.