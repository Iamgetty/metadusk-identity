# Persona Workflow Version output investigation

**Status: reopened by the project owner on 2026-12-10; relevant to the selected Workflow integration.**

The Workflow Version client is used read-only to retrieve the published sandbox API-trigger schema for the configured Workflow ID. The confirmed version exposes one required top-level `fields` object. The runtime requires the exact version to be live, published and `trigger-api`, then validates the configured attempt Reference ID inside the nested fields payload before submitting evidence.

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



## Current configured version preflight — 2026-12-10

The read-only GitHub Actions preflight queried the identifiers supplied for this integration:
- Workflow: `wfl_A1bYKFH2nzGbpDUTK6aruQbbPeb5uu`
- Workflow Version: `wfv_A1bYKFHPX8wSTSsn5RpPcP12SWdqcg`

Persona returned the exact version as `published` and `live`, but its `trigger-type` is `trigger-event`, not `trigger-api`. Its input schema contains only the required `trigger` object, not the separate stable Account Reference and per-attempt Inquiry-note inputs required by the MTS implementation. The preflight correctly fails on this version. Run: https://github.com/Iamgetty/metadusk-identity/actions/runs/48592649280

**Consequence:** the old event-trigger version cannot be submitted through Persona's API-trigger Workflow endpoint and remains incompatible. A separate Workflow and version were later supplied. The read-only preflight for that exact new version passed: it is published, live in Sandbox, uses `trigger-api`, and exposes a single required top-level `fields` object. The confirmed action graph is API Trigger → Find or Create Account → Create Inquiry → Output. The current implementation sends one per-attempt Account Reference value nested inside `fields` and does not require an Inquiry note or Update Object action.

### Pollable Inquiry decision: per-attempt Account Reference ID

The confirmed Workflow graph has API Trigger → Find or Create Account → Create Inquiry → Output. It does not include an Update Object action, and the Dashboard did not expose a supported Inquiry-note mapping. Therefore the prior note-based correlation design is not implementable with the confirmed graph and must not be assumed.

The supported no-callback correlation path is to use a unique, opaque Persona Account Reference ID for each MTS verification attempt:

1. MTS derives a non-PII attempt-scoped reference from the tenant ID, tenant subject reference, and internal verification-attempt ID. The derivation is deterministic for safe retries of the same attempt, but differs across attempts and tenants.
2. MTS supplies that value in the existing API-trigger field already mapped to the Find or Create Account step's Reference ID identifier.
3. Find or Create Account finds or creates the Account for that exact attempt reference.
4. Create Inquiry attaches exactly one Inquiry to the Account returned by that step, using the configured Inquiry Template.
5. MTS polls List Inquiries with only `filter[reference-id]=<attempt-reference>`. It requires exactly one result, exact `attributes.reference-id` equality, and the configured Inquiry Template relationship. Zero results remain processing while the Workflow Run is active; multiple results, pagination, mismatches or unknown statuses fail closed.
6. Only Inquiry `approved` maps to verified. `declined`, `failed`, `expired`, or terminal `completed` without explicit approval map to not verified. `created`, `pending`, and `needs_review` remain processing.

Persona documents List Inquiries filtering by Reference ID and explains that a Reference ID identifies an Account and associates that Account's Inquiries. The Create Inquiry Workflow step can attach the newly created Inquiry to the Account produced by the earlier step. The Workflow Run API itself returns only the Workflow Run resource and does not expose created Inquiry IDs or output values.

**Trade-off:** this design intentionally creates a separate Persona Account for each verification attempt instead of consolidating all of a user's attempts under one stable Account. That is the documented, exact, read-after-write correlation path supported by the confirmed four-step graph without adding an Update Object step, using callbacks, or relying on undocumented Workflow Run outputs. Account duplication is a known operational cost and must be accepted before enabling the adapter. The reference remains pseudonymous and tenant-scoped; no customer PII is embedded in it.

Official references:
- https://help.withpersona.com/articles/66GC6EDZ4qysMQLD77WPIQ/ (Find or Create Account)
- https://help.withpersona.com/articles/nvCvqDw3f4yRuiovvOHQC/ (Create Inquiry)
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/list-all-inquiries
- https://docs.withpersona.com/2026-09-29/reference-ids
- https://docs.withpersona.com/2026-09-29/api-reference/workflows/create-a-workflow-run
- https://docs.withpersona.com/2026-09-29/api-reference/workflows/retrieve-a-workflow-run

### Required next qualification

1. The exact published version schema has been confirmed as one required top-level `fields` object. The actual nested Account Reference and profile/document field mapping still requires a synthetic Workflow Run to prove it matches the Dashboard configuration.
2. Run one explicitly approved synthetic Sandbox Workflow Run to prove the Account Reference is applied to Find or Create Account, Create Inquiry attaches to that Account, and List Inquiries returns exactly one Inquiry with the same Reference ID and expected template.
3. Exercise zero results, duplicates, pagination, delayed Inquiry creation, terminal statuses and cross-tenant handle rejection using synthetic test fixtures.
4. Keep the adapter disabled and the route fail-closed until the above qualification and the per-attempt Persona Account trade-off are accepted.

Current fail-closed behavior remains mandatory:
- `in_progress` → `processing`.
- `completed` without a separately documented and correlated decision → `completed / not_verified`.
- Missing, malformed, ambiguous, or unknown decision data never maps to `verified`.

No Transaction API, Transaction event, or Transaction status is an allowed fallback. No adapter or country route is enabled by this research.
