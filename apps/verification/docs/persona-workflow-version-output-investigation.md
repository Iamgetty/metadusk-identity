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



## Current configured version preflight — 2026-12-10

The read-only GitHub Actions preflight queried the identifiers supplied for this integration:
- Workflow: `wfl_A1bYKFH2nzGbpDUTK6aruQbbPeb5uu`
- Workflow Version: `wfv_A1bYKFHPX8wSTSsn5RpPcP12SWdqcg`

Persona returned the exact version as `published` and `live`, but its `trigger-type` is `trigger-event`, not `trigger-api`. Its input schema contains only the required `trigger` object, not the separate stable Account Reference and per-attempt Inquiry-note inputs required by the MTS implementation. The preflight correctly fails on this version. Run: https://github.com/Iamgetty/metadusk-identity/actions/runs/48592649280

**Consequence:** this exact version cannot be submitted through Persona's API-trigger Workflow endpoint. Do not try it, do not infer that the trigger type is interchangeable, and do not enable the adapter. Persona must publish a compatible `trigger-api` Workflow Version with both correlation inputs and the internal Find/Create Account → Create Inquiry → Update Object(note) action graph. Once a new version is supplied, update the protected country mapping and rerun the exact-version preflight plus synthetic sandbox qualification.

### Pollable Inquiry decision: per-attempt Inquiry note correlation

A safer poll-only path is available without Transactions, callbacks, HTTPS Request, or per-attempt Accounts.

Persona's Workflow **Create Inquiry** action creates a distinct Inquiry for each verification attempt and can attach it to the user's stable Account. Persona's Workflow **Update Object** action can target Persona objects including Inquiries and set object fields using values available in the Workflow. The Inquiry API's List endpoint supports an exact `filter[note]`; the OpenAPI contract explicitly requires `note` to be the only filter. The Inquiry resource exposes its template relationship and machine-readable status.

This supports the following design, subject to verifying the configured Workflow action graph:
1. MTS derives a stable, tenant-scoped pseudonymous Account Reference ID from the tenant ID and tenant subject reference, and supplies it in the configured `accountReferenceField` input. This is stable across attempts for that user and differs across tenants.
2. MTS separately derives a unique non-PII attempt token from the internal verification-attempt ID and supplies it in the API-trigger `correlationField` input.
3. The Workflow's Find or Create Account step uses the stable Account Reference ID, never the per-attempt token.
4. The Workflow's Create Inquiry step creates one Inquiry from the configured template and attaches it to that stable Account.
5. A subsequent Update Object step targets the Inquiry created in step 4 and sets its `note` to the exact per-attempt token from the API-trigger input.
6. MTS polls List Inquiries using only `filter[note]=<attempt-token>`. MTS validates that exactly one result exists, that its note equals the token, and that its Inquiry Template relationship matches the configured template. Zero results means still processing; multiple results or mismatched fields are a provider-contract error and never verified.
7. MTS maps Inquiry statuses: `approved` → verified; `declined`, `failed`, `expired`, or a terminal `completed` without an explicit approval → not verified; `created`, `pending`, and `needs_review` → processing. Unknown statuses fail closed.

This is preferable to per-attempt Accounts: the user's Persona Account remains stable, while each Inquiry carries an independent attempt correlation note. It also avoids the unsafe stable-Account-plus-template query that could mix concurrent or repeated attempts.

**Remaining external qualification gate:** the MTS implementation now derives a per-attempt note token, includes it in the API-trigger input, encrypts it inside the tenant-bound verification handle, and polls List Inquiries using only the exact note filter. The poller requires exactly one result, exact note equality, the configured Dynamic Flow Inquiry Template relationship, and a recognized status; duplicates, pagination, mismatches and unknown statuses fail closed. Only Inquiry `approved` maps to `verified`.

The public docs establish that Update Object can target Inquiries and set fields, and that List Inquiries can filter by note. They do not, by themselves, prove that the exact configured Workflow Version exposes the API-trigger input to the Update Object value picker or allows setting the Inquiry note field. The remaining work is to inspect that actual Workflow graph and run synthetic sandbox attempts to prove one unique note match, correct template relationship, and status transitions before enabling the adapter. Do not assume a Workflow Run's completion is the decision.

Official references:
- https://help.withpersona.com/articles/nvCvqDw3f4yRuiovvOHQC/ (Create Inquiry)
- https://help.withpersona.com/articles/6KtH90sKpJju2uAPbGo5X/ (Update Object)
- https://help.withpersona.com/articles/4lC4iF7RKLohY3wiFLfsw2/ (Workflow data access)
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/list-all-inquiries
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/retrieve-an-inquiry
- https://docs.withpersona.com/2026-09-29/reference-ids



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
