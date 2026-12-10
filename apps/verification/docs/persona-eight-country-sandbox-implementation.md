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

## Status polling contract

- The customer polls `GET /v1/verifications/{verification-id}` with its authenticated tenant bearer token.
- MTS decrypts the opaque verification ID in memory, checks its expiry and tenant binding, and retrieves the Persona run through `GET /api/v1/workflow-runs/{id}`.
- No callback URL, callback secret, workflow action, or durable correlation record is required for the Workflow route.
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
- Read-only Workflow Version schema validation before each submission; the service requires a live published API-trigger version and rejects unknown or missing required trigger fields.
- Document evidence support using Persona's documented JSON file-value shape (`filename` plus base64 `data`), with bounded size, base64 validation, safe filenames, and buffer clearing.
- Country-mapped Workflow adapter for identity profile fields and required evidence; it remains disabled by default.
- Protected Workflow configuration loader using `METADUSK_PERSONA_WORKFLOW_CONFIG_FILE`; routes are composed into the authenticated async provider registry but forced disabled.
- Persona Workflow Run retrieval through `GET /api/v1/workflow-runs/{id}` and customer polling through `GET /v1/verifications/{verification-id}`; the verification ID is AES-256-GCM encrypted, expiring and tenant-bound. Missing decisions map to `not_verified`.
- The separate server-created Inquiry adapter remains an optional, disabled fallback for database-only checks. It is not part of this Workflow route. Legacy Transaction adapters remain disabled.

## Protected Workflow configuration

`METADUSK_PERSONA_WORKFLOW_CONFIG_FILE` points to an owner-protected JSON file (absolute path, owned by the service UID, mode `0400` or `0600`, maximum 64 KiB). The root object has exactly:
- `environment: "sandbox"`
- `enabled: false`
- `countries: [...] `

Each country entry contains:
- `countryCode`: one of the configured launch cohort country codes.
- `workflowId`: the actual `wfl_...` ID copied from the Persona dashboard.
- `correlationField`: exact required trigger input field name used for the random opaque MTS correlation reference.
- `fields`: Metadusk profile attribute to exact Persona trigger input field mappings.
- `required`: required profile attributes for this country.
- `evidenceFields`: evidence type to exact Persona file input field mappings.
- `requiredEvidence`: evidence types required for this country.
- `productIds` and `assuranceLevels`: MTS product/assurance scopes.

Field names must match the published API-trigger Workflow Version exactly. The API key and webhook secrets are loaded from protected AWS Secrets Manager values; never place credentials in this file. The Workflow ID and field mapping are configuration, not API credentials.

The Persona API key remains server-side in AWS Secrets Manager. Inquiry Template ID and webhook secrets are used only by the separate Inquiry fallback; they are not used by the API-triggered Workflow path. The Workflow path does not require tenant callback URLs or callback secrets.

## Current release gates

- Confirm the actual sandbox Workflow ID and published trigger input schema in Persona; configure the protected country mapping with those exact values.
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
- Persona Inquiry webhooks and other callback-based adapters continue to use `METADUSK_CALLBACK_STATE_KEY_FILE` and their own callback-delivery configuration.

The Workflow adapter remains disabled until its sandbox configuration and qualification gates are explicitly satisfied.


## Decision-source qualification update — 2026-12-10

Further review of Persona's API-first Transactions documentation establishes a viable **candidate** decision source, but not yet a proven configuration for this specific API-triggered Workflow:

- Persona's Transaction API-first lifecycle explicitly describes `approved` and `declined` as Transaction statuses emitted through `transaction.status-updated`; the Transactions model describes Transactions as the source of truth for decisions. References: https://docs.withpersona.com/2026-09-29/transaction-api-first-lifecycle and https://docs.withpersona.com/2026-09-29/transactions-model-lifecycle.
- The documented `transaction.status-updated` event includes the Transaction's `status`, `reference-id`, and a `reviewer` relationship containing a Workflow Run ID. Its included Workflow Run is lifecycle metadata only; the decision is the Transaction status. Reference: https://docs.withpersona.com/2026-09-29/api-reference/webhooks/transaction-events/webhook-transaction-status-updated.
- The List Transactions API response also exposes `attributes.reference-id` and `relationships.reviewer.data.id`. The API reference documents filtering by reference ID, transaction type ID and identifier; it does not document a reviewer-Workflow-Run filter. Reference: https://docs.withpersona.com/2026-09-29/api-reference/transactions/list-all-transactions.
- Persona's Database Verification guide likewise recommends reading the Transaction status and documents `approved`, `declined`, `needs_review` and `errored` outcomes: https://docs.withpersona.com/2026-09-29/integration-guide-database-verification-via-api.

**Required Workflow configuration proof:** the actual API-triggered Workflow must create or update exactly one intended Transaction, set its `reference-id` to the opaque MTS correlation value supplied in the trigger, and make the Workflow Run the Transaction's `reviewer`. MTS can then query by the documented reference-ID filter and accept a result only when the returned Transaction has the expected reference ID, expected transaction type, and `relationships.reviewer.data.id` equal to the Workflow Run ID held inside the authenticated encrypted verification token. Ambiguous/multiple matches, missing relationships, mismatched IDs, unknown statuses or non-terminal statuses must remain non-verified/processing and must never be guessed.

**Important distinction:** the public docs establish the Transaction object and event contract, but they do not prove that this particular published API-triggered Workflow has been configured to create that Transaction. That must be confirmed in the Persona sandbox Workflow editor and with a synthetic end-to-end run. Until then, the existing fail-closed `not_verified` behavior remains correct; do not add Transaction polling code based only on this candidate design.

This approach remains database-free in MTS: the correlation reference is already carried inside the authenticated, encrypted, expiring verification ID, and the Transaction is retrieved directly from Persona. It does not require a webhook receiver, durable local state, or customer data persistence. All Persona adapters remain disabled pending explicit qualification.
