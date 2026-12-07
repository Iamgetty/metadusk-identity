# Persona Sandbox Adapter — Integration Contract

Status: implementation design; no Persona API call has been made and no provider route is enabled.

## Decision

Persona is the first MTS sandbox adapter. Keep Persona separate from the existing Smile ID adapter and credential model. Do not reuse Smile ID credentials, job types, callback normalizers, or provider result mappings.

Persona's documented API creates an Inquiry with `POST https://api.withpersona.com/api/v1/inquiries`, authenticated by a sandbox bearer API key and an operator-configured Inquiry Template ID (`itmpl_...`). The API response includes an Inquiry ID and hosted-flow/session information. MTS must return only the minimum hosted-flow handoff fields needed by the client; it must never return the API key, webhook secret, raw provider payload, or PII.

## Required implementation slices

1. **Persona configuration**
   - Dedicated owner-protected configuration: sandbox API key, Inquiry Template ID, webhook secret, fixed API origin, and explicit sandbox environment.
   - Accept only `persona_sandbox_...` keys; reject production keys and unknown configuration fields.
   - Validate template IDs as `itmpl_...`; never accept template IDs, endpoints, or credentials from an API request.
   - No credential reuse with Smile ID.

2. **Inquiry creation**
   - Use fixed HTTPS endpoint `https://api.withpersona.com/api/v1/inquiries`, bearer authentication, a pinned/allowlisted Persona host, no redirects, bounded request/response sizes, timeout and abort support.
   - Set an opaque MTS correlation token as Persona's `reference-id`; do not send a government ID, email, phone number, or other user identifier as that reference.
   - Validate the response schema and allowlisted URL host before returning a hosted-flow handoff.
   - Do not infer approval from inquiry creation. A created/pending inquiry is not a completed verification.

3. **Stateless webhook correlation**
   - Add a dedicated Persona webhook endpoint that captures the exact raw request bytes before JSON parsing.
   - Verify every `Persona-Signature` HMAC candidate using constant-time comparison, validate the timestamp within a narrow configured tolerance, and reject malformed/unsigned events.
   - Persona signs `timestamp + "." + raw request body` with HMAC-SHA256. Support multiple signatures during secret rotation.
   - The opaque `reference-id` must be an authenticated-encryption token containing only the tenant-bound MTS correlation and short-lived customer callback routing state. It must be integrity protected, expire quickly, and be size bounded.
   - Validate event type, inquiry ID format, reference token, status and event creation timestamp. Map only documented terminal inquiry states: approved, declined, and marked-for-review. Unknown, stale, out-of-order or nonterminal events must never become approval.
   - Do not persist inquiry IDs, webhook events, replay records, results, or evidence. The stateless service cannot promise durable deduplication or cross-instance replay prevention; document this limitation and require the receiving customer to process notifications idempotently.

4. **Hosted-flow API contract**
   - The current `ProviderAdapter.submitAsync()` returns `void`, and the current create-verification HTTP response has no hosted-flow handoff field. Persona cannot be usefully integrated by simply reusing the Smile ID adapter.
   - Introduce a provider-neutral, bounded asynchronous handoff result in the adapter contract and expose only the approved hosted-flow URL and expiry to the authenticated caller.
   - Keep provider-specific inquiry IDs private. Do not return arbitrary provider payloads or trust a URL supplied by the caller.

5. **Qualification and release**
   - Unit tests: credential/template validation, request shape, response schema, URL allowlist, timeout, cancellation, size limits, secret scrubbing, webhook HMAC (valid/invalid/rotation), timestamp skew, malformed JSON, unknown events, terminal-state mapping, encrypted reference tampering/expiry, tenant isolation and duplicate/out-of-order delivery.
   - Sandbox integration: create an inquiry, open and complete the hosted flow, receive a signed webhook, and observe a normalized customer callback. Record only redacted evidence.
   - Keep the adapter disabled until sandbox end-to-end qualification and the separate legal, privacy, data-transfer, provider-contract, security and operational approvals are recorded for the exact template and countries.

## Architecture invariants

- MTS remains zero-database, transient and no-retention. No Redis/KV, queue, local file, database, event store, or hidden result store may be added.
- Do not enable any country or provider route from credentials alone.
- Do not fabricate Persona results or treat sandbox test vectors as live identity verification.
- Do not activate production credentials or production routes in this integration.
- Existing Smile ID functionality and its configuration remain unchanged.
- No deployment, Cloudflare/AWS mutation, secret provisioning, or production activation is part of this source change.

## External inputs required for end-to-end sandbox qualification

The operator must supply through the approved secret/configuration process (never in source code or chat): a Persona sandbox API key, the sandbox Inquiry Template ID, and the webhook signing secret. The Persona dashboard must have the corresponding sandbox webhook configured for the MTS endpoint and the relevant inquiry terminal events.
