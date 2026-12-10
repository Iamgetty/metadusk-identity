# Persona backend-only integration

## Integration path

Metadusk Identity owns the entire customer verification experience. The integration path implemented in this branch is Persona's **API-triggered Workflow Run** endpoint:

`POST /api/v1/workflows/{workflow-id}/trigger`

This route accepts the configured Workflow Version's trigger fields. Persona's API contract explicitly supports document file values in those fields as an object containing `filename` and base64-encoded `data`. This lets Metadusk collect consent, profile details and document uploads in its own UI, then send the validated values and evidence directly to Persona from the server.

This integration does not create an Inquiry, start an Inquiry Session, open a Persona page, load a Persona SDK, redirect a customer, or directly create a Transaction. The Persona Workflow owns the provider-side verification steps and may run database verification or other configured actions internally.

Official references:
- https://docs.withpersona.com/2026-09-29/api-reference/workflows/create-a-workflow-run
- https://docs.withpersona.com/2026-09-29/api-reference/workflow-runs
- https://docs.withpersona.com/2026-09-29/workflows
- https://help.withpersona.com/articles/5QOFu1KYFl4l14DTWSnbV1/

## Request and result flow

1. The consuming Metadusk product presents its own consent, identity, document and progress screens.
2. Metadusk Identity validates the request, consent, country and evidence before any provider request.
3. MTS creates a random opaque correlation reference for the Persona Workflow input. It does not contain customer data or callback credentials.
4. The service maps profile attributes and evidence to the exact input names in the published Persona Workflow Version schema.
5. Before submission, the server reads the Workflow's published sandbox versions and confirms there is a live `trigger-api` version whose required input names match the configured mapping. It then calls Persona's API-trigger endpoint with the Workflow ID and mapped fields. Document evidence is passed using Persona's documented `{ filename, data }` file-value object.
6. Persona executes the published Workflow. MTS receives the `wfr_...` run ID and returns a separate AES-256-GCM encrypted verification ID containing the tenant ID, adapter key, run ID and expiry. The token is opaque to the customer and requires the same tenant's authenticated bearer token to poll.
7. The customer polls `GET /v1/verifications/{verification-id}`. MTS decrypts and validates the token in memory, checks tenant ownership and expiry, then calls Persona `GET /api/v1/workflow-runs/{id}`. No run ID or tenant state is stored in a database, cache or file.
8. MTS returns `processing` while Persona reports `in_progress`. A completed Workflow Run is not itself an identity decision. If the retrieved resource has no recognized decision, MTS returns `completed` with `not_verified`.

The documented Persona Retrieve Workflow Run resource exposes lifecycle attributes such as `status` and `completed-at`; it does not document a verification decision field. Therefore this adapter deliberately never infers approval from `completed`. A verified outcome requires a separately documented, machine-readable decision source before this route can return `verified`.

## Workflow action callback contract

The final **Make HTTPS Request** action must:
- Send a POST request to the fixed MTS callback endpoint `/internal/persona/workflow-callback`.
- Set `Authorization: Bearer <mts_callback_state>`, where `mts_callback_state` is the configured API-trigger correlation input.
- Send JSON with only `outcome` and optional `checks`.
- Map the final Persona verification decision to one of: `approved`, `rejected`, `review_required`, `inconclusive`, or `pending`.
- Map checks, when available, to the supported check types: `document`, `liveness`, `face_match`, `selfie_registration`, `manual_review`; and statuses: `passed`, `failed`, `pending`, `inconclusive`.

The callback token is high entropy, encrypted, time-limited, and accepted only by the server-side callback endpoint. Never place it in a query string, log, customer-visible response, or browser request. The endpoint does not accept a Persona signature as a substitute for the token. Tenant delivery is signed independently using the tenant's configured callback secret.

## Provider outcome rules

- `approved` maps to completed / approved.
- `rejected` maps to completed / rejected.
- `review_required` maps to completed / review_required.
- `inconclusive` maps to completed / inconclusive.
- `pending` maps to processing / pending.
- Unknown outcomes, malformed checks, expired tokens, or missing correlation state fail closed.

Persona Workflow Run creation is an acknowledgement only. A successful trigger response is not a successful identity verification.

