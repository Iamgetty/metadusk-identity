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



### Pollable Inquiry decision: native resource is viable, correlation remains unproven

Persona's native Inquiry resource exposes machine-readable statuses including `created`, `pending`, `completed`, `needs_review`, `approved`, `declined`, `expired`, and `failed`. List Inquiries supports filters for `reference-id`, `account-id`, `inquiry-template-id`, and `status`. This is a promising non-Transaction polling source.

Persona documents two relevant Workflow actions:
- **Find or Create Account** resolves or creates an Account using an identifier assembled from Workflow data. Persona explicitly recommends a stable identifier that uniquely represents the user in the integrator's system. Accounts are intended to consolidate that user's inquiries and verification history.
- **Create Inquiry** creates an Inquiry from a selected template and can optionally attach it to an Account. The documented Workflow-step configuration describes template selection and optional Account attachment; it does not document a per-attempt Inquiry reference ID or note input.

The earlier per-attempt Account proposal is technically plausible but should **not** be the default design. It conflicts with Persona's documented recommendation to use a stable user-level Account Reference ID and would fragment a user's Persona history into separate Accounts for each attempt.

The API-level Create Inquiry schema does expose a legacy `reference-id` request attribute (deprecated in favor of `meta.auto-create-account-reference-id`), while List Inquiries still documents `filter[reference-id]`. However, the public Workflow Create Inquiry action guide does not establish that this per-Inquiry field can be set from Workflow trigger data. The API schema alone does not prove that the Workflow action supports it.

Current candidate evaluation:
1. **Preferred if Persona Workflow supports it:** use the stable user-level Account Reference ID, attach each Inquiry to that Account, and set a distinct per-attempt Inquiry reference or another documented, filterable attempt key. Poll by that unique key plus the template ID and require exactly one match.
2. **Not yet qualified:** use the stable Account ID plus template filter. This can return multiple Inquiries for the same user, so it cannot safely identify the current attempt when retries or concurrent attempts exist. Do not select the newest record as a substitute for exact correlation.
3. **Fallback only with explicit architecture approval:** use a per-attempt Account Reference ID if Persona confirms the account model and the business accepts fragmented Account histories. Do not silently adopt this workaround.

A unique note is not currently a proven answer: List Inquiries documents the `note` filter as exclusive (it must be the only filter), and the documented Workflow Create Inquiry step guide does not establish that it can set a note from trigger input. Tags are not documented as List Inquiries filters. Do not rely on either without confirming the actual API/Workflow behavior.

**Required proof:** inspect the exact configured Workflow Version and its action configuration to establish whether it can carry a stable user Account identifier and a distinct attempt correlation value into the created Inquiry. Then run a synthetic sandbox test covering repeated attempts for one Account, concurrent attempts, pagination, delayed Inquiry creation, duplicates, and exact-one-match enforcement. If the action cannot set a supported unique attempt key, this polling design remains unqualified and the route must stay fail-closed.

Official references:
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/list-all-inquiries
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/retrieve-an-inquiry
- https://docs.withpersona.com/2026-09-29/api-reference/accounts/list-all-accounts
- https://docs.withpersona.com/2026-09-29/reference-ids
- https://help.withpersona.com/articles/66GC6EDZ4qysMQLD77WPIQ/
- https://help.withpersona.com/articles/nvCvqDw3f4yRuiovvOHQC/
- https://help.withpersona.com/articles/6Iz6sufWpRG5uVSEwoOPJT/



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
