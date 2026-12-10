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



### Pollable Inquiry decision: documented non-Transaction candidate

The Persona API exposes a native Inquiry resource with machine-readable statuses including `created`, `pending`, `completed`, `needs_review`, `approved`, `declined`, `expired`, and `failed`. The Retrieve Inquiry and List Inquiries APIs expose this resource; the List Inquiries endpoint supports filters for `reference-id`, `account-id`, `inquiry-template-id`, and `status`.

Persona documents the following Workflow building blocks:
- **Find or Create Account** can use an identifier assembled from workflow data, including values supplied to the Workflow.
- **Create Inquiry** creates an Inquiry from a selected template and can attach it to an Account.

Together these establish a plausible poll-only, non-Transaction correlation design:
1. MTS generates a cryptographically random, per-verification-attempt reference token. It contains no PII and is distinct across attempts.
2. The API-triggered Workflow receives that token as an input.
3. A Find or Create Account step uses the token as the Account Reference ID; a Create Inquiry step attaches the new Inquiry to that Account.
4. MTS polls Persona's List Inquiries API using `filter[reference-id]` (and the configured Inquiry Template ID) or `filter[account-id]`, then validates exactly one matching Inquiry before mapping its status.
5. MTS retains the existing encrypted tenant-bound verification handle; no Persona Transaction, callback, HTTPS Request action, or webhook is involved.

**Important qualification still required:** this is a documented composition of separate API/Workflow capabilities, not yet a proven behavior of the user's configured Workflow Version. The Workflow builder must demonstrably bind the API-trigger input into Find or Create Account, attach that exact Account in Create Inquiry, and create exactly one Inquiry for the attempt. The use of a per-attempt Reference ID also creates a separate Persona Account per attempt; confirm that this data model is acceptable for the Persona organization and its retention/reconciliation needs. If not, a supported unique per-attempt identifier/filter is needed without conflating multiple inquiries for one user.

The Inquiry schema marks the response attribute `reference-id` as deprecated in favor of `meta.auto-create-account-reference-id`, but the current List Inquiries API still documents `filter[reference-id]` and the Accounts List API documents `filter[reference-id]`. The implementation must follow the current API version's query contract and verify actual sandbox behavior; do not rely on a deprecated response attribute as the only correlation proof.

Official references:
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/list-all-inquiries
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/retrieve-an-inquiry
- https://docs.withpersona.com/2026-09-29/api-reference/accounts/list-all-accounts
- https://docs.withpersona.com/2026-09-29/reference-ids
- https://help.withpersona.com/articles/66GC6EDZ4qysMQLD77WPIQ/
- https://help.withpersona.com/articles/nvCvqDw3f4yRuiovvOHQC/


### Required next qualification

1. Inspect the configured sandbox Workflow Version's trigger schema and action graph to confirm the trigger input can feed Find or Create Account and that Create Inquiry can attach that exact Account.
2. Confirm whether a per-attempt Reference ID and resulting per-attempt Account are acceptable. If not, establish a supported unique per-attempt correlation key without mixing multiple inquiries for one user.
3. Prove with synthetic sandbox data that List Inquiries returns exactly one matching Inquiry by the chosen filter, including pagination, duplicate/ambiguous results, delayed creation, terminal status mapping, and tenant isolation.
4. If any part of the correlation cannot be proven, keep the route fail-closed and do not return `verified`.

Current fail-closed behavior remains mandatory:
- `in_progress` → `processing`.
- `completed` without a separately documented and correlated decision → `completed / not_verified`.
- Missing, malformed, ambiguous, or unknown decision data never maps to `verified`.

No Transaction API, Transaction event, or Transaction status is an allowed fallback. No adapter or country route is enabled by this research.