## Statelessness and privacy

Metadusk Identity must not become the system of record for customer identity profiles, raw document evidence, Persona request/response bodies, verification sessions, or product-level decisions. Do not persist customer identity data, raw Persona payloads, or verification state in an application database, cache, local file, or durable session store. Use request-scoped memory and opaque encrypted callback state only; clear sensitive buffers where practical.

The consuming product remains responsible for its own customer records, consent records, progress display and final product decision. Persona's result is a provider signal, not the product's final policy decision.

## Country scope

The initial engineering cohort is Nigeria (NG), Kenya (KE), South Africa (ZA), Ghana (GH), Egypt (EG), Uganda (UG), Rwanda (RW) and Senegal (SN). This is a planning scope only; it is not evidence that the configured Persona Workflow supports each country's documents, data sources, matching logic, or legal requirements. Never infer country capabilities or national identifier fields.

## Repository implementation status

Implemented on PR #188:
- Sandbox-only API-triggered Workflow Run client with a fixed Persona origin, pinned HTTPS transport, bounded request/response handling, deterministic idempotency, and strict Workflow Run response validation.
- Read-only Workflow Version schema validation before each submission; the service requires a live published API-trigger version and rejects unknown or missing required trigger fields.
- Document evidence support using Persona's documented JSON file-value shape (`filename` plus base64 `data`), with bounded size, base64 validation, safe filenames, and buffer clearing.
- Country-mapped Workflow adapter for identity profile fields and required evidence; it remains disabled by default.
- Protected Workflow configuration loader using `METADUSK_PERSONA_WORKFLOW_CONFIG_FILE`; routes are composed into the authenticated async provider registry but forced disabled.
- Persona Workflow Run retrieval through `GET /api/v1/workflow-runs/{id}` and customer polling through `GET /v1/verifications/{verification-id}`; the verification ID is AES-256-GCM encrypted, expiring and tenant-bound. Missing decisions map to `not_verified`.
- Existing Inquiry and Transaction clients/adapters remain disabled legacy/test paths and are not the chosen integration path.

## Protected Workflow configuration

`METADUSK_PERSONA_WORKFLOW_CONFIG_FILE` points to an owner-protected JSON file (absolute path, owned by the service UID, mode `0400` or `0600`, maximum 64 KiB). The root object has exactly:
- `environment: "sandbox"`
- `enabled: false`
- `countries: [...] `

Each country entry contains:
- `countryCode`: one of the configured launch cohort country codes.
- `workflowId`: the actual `wfl_...` ID copied from the Persona dashboard.
- `correlationField`: exact required trigger input field name used for the encrypted MTS callback token.
- `fields`: Metadusk profile attribute to exact Persona trigger input field mappings.
- `required`: required profile attributes for this country.
- `evidenceFields`: evidence type to exact Persona file input field mappings.
- `requiredEvidence`: evidence types required for this country.
- `productIds` and `assuranceLevels`: MTS product/assurance scopes.

Field names must match the published API-trigger Workflow Version exactly. The API key and webhook secrets are loaded from protected AWS Secrets Manager values; never place credentials in this file. The Workflow ID and field mapping are configuration, not API credentials.

The AWS API and webhook secret loading remains server-side. The existing Inquiry Template ID and Inquiry ID are not used by the API-triggered Workflow path.

## Current release gates

- Confirm the actual sandbox Workflow ID and published trigger input schema in Persona; configure the protected country mapping with those exact values.
- Confirm which documented Persona API resource exposes the final verification decision. The current Retrieve Workflow Run contract exposes lifecycle status only; until a decision field or supported result resource is confirmed, completed runs remain `not_verified`.
- Run a synthetic end-to-end sandbox test with synthetic evidence only: Metadusk request → API-triggered Workflow Run → configured verification steps → encrypted verification ID → authenticated MTS poll → Persona Workflow Run retrieval.
- Verify tenant mismatch, expiry, malformed/tampered IDs, provider errors, in-progress runs and completed runs with missing decisions all fail closed.
- Keep all country adapters disabled until country-specific coverage, legal, privacy, security and operational qualification is complete.

No live customer data, real document uploads, production activation, merge, or deployment is authorized by this PR. PR #188 remains draft and unmerged.
