# Persona Workflow Version output investigation

**Status: reopened by the project owner on 2026-12-10; relevant to the selected Workflow integration.**

The Workflow Version client is used read-only to retrieve the published sandbox API-trigger input/output schema for the configured Workflow ID. The runtime requires a live published `trigger-api` version and rejects missing required fields or unknown mapped fields before it submits evidence.

Declared output names alone are not verification outcomes. The integration does not infer approval from Workflow Run lifecycle status or from an output's existence. The current Retrieve Workflow Run API documents lifecycle status only. MTS polls that resource and treats a completed run without a separately documented machine-readable decision as `not_verified`; output-field names or lifecycle completion are never approval.

This investigation does not qualify any country or authorize production use. All adapters remain disabled until a synthetic end-to-end sandbox test passes.


## Non-Transaction decision-source investigation — 2026-12-10

**Architecture constraint:** Persona Transactions and Transaction events are explicitly out of scope. The implementation must not call Transaction endpoints, consume Transaction webhooks, or derive verification outcomes from Transaction resources or statuses.

### Workflow output contract: metadata exists, values are not exposed by the documented run API

The current Persona API 2026-09-29 OpenAPI specification establishes:

- `workflow-version.attributes.outputs` declares the names of values a completed Workflow Run returns.
- The `workflow-run` schema is closed (`additionalProperties: false`) and defines only lifecycle attributes `status`, `created-at`, and `completed-at`, plus relationships and processing-time metadata. It does not define an output-values property.
- Both Create Workflow Run and Retrieve Workflow Run return that same Workflow Run schema.
- The documented `workflow-run.completed` webhook payload also carries the Workflow Run lifecycle object and does not show output values.

Sources:
- https://github.com/persona-id/persona-openapi/blob/main/2026-09-29/components/schemas/workflow-version.yaml
- https://github.com/persona-id/persona-openapi/blob/main/2026-09-29/components/schemas/workflow-run.yaml
- https://docs.withpersona.com/2026-09-29/api-reference/workflows/create-a-workflow-run
- https://docs.withpersona.com/2026-09-29/api-reference/workflows/retrieve-a-workflow-run
- https://docs.withpersona.com/2026-09-29/api-reference/webhooks/workflow-run-events/webhook-workflow-run-completed

**Finding:** the published version exposes output-name metadata, but the current documented API contract does not provide a supported way to read the completed run's output values through Create/Retrieve Workflow Run or its completion webhook. Do not invent an `outputs` response field or rely on undocumented behavior. Persona must confirm whether another supported result-delivery mechanism exists.


### Workflow-to-MTS signed HTTPS delivery: documented alternative to polling outputs

Persona documents a Workflow `Make HTTPS Request` action that can send GET/POST/PUT/PATCH/DELETE requests to external services, including a JSON body for POST/PUT/PATCH. The step is explicitly intended to deliver precise workflow information back to customer systems. It supports a Persona Secret that signs the request and a configured HMAC header; request retries and timeout are configurable. Persona's `Evaluate Code` step returns values that can be reused by later workflow steps.

Official references:
- https://help.withpersona.com/articles/5QOFu1KYFl4l14DTWSnbV1/
- https://help.withpersona.com/articles/7eNHMEGyHPLu35oakfyo79/

This is a viable **non-Transaction push-delivery candidate**: after the Workflow has computed an explicit decision, it could POST only the opaque MTS correlation value, Workflow Run ID, decision, and decision schema version to a dedicated MTS endpoint. MTS would authenticate the request using Persona's documented signing mechanism, validate tenant/run correlation, reject replays and duplicate/conflicting terminal decisions, and avoid receiving or persisting identity evidence.

**Trade-off:** this changes the current callback-free polling architecture by adding an inbound MTS result endpoint. Persona's Help Center lists the action as unavailable on Startup Program and Essential plans and available on Growth and Enterprise plans. The exact signature canonicalization/verification contract, secret lifecycle, retry behavior under duplicate delivery, and availability on the user's Persona plan must be confirmed before implementation. This is documented as a candidate only; no callback route or adapter is enabled.


### Inquiry resource: a possible non-Transaction result source, not yet qualified for this route

Persona documents a separate Inquiry resource with machine-readable statuses, including `approved` and `declined`, and Retrieve/List Inquiry APIs. The List Inquiries API supports filtering by `reference-id`. Persona's Workflow documentation also lists Create Inquiry, Approve Inquiry, and Decline Inquiry action steps.

This is a possible non-Transaction decision source, but it is **not yet proven** to correlate safely with this API-triggered Workflow:
- The documented Create Inquiry Workflow action requires an Inquiry Template and optionally an Account; its public configuration guide does not establish a dynamic per-run correlation field or expose the created Inquiry ID through the Workflow Run API.
- The Inquiry API's legacy `reference-id` attribute is deprecated in favor of account-reference metadata. The exact supported mapping from API-trigger input to an Inquiry or Account reference must be verified.
- A completed Inquiry or an Inquiry status must not be attributed to a Workflow Run unless a unique, documented correlation path is proven.

Relevant official references:
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/retrieve-an-inquiry
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/list-all-inquiries
- https://docs.withpersona.com/2026-09-29/workflows
- https://help.withpersona.com/articles/nvCvqDw3f4yRuiovvOHQC/
- https://github.com/persona-id/persona-openapi/blob/main/2026-09-29/paths/inquiries.yaml

### Required next qualification

1. Ask Persona to confirm the supported way to retrieve API-triggered Workflow output values, if one exists, or the supported pattern for correlating an Inquiry created/decisioned by a Workflow to its originating Workflow Run without Transaction resources.
2. If Persona confirms the Inquiry path, prove the exact correlation using synthetic sandbox data, including unique reference binding, duplicate/ambiguous result handling, terminal status mapping, and tenant isolation.
3. If no supported non-Transaction correlation/result path exists, keep this route fail-closed and do not return `verified`.

Current fail-closed behavior remains mandatory:
- `in_progress` → `processing`.
- `completed` without a separately documented and correlated decision → `completed / not_verified`.
- Missing, malformed, ambiguous, or unknown decision data never maps to `verified`.

No Transaction API, Transaction event, or Transaction status is an allowed fallback. No adapter or country route is enabled by this research.
