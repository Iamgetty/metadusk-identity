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
3. MTS derives a unique pseudonymous Account Reference ID from the tenant, subject reference and verification-attempt ID. It is deterministic for retries of the same attempt, differs across attempts and tenants, and contains no customer data or callback credentials.
4. The service maps profile attributes and evidence to the configured custom field names nested inside Persona's top-level API-trigger `fields` object.
5. Before submission, the server reads the Workflow's published sandbox versions and confirms the exact version is live, published and `trigger-api` with one required top-level `fields` object. It then calls Persona's API-trigger endpoint with the Workflow ID and mapped fields nested under that object. Document evidence is passed using Persona's documented `{ filename, data }` file-value object.
6. Persona executes the published Workflow. MTS receives the `wfr_...` run ID and returns a separate AES-256-GCM encrypted verification ID containing the tenant ID, adapter key, run ID and expiry. The token is opaque to the customer and requires the same tenant's authenticated bearer token to poll.
7. The customer polls `GET /v1/verifications/{verification-id}`. MTS decrypts and validates the token in memory, checks tenant ownership and expiry, then calls Persona `GET /api/v1/workflow-runs/{id}`. No run ID or tenant state is stored in a database, cache or file.
8. MTS returns `processing` while Persona reports `in_progress`. A completed Workflow Run is not itself an identity decision. If the retrieved resource has no recognized decision, MTS returns `completed` with `not_verified`.

The documented Persona Retrieve Workflow Run resource exposes lifecycle attributes such as `status` and `completed-at`; it does not document a verification decision field. Therefore this adapter deliberately never infers approval from `completed`. A verified outcome requires a separately documented, machine-readable decision source before this route can return `verified`.

## Status polling contract

- The customer polls `GET /v1/verifications/{verification-id}` with its authenticated tenant bearer token.
- MTS decrypts the opaque verification ID in memory, checks its expiry and tenant binding, and retrieves the Persona run through `GET /api/v1/workflow-runs/{id}`.
- No callback URL, callback secret, Update Object action or durable correlation record is required. The API-trigger Account Reference field is mapped into Find or Create Account; Create Inquiry attaches to that Account.
- `in_progress` maps to MTS `processing`. The documented Workflow Run resource does not expose a decision; a completed run with no explicit decision maps to `not_verified`.
- Never expose the Persona Workflow Run ID to the customer, and never infer approval from run creation or completion.

## Provider outcome rules

- Persona `in_progress` maps to MTS `processing`.
- Persona `completed` maps to MTS `completed / not_verified` unless a separately documented machine-readable decision is added and validated.
- Missing, unknown or malformed decision data must never map to `verified`.
- No approval can be inferred from run creation, run completion, timestamps or the presence of output names.

## Statelessness and privacy

Metadusk Identity must not become the system of record for customer identity profiles, raw document evidence, Persona request/response bodies, verification sessions, or product-level decisions. Do not persist customer identity data, raw Persona payloads, or verification state in an application database, cache, local file, or durable session store. Use request-scoped memory and the opaque encrypted, expiring, tenant-bound verification ID only; clear sensitive buffers where practical.

The consuming product remains responsible for its own customer records, consent records, progress display and final product decision. Persona's result is a provider signal, not the product's final policy decision.

## Country scope

The initial engineering cohort is Nigeria (NG), Kenya (KE), South Africa (ZA), Ghana (GH), Egypt (EG), Uganda (UG), Rwanda (RW) and Senegal (SN). This is a planning scope only; it is not evidence that the configured Persona Workflow supports each country's documents, data sources, matching logic, or legal requirements. Never infer country capabilities or national identifier fields.

## Repository implementation status

Implemented on PR #188:
- Sandbox-only API-triggered Workflow Run client with a fixed Persona origin, pinned HTTPS transport, bounded request/response handling, deterministic idempotency, and strict Workflow Run response validation.
- Read-only Workflow Version schema validation before each submission; the service requires the exact live published API-trigger version and its required top-level `fields` object. The configured nested custom field names are validated by the MTS mapping and the attempt Reference ID is checked before submission.
- Document evidence support using Persona's documented JSON file-value shape (`filename` plus base64 `data`), with bounded size, base64 validation, safe filenames, and buffer clearing.
- Country-mapped Workflow adapter for identity profile fields and required evidence; it remains disabled by default.
- Protected Workflow configuration loader using `METADUSK_PERSONA_WORKFLOW_CONFIG_FILE`; routes are composed into the authenticated async provider registry but forced disabled.
- Persona Workflow Run retrieval through `GET /api/v1/workflow-runs/{id}` and customer polling through `GET /v1/verifications/{verification-id}`; the verification ID is AES-256-GCM encrypted, expiring and tenant-bound. Missing decisions map to `not_verified`.
- The Workflow creates and attaches its native Inquiry as the provider-side verification record. MTS polls List Inquiries by the unique per-attempt Account Reference ID, requires exactly one result and validates the reference and Inquiry Template relationship; there is no separate server-created Inquiry adapter.

## Protected Workflow configuration

`METADUSK_PERSONA_WORKFLOW_CONFIG_FILE` points to an owner-protected JSON file (absolute path, owned by the service UID, mode `0400` or `0600`, maximum 64 KiB). The root object has exactly:
- `environment: "sandbox"`
- `enabled: false`
- `countries: [...] `

