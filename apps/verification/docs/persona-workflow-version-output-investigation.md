# Persona Workflow Version outputs: result-contract investigation

Date: 9 December 2026  
Repository: `Iamgetty/metadusk-identity`  
Branch: `feat/persona-eight-country-api-contract`

## Finding

Persona's API version `2026-09-29` adds a documented endpoint:

`GET /api/v1/workflow-versions?filter[workflow-id]=<workflow-id>`

The response includes Workflow Version metadata, including:

- `trigger-type`
- `inputs` (name, type, required)
- `outputs` (output names)
- published/draft status and environment-relative `live` status

Official reference:  
https://docs.withpersona.com/2026-09-29/api-reference/workflows/list-all-workflow-versions

The public example shows an output named `risk_score`. The changelog says the endpoint returns the inputs and outputs a Workflow Version accepts and returns.

## What this does and does not establish

This endpoint is useful for validating the exact published API-trigger schema before a Workflow Run is submitted. It could prevent configuration drift between Metadusk's configured field names and Persona's published Workflow Version inputs.

It does **not** establish that Workflow Run retrieval returns the actual values of those outputs, nor that a Database Verification result can be exported as a Workflow output.

Persona's documented Workflow Run retrieval endpoint:

`GET /api/v1/workflow-runs/:workflow-run-id`

shows a Workflow Run resource with lifecycle attributes (`created-at`, `completed-at`, `status`) and relationships to the Workflow and Workflow Version. Its documented example does not show output values or a Verification relationship.

Official reference:  
https://docs.withpersona.com/2026-09-29/api-reference/workflows/retrieve-a-workflow-run

The Workflow Version outputs list is therefore a schema declaration, not proof that the caller can retrieve action results from the Workflow Run. Do not map an output name such as `verification_status` or `verification_id` unless Persona documents and the actual account configuration confirms those outputs.

## Engineering implications

1. Keep the existing Workflow Run trigger client isolated and sandbox-only.
2. A future preflight component may call the Workflow Versions endpoint to verify that the selected Workflow has a published, live API-triggered version and that configured input names match its declared required inputs.
3. Do not treat declared Workflow Version outputs as returned result values.
4. Do not treat `workflow-run.completed` as `verification.passed`.
5. Do not connect the Workflow Run client to the country adapters until Persona confirms that Database Verification can execute in this no-Transaction workflow and documents how its Verification ID/status is correlated to the originating run or opaque Metadusk callback state.
6. Keep the current Transaction-based runtime path unchanged and disabled for this requested route; do not reintroduce its Transaction Type ID dependency into the Workflow Run design.

## Status

Documentation research only. No provider credentials or identity data used, no live API call, no runtime switch, no country activation, no merge, and no deployment.
