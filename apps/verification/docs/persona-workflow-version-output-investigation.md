# Persona Workflow Version and decision-source investigation

**Current finding — 2026-12-10**

The selected integration uses the API-triggered Workflow only to create the provider-side Inquiry. The Workflow Run resource is a lifecycle resource; its completion is not an identity decision. MTS obtains the actual decision by polling the Inquiry created by the Workflow.

## Confirmed Workflow contract

- Workflow: `wfl_A1bYKFHMbpUMAMC7fqAVLChAcMheCd`
- Version: `wfv_A1bYKFHPpw6dcdHu8rBXUEeVtEmWM7`
- Exact version is published, live and `trigger-api`.
- Graph: API Trigger → Find or Create Account → Create Inquiry → Output.
- API Trigger schema: one required top-level `fields` object; custom field names are nested within it.

The old Workflow `wfl_A1bYKFH2nzGbpDUTK6aruQbbPeb5uu` / `wfv_A1bYKFHPX8wSTSsn5RpPcP12SWdqcg` is event-triggered and incompatible with the API-trigger endpoint.

## Decision source

The configured Create Inquiry step attaches the Inquiry to the Account returned by Find or Create Account. MTS assigns that Account a pseudonymous per-attempt Reference ID and polls:

`GET /api/v1/inquiries?filter[reference-id]=...`

The poller requires exactly one Inquiry, exact `reference-id` equality, the expected Inquiry Template relationship and no next page. It does not select the newest result or treat an ambiguous result as success.

Status mapping is based on the Inquiry:
- `approved` → verified.
- `created`, `pending`, `needs_review` → processing.
- `declined`, `failed`, `expired`, terminal `completed` without explicit approval → not verified.
- Unknown, malformed, mismatched or ambiguous responses fail closed.

## Why per-attempt Account Reference IDs

The confirmed Workflow does not expose a configured Inquiry-note mapping or Update Object step. A unique Account Reference ID per attempt provides an exact documented List Inquiries filter without callbacks, webhooks, Transactions, Make HTTPS Request, or undocumented Workflow Run outputs. The trade-off is one Persona Account per attempt rather than one stable Account per subject.

## Official references

- https://docs.withpersona.com/2026-09-29/api-reference/workflows/create-a-workflow-run
- https://docs.withpersona.com/2026-09-29/api-reference/workflows/retrieve-a-workflow-run
- https://docs.withpersona.com/2026-09-29/api-reference/inquiries/list-all-inquiries
- https://help.withpersona.com/articles/66GC6EDZ4qysMQLD77WPIQ/
- https://help.withpersona.com/articles/nvCvqDw3f4yRuiovvOHQC/

## Release boundary

No synthetic Workflow Run or Inquiry has yet been created. The next qualification step is a synthetic-data Sandbox end-to-end test of trigger → Workflow → Inquiry → exact-reference poll → status mapping. All adapters remain disabled. No real customer data, production activation, merge or deployment is authorized. PR #188 remains draft and unmerged.