Each country entry contains:
- `countryCode`: one of the configured launch cohort country codes.
- `workflowId`: the actual `wfl_...` ID copied from the Persona dashboard.
- `accountReferenceField`: exact required trigger input field name mapped to Find or Create Account's Reference ID identifier.
- `fields`: Metadusk profile attribute to exact Persona trigger input field mappings.
- `required`: required profile attributes for this country.
- `evidenceFields`: evidence type to exact Persona file input field mappings.
- `requiredEvidence`: evidence types required for this country.
- `productIds` and `assuranceLevels`: MTS product/assurance scopes.

Field names must match the published API-trigger Workflow Version exactly. The API key and Inquiry Template ID are loaded from protected AWS Secrets Manager values; never place credentials in this file. The currently supplied sandbox identifiers are Workflow `wfl_A1bYKFH2nzGbpDUTK6aruQbbPeb5uu` and Version `wfv_A1bYKFHPX8wSTSsn5RpPcP12SWdqcg`; use these exact values in the protected mapping for the selected route. They are identifiers, not credentials. Each country mapping must include both the Workflow ID (`wfl_...`) and the exact Workflow Version ID (`wfv_...`). Runtime preflight validates that exact version is published, live and `trigger-api`; it does not silently select another live version. The Workflow ID and field mapping are configuration, not API credentials.
The original supplied Workflow version was `trigger-event` and incompatible. The separate new Workflow version is now confirmed by read-only preflight as `published`, `live` and `trigger-api`, with one required top-level `fields` object. The adapter remains disabled pending synthetic end-to-end qualification.

The Persona API key remains server-side in AWS Secrets Manager. The protected Inquiry Template ID is used by MTS to validate the Inquiry returned by Reference-ID-filtered polling. No Persona webhook secret is loaded or used. The Workflow path does not require tenant callback URLs or callback secrets.

## Current release gates

- Confirm the exact nested custom field names in the Persona Workflow graph and protected MTS mapping; the top-level API-trigger schema reports only the `fields` object.
- Confirm which documented Persona API resource exposes the final verification decision. The current Retrieve Workflow Run contract exposes lifecycle status only; until a decision field or supported result resource is confirmed, completed runs remain `not_verified`.
- Run a synthetic end-to-end sandbox test with synthetic evidence only: Metadusk request → API-triggered Workflow Run → configured verification steps → encrypted verification ID → authenticated MTS poll → Persona Workflow Run retrieval.
- Verify tenant mismatch, expiry, malformed/tampered IDs, provider errors, in-progress runs and completed runs with missing decisions all fail closed.
- Keep all country adapters disabled until country-specific coverage, legal, privacy, security and operational qualification is complete.

No live customer data, real document uploads, production activation, merge, or deployment is authorized by this PR. PR #188 remains draft and unmerged.

## Stateless verification-ID key configuration

Persona Workflow submission and polling use a dedicated encryption key, independent of customer callback delivery:

- Set `METADUSK_VERIFICATION_ID_KEY_FILE` to an absolute path containing canonical base64 for a 32-byte AES-256 key (44 bytes including the newline-free base64 representation).
- The key file must be a regular file owned by the service process user with mode `0400` or `0600`; symlinks are rejected.
- The key is loaded in memory and used only to encrypt/decrypt the opaque, tenant-bound verification ID. Polling does not require a callback relay, customer callback URL, callback host allowlist, or tenant callback registry.
- For compatibility during migration, if the dedicated variable is absent, the runtime falls back to `METADUSK_CALLBACK_STATE_KEY_FILE`. New deployments should configure the dedicated variable and reserve the legacy variable for callback-state encryption only.
- Other provider callback-based adapters retain their separate callback-delivery configuration. The Persona Workflow route does not use callbacks or webhooks.

The Workflow adapter remains disabled until its sandbox configuration and qualification gates are explicitly satisfied.


## Non-Transaction decision-source investigation — 2026-12-10

**Architecture constraint:** Persona Transactions are out of scope. MTS must not create, retrieve, poll, subscribe to, or make decisions from Persona Transaction resources or Transaction events.

The documented Retrieve Workflow Run resource exposes lifecycle attributes such as `status` and `completed-at`. The documented `workflow-run.completed` webhook also provides Workflow Run lifecycle information. Neither documented contract currently establishes a machine-readable verification decision.

A final `verified` outcome therefore remains unsupported until Persona documents and confirms a separate, non-Transaction result mechanism for this API-triggered Workflow. The investigation is limited to documented Workflow Version outputs, Workflow Run output/result representations, and other non-Transaction Workflow resources or events. A declared output name, the existence of output metadata, run creation, run completion, or timestamps are not proof of a positive identity decision.

Until a supported result contract is verified:
- `in_progress` maps to MTS `processing`.
- `completed` without a separately documented decision maps to `completed / not_verified`.
- Missing, malformed, ambiguous, or unknown decision data never maps to `verified`.
- No Transaction endpoint, event, resource, or status may be used as a fallback.

This remains database-free in MTS. No provider payloads or customer identity data are persisted. All Persona adapters remain disabled pending explicit sandbox qualification.
