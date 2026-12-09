# Persona Workflow Run alternative: API contract investigation

## Status

Research only. No live Persona request, no credentials, no identity data, no deployment, and no production change.

The requested integration direction is a headless server-to-server flow that does not depend on a Transaction ID or Transaction Type ID. The existing Transaction-based adapter and schema-preflight path in this branch are not an approved substitute for that requirement.

## Candidate API

Persona documents:

`POST https://api.withpersona.com/api/v1/workflows/{workflow-id}/trigger`

The request contains `data.attributes.fields`, whose keys and values are defined by the published Workflow Version trigger schema. The documented request has no `transaction_type_id` or `reference_id` requirement. The response creates a Workflow Run (`wfr_...`) and initially reports its status as `in_progress`.

Official API reference:
- https://docs.withpersona.com/2026-09-29/api-reference/workflows/create-a-workflow-run

The public Persona OpenAPI specification for API version `2026-09-29` confirms this is a POST operation and that the `fields` object is defined by the workflow trigger schema:
- https://github.com/persona-id/persona-openapi/blob/main/2026-09-29/paths/workflows_%7Bworkflow-id%7D_trigger.yaml

## Verification-in-Workflow capability

Persona's Help Center describes a generic Workflow action named **Run Verification**. It requires a Verification Template, and the workflow trigger's fields can be mapped into the verification's required fields. The documentation says the Workflow must be saved and published before use.

- https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/

Persona also documents that Verifications can be created within a Workflow using a Verification Template, as an alternative to an Inquiry-based flow. Direct API creation of Verifications is described as Enterprise-plan-only and not the recommended path.

- https://help.withpersona.com/articles/3wK7xYJEsovSTTaZTAjXuU/

## Critical unresolved Database Verification constraint

Persona's Database Verification-specific documentation currently says:

- Via API, a Database Verification can be run via a **Transaction with an accompanying Workflow** containing the **Run Database Verification** action.
- Its API integration guide instructs the caller to create a Transaction and includes a Transaction Type ID in that request.

References:
- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/
- https://docs.withpersona.com/2026-09-29/integration-guide-database-verification-via-api

This conflicts with the broader, newer generic Run Verification workflow documentation. The generic workflow action may support Database Verification templates, but the public Database Verification guide does not explicitly confirm that an API-triggered Workflow Run without a Transaction can invoke a Database Verification. Do not assume that it can.

## OpenAPI contract findings

The public Persona OpenAPI spec for version `2026-09-29` contains:
- `POST /workflows/{workflow-id}/trigger`
- `GET /workflow-runs/{workflow-run-id}`
- `GET /workflow-runs`
- `GET /verifications/{verification-id}`
- `GET /verification/databases/{verification-id}`

The same spec does not define a `POST /verifications` or `POST /verification/databases` operation. The database-verification-specific API path is retrieval-only. Therefore, a direct database-verification POST endpoint is not supported by the published OpenAPI contract examined here.

## Proposed next verification gate

Before changing runtime code, obtain explicit confirmation from Persona Support or the account team that all of the following are supported in the user's actual plan and environment:

1. An API-triggered Workflow Run can execute a Database Verification using the Run Verification action and a Database Verification template.
2. The action accepts the identity fields directly from the API trigger schema without an Inquiry or Transaction object.
3. The result can be correlated and retrieved through documented Workflow Run / Verification APIs or signed webhooks, without a Transaction object.
4. The flow remains backend-only and does not create, expose, or redirect to a Persona Inquiry or hosted UI.
5. The account plan includes API-triggered workflows, the Run Verification action, and Database Verification for the required countries.

If Persona confirms this, implement a separate Workflow Run adapter and tests. Remove the Transaction Type ID runtime dependency and the Transaction Type schema preflight from the selected integration path. Keep the current adapter disabled and do not activate it.

If Persona does not confirm this, request a documented supported API-only Database Verification route that does not require a Transaction ID. Do not silently revert to Transactions, Inquiries, hosted UI, or invented endpoints.

## Repository status at time of investigation

PR #188 remains open, draft, and unmerged. Its current implementation still uses a Transaction Type ID and must not be treated as the accepted integration design. Both GitHub Actions runs for commit `7e3af4c20823d2b86ae5dba9207cde9f24f2e7d8` passed:
- Push run 78: passed.
- Pull request run 79: passed.

Passing CI validates the current branch's code; it does not resolve the provider architecture conflict or qualify any country.


## Additional documentation review (9 December 2026)

A second pass through Persona's current Help Center adds evidence in favor of the Workflow Run candidate, but still does not close the Database Verification-specific gap.

### Stronger evidence that API-triggered workflows can create Verifications

- Persona's **Run Verification step** documentation (last updated 23 November 2026) says the action creates a Verification from a selected Verification Template. The workflow trigger fields are shown as the default values passed into the action's required Verification fields; those mappings can be edited. The workflow must be saved and published. This documentation does not state that the workflow must originate from a Transaction.
  - https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/
- Persona's **Creating a Verification** documentation (last updated 5 October 2026) explicitly describes three methods: Inquiry, Workflow, and direct API creation. It says Workflow creation is available when a Verification is not included in an Inquiry Template or when a Verification Template is used independently. Direct API creation is Enterprise-only and is not recommended over Workflow or Inquiry.
  - https://help.withpersona.com/articles/3wK7xYJEsovSTTaZTAjXuU/
- Persona's **Workflows in Platform Connections** says a Workflow can start from an API call, a recurring schedule, or a manual run; a Workflow's direct connections include Verification Templates created by its Run Verification action.
  - https://help.withpersona.com/articles/dTeRlmEIZVcLcGoGsRroGP/

Together, these documents establish that Persona has a generic API-started Workflow capability and that Workflows can create Verifications from templates. This is stronger than the earlier endpoint-only evidence.

### Why Database Verification is still not fully confirmed

The Database Verification product page remains explicit that its API method is a Transaction plus a Workflow containing the Run Database Verification action. It also recommends Inquiries for collecting inputs. It does not explicitly describe API-triggered Workflow Runs as a supported alternative for this specific Verification type.

- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/

The generic Run Verification documentation says the selected template determines the data being checked, and Database Verification is a Verification type/template. However, the Database Verification product's own integration instructions are more specific and may describe a product limitation or required object relationship. Generic workflow support must not be treated as proof that Database Verification works without a Transaction.

### Plan and country caveats

- The generic Run Verification step is listed as available on Essential, Growth, and Enterprise plans, but not the Startup Program.
- Database Verification is listed as unavailable on Startup Program, limited on Essential, and available on Growth and Enterprise.
- Persona's Nigeria Database Verification page describes the default off-the-shelf input set as name, birthdate, national ID, and address. This is specific to the default Nigeria solution, not proof that all custom templates or API-triggered workflows require precisely those fields.
- The Persona coverage map is account-gated; no country among the eight target countries is qualified by public documentation alone.

Relevant references:
- https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/
- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/
- https://help.withpersona.com/articles/4mqz5Maigq6eNmOmyK6JGT/

### Updated engineering conclusion

The Workflow Run approach is now a technically plausible and documented generic mechanism for triggering a Workflow that creates Verifications from a Verification Template. It remains **unproven specifically for Database Verification without a Transaction**.

The next safe step is a narrow written confirmation from Persona Support/account team, asking whether a published Workflow with a Run Verification action referencing a Database Verification template can be invoked through `POST /workflows/{workflow-id}/trigger`, with the required identity fields in the trigger payload, and complete without any Transaction, Inquiry, hosted UI, or customer-facing Persona flow. Ask them to confirm the supported webhook/result correlation contract and required plan entitlement too.

Do not implement a live adapter, change the current runtime, or activate a country until that exact question is answered. The only code change in this follow-up is this research documentation update.


## Implementation checkpoint (9 December 2026)

A sandbox-only API client has now been added at `apps/verification/src/persona-workflow-run-client.ts`, with contract tests in `persona-workflow-run-client.test.ts`. It calls the documented Workflow trigger endpoint, accepts the published workflow ID and trigger fields, adds an opaque encrypted callback-state value under a configured trigger-schema field, and validates the returned Workflow Run resource. It does not accept or send a Transaction ID or Transaction Type ID. The client has bounded payloads, a fixed Persona HTTPS origin, pinned transport, a timeout, and an idempotency key.

Validation:
- Commit: `44efe7c39b9084a4e41284db2edb6e76872310ba`.
- Pull request validation run #91: passed (typecheck, compile, no-persistence checks, full verification-service tests).
- The earlier failing Workflow Run client tests were corrected by fixing the control-character validation expression.

Important limits:
- The client is not yet composed into `async-provider-runtime.ts` or the server runtime.
- The existing Persona runtime and webhook parser remain Transaction-based.
- The current Workflow Run webhook payload has not yet been mapped to a documented Verification result/correlation contract. A Workflow Run's `completed` status alone must never be treated as a passed identity check.
- The Database Verification-specific transactionless workflow capability remains unconfirmed by Persona.
- Therefore no Persona Workflow Run country route is enabled, no live provider call has been made, and no sandbox/production qualification is claimed.

Next gate: obtain Persona's written confirmation of the transactionless Database Verification action and result correlation contract. Once confirmed, implement the Workflow Run webhook/result adapter using only documented payload fields and retrieval APIs; then add synthetic end-to-end tests. Keep the existing Transaction adapter and its Transaction Type ID preflight out of the selected route.


## Focused webhook and Database Verification contract check (9 December 2026)

A focused review of Persona's current versioned API/webhook documentation confirms the implementation boundary:

### Workflow Run completion is not a verification outcome

Persona's documented `workflow-run.completed` webhook example contains:
- The Workflow Run resource ID (`wfr_...`) and `status: completed`.
- Workflow and Workflow Version relationships.
- A creator Event relationship and an `included` creator event object.

The example does not contain a Verification ID, a Verification status, the Workflow trigger input fields, or a Database Verification result. The included creator event in the published example is `inquiry.completed`, which is not a suitable correlation mechanism for this headless Database Verification requirement.

Reference:
- https://docs.withpersona.com/2026-09-29/api-reference/webhooks/workflow-run-events/webhook-workflow-run-completed

Persona's Events reference separately documents verification events such as `verification.created`, `verification.submitted`, `verification.passed`, and `verification.failed`. Their existence does not, by itself, prove how a verification created by a transactionless API-triggered Workflow Run is correlated to that Workflow Run or to the opaque Metadusk callback state.

Reference:
- https://docs.withpersona.com/2026-09-29/events

### Database Verification's documented API route remains Transaction-based

The current Database Verification Help Center page says its API method is to run a Database Verification via a Transaction with an accompanying Workflow containing the Run Database Verification action. It does not document the generic API-triggered Workflow Run as an alternative for Database Verification.

It also documents the high-level Verification result as `passed` or `failed`; this is a Verification outcome, not the Workflow Run's `completed` lifecycle state.

Reference:
- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/

### Engineering decision

Do not implement or enable Workflow Run webhook correlation by guessing that trigger inputs are echoed, that a creator event contains the verification result, or that a completed Workflow Run means a passed Database Verification. Do not add a durable event ledger to solve correlation; that would violate the stateless service boundary.

The Workflow Run trigger client remains a tested, isolated API client only. Runtime composition and webhook changes are blocked pending Persona's written confirmation of:
1. Database Verification support in an API-triggered Workflow Run without a Transaction or Inquiry.
2. The exact Verification event/resource relationship to the Workflow Run.
3. A supported way to correlate the resulting Verification to the opaque trigger reference.
4. Whether the relevant API-trigger, Verification, and Database Verification features are included in the account plan.

Current validation checkpoint:
- PR #188 head at the time of this note: `cd28034814ed88e787180796cb1de7c072162b67`.
- Pull request validation run #93: passed, including typecheck, compile, no-persistence checks, and all verification-service tests.
- This validates repository code only; it does not establish Persona product capability or country coverage.


## Runtime dependency audit (9 December 2026, head 229595c)

A source-level audit of the current PR head confirms that the no-Transaction Workflow Run client is isolated and that the active Persona adapter path still depends on Transactions.

### Confirmed code path

- `async-provider-runtime.ts` reads `METADUSK_PERSONA_SANDBOX_TRANSACTION_TYPE_ID` when no full country configuration file is supplied.
- It constructs `createPersonaTransactionClient()` and injects `submitTransaction` into each country adapter.
- The full configuration path also constructs `createPersonaTransactionClient()`.
- `persona-database-adapter.ts` exposes a `submitTransaction` dependency and submits the generated object containing `transactionTypeId`, `referenceId`, and mapped fields.
- `persona-database-fields.ts` requires `mapping.transactionTypeId` and returns it as part of the adapter input.
- `persona-transaction-client.ts` posts to `/api/v1/transactions` and sends `transaction-type-id` and `reference-id`.
- `persona-webhook-event.ts` accepts only `transaction.status-updated`, extracts `reference-id`, and normalizes Transaction statuses.
- `persona-workflow-run-client.ts` is separate: it calls the generic Workflow trigger endpoint and has no Transaction ID or Transaction Type ID input, but is not wired to the adapter or runtime.

### Consequence

The current runtime cannot be described as transactionless, even though the Workflow Run client itself is transactionless. Merely changing the runtime submitter would be unsafe: the adapter input contract, country mapping schema, webhook event parser, and callback outcome semantics would still be Transaction-specific. In addition, the documented Workflow Run completion event does not yet establish a Database Verification result or a verified correlation route.

### Safe engineering boundary

Do not connect the Workflow Run client to the live adapter until the provider-specific Database Verification and webhook correlation contracts are established. When that gate is met, the implementation needs a coherent replacement across:
1. The country mapping and input builder (remove Transaction Type ID from the mapping contract).
2. The adapter submission interface (accept workflow configuration and trigger fields, not a Transaction object).
3. Runtime configuration and secrets (Workflow ID and exact published trigger-schema mapping, with no Transaction Type ID).
4. Result retrieval and webhook normalization (documented Verification outcome and correlation only; never equate Workflow Run completion with approval).
5. Synthetic tests for the full submit → event/result → opaque callback path, with no persistent identity or verification state.

### Updated CI and PR state

At head `229595ceecd7f2bc337aeee45f0d9f0f1ca2689c`, both configured GitHub Actions validations passed:
- Push validation run #94: `48411850105`.
- Pull-request validation run #95: `48411854491`.

PR #188 remains open, draft, and unmerged. These runs validate the branch's configured checks only. They do not validate a live Persona request, transactionless Database Verification support, webhook correlation, plan entitlement, or any country's coverage. No production change or activation has occurred.


## Validation follow-up (9 December 2026, commit bbb52a4)

The documentation and PR metadata update at commit `bbb52a4526ad1bcfd24d7c66342c43f6359a44c0` completed both configured GitHub Actions validations successfully:
- Push validation run #96: `48413478127`.
- Pull-request validation run #97: `48413487229`.

This confirms the repository checks pass for the runtime dependency audit and PR description update. The implementation boundary is unchanged: the Workflow Run client remains isolated, the active Persona Database Verification adapter remains Transaction-based, and no transactionless Database Verification outcome/correlation contract has been confirmed. No provider request, country activation, merge, or deployment was performed.


## Latest repository validation checkpoint (9 December 2026)

The current PR head `66293831cd90a19411c639c7c3526add1e32a9e7` completed both configured GitHub Actions validations:

- Push validation run #98 (`48414244094`): passed.
- Pull-request validation run #99 (`48414255594`): passed.

Each run completed the Node 24 verification-service job, including dependency installation, TypeScript typecheck, no-persistence checks, compilation, and the full verification-service test suite. This is repository-level validation only. It does not qualify Persona's transactionless Database Verification capability, result correlation, account entitlements, or country coverage.

PR #188 remains open and draft. The Workflow Run client remains isolated; the active Persona Database Verification adapter and webhook event parser remain Transaction-based. No runtime switch, live Persona request, merge, deployment, or production activation was performed.


## Fresh Persona documentation review (9 December 2026)

Reviewed the current Persona API version `2026-09-29` documentation and Help Center pages again. This review adds useful evidence for the generic Workflow route, but does not close the Database Verification-specific no-Transaction requirement.

### What the current docs establish

1. **API-triggered Workflow Runs are supported.** Persona documents `POST /api/v1/workflows/{workflow-id}/trigger`, with caller-supplied values under `data.attributes.fields` as defined by the published Workflow Version trigger schema. The response is a `workflow-run` resource with a `wfr_` ID and initial `in_progress` status.
   - https://docs.withpersona.com/2026-09-29/api-reference/workflows/create-a-workflow-run
   - https://docs.withpersona.com/2026-09-29/workflows

2. **A generic Workflow Run can create a Verification from a Verification Template.** Persona's Run Verification step documentation says the selected Verification Template defines required fields and that Workflow trigger fields are the default values mapped into those fields. The step must be saved and published. The Help Center lists this action for Essential, Growth, and Enterprise plans, but not the Startup Program.
   - https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/

3. **Verifications can be created within a Workflow outside an Inquiry.** Persona's Creating a Verification article explicitly lists Workflow creation as a method independent of an Inquiry. It also says direct API creation is Enterprise-only and recommends Workflow or Inquiry instead.
   - https://help.withpersona.com/articles/3wK7xYJEsovSTTaZTAjXuU/

4. **API-only Persona integrations are Enterprise-only.** Persona's API introduction says API-only integration is limited to Enterprise and recommends Transactions to trigger subsequent Verifications and Reports through Workflows.
   - https://docs.withpersona.com/2026-09-29/api-introduction

### What remains specifically unresolved for Database Verification

The Database Verification product's own integration guide remains more specific than the generic Workflow documentation: its documented API path is a Transaction with an accompanying Workflow containing the **Run Database Verification** action. It does not state that the generic **Run Verification** action can run a Database Verification template from a transactionless API trigger.
- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/
- https://docs.withpersona.com/2026-09-29/integration-guide-database-verification-via-api

The distinction between the named **Run Verification** and **Run Database Verification** actions matters. We cannot assume they are interchangeable, or that a generic Verification Template workflow removes the Database Verification product's Transaction requirement.

The same Database Verification page states that at least two identifying attributes are required, with full name required, and that country-specific minimums vary. Its plan table lists Database Verification as unavailable on Startup Program, limited on Essential, and available on Growth and Enterprise. It also says the International Database Verification add-on must be requested; submitting the request does not enable it immediately. None of this confirms entitlement or coverage for this account or for NG, KE, ZA, GH, EG, RW, and SN.
- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/

### Direct Verification API is not yet a usable substitute

Persona's API introduction describes direct API creation of Verifications as an Enterprise-only capability. However, the public `2026-09-29` API reference's Verifications resource currently exposes Retrieve a Verification, redaction, PDF, and type-specific retrieval/operations; it does not document a general create-Database-Verification request contract. The documented Retrieve a Verification endpoint is GET-only and its example includes a nullable Transaction relationship, which does not prove how a new transactionless Database Verification would be created or correlated.
- https://docs.withpersona.com/2026-09-29/api-introduction
- https://docs.withpersona.com/2026-09-29/api-reference/verifications/
- https://docs.withpersona.com/2026-09-29/api-reference/verifications/retrieve-a-verification

Therefore, do not invent a `POST /verifications` or `POST /verification/databases` endpoint or payload. A direct API-only Verification route would need an exact supported endpoint, required fields, template binding, permissions, and correlation contract from Persona.

### Result and correlation findings

- Persona emits separate `verification.created`, `verification.submitted`, `verification.passed`, and `verification.failed` events.
- The documented `workflow-run.completed` payload contains a Workflow Run ID, lifecycle status, Workflow and Workflow Version relationships, and creator Event relationship. Its example creator event is `inquiry.completed`; it does not show a Verification ID/status or the trigger fields.
- The Retrieve a Workflow Run API returns a Workflow Run resource, but the published example shows lifecycle attributes and Workflow relationships, not a Verification result.
- The existence of Verification events does not prove a stable relation from a transactionless API-triggered Workflow Run to the Verification or to the opaque Metadusk callback token.

References:
- https://docs.withpersona.com/2026-09-29/events
- https://docs.withpersona.com/2026-09-29/api-reference/webhooks/workflow-run-events/webhook-workflow-run-completed
- https://docs.withpersona.com/2026-09-29/api-reference/workflows/retrieve-a-workflow-run

### Engineering conclusion and next technical gate

The new documentation makes the generic Workflow Run route more plausible, but Database Verification without a Transaction is still not documented. Keep the isolated Workflow Run client and do not wire it into the active adapter yet.

The next provider contract must answer these exact points for the actual Persona organization, environment, and plan:

1. Can the generic **Run Verification** action execute a **Database Verification** template when started by `POST /workflows/{workflow-id}/trigger`, with no Transaction, Inquiry, hosted UI, or customer interaction?
2. If not, is there a documented Enterprise-only direct Database Verification create endpoint that accepts the required fields and a caller-controlled opaque correlation value? Provide the exact endpoint, request schema, API permissions, and API version.
3. Which event or retrieval response provides the resulting Verification ID and final Verification status, and exactly how is it linked to the originating Workflow Run or caller-supplied correlation value?
4. Which plan/add-on and country-specific data-source entitlements are active for the target account and each intended country?

Until those points are documented, keep all Persona country routes disabled. Do not equate `workflow-run.completed` with `verification.passed`, and do not change the existing Transaction adapter into a nominally transactionless but unverified implementation.


## First approach selected: API-triggered Workflow + Run Verification (9 December 2026)

The selected experiment is the generic API-triggered Workflow path with a Run Verification action. This remains transactionless at the API trigger boundary; it must not be silently converted to a Transaction or Inquiry flow.

### New positive evidence

- Persona's current Run Verification step guide says a Workflow can create a Verification from a selected Verification Template. The Workflow trigger fields can be mapped into the Verification's required fields. The step is available on Essential, Growth, and Enterprise plans (not Startup Program).
  - https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/
- Persona's documented `verification.passed` webhook example explicitly shows resource type `verification/database`, a final `status`, and individual database comparison checks. This proves that the Verification event contract can represent a database verification result.
  - https://docs.withpersona.com/2026-09-29/api-reference/webhooks/verification-events/webhook-verification-passed
- Persona's event catalog lists `verification.created`, `verification.submitted`, `verification.passed`, `verification.failed`, and the Workflow Run lifecycle events.
  - https://docs.withpersona.com/2026-09-29/events

### Correlation gap found in the published payloads

The documented `verification.passed` example exposes the Verification resource and its `inquiry`, `template`, and `inquiry-template-version` relationships. It does not expose a Workflow Run ID, the API trigger fields, or a caller-provided reference field. The documented `GET /workflow-runs/{workflow-run-id}` response exposes the Workflow Run status, timestamps, Workflow and Workflow Version relationships; it does not expose Workflow outputs or a Verification relationship.

References:
- https://docs.withpersona.com/2026-09-29/api-reference/webhooks/verification-events/webhook-verification-passed
- https://docs.withpersona.com/2026-09-29/api-reference/workflows/retrieve-a-workflow-run

Therefore:
1. A `verification.passed` event with `type=verification/database` is a genuine verification result, unlike `workflow-run.completed`.
2. The documented event and Workflow Run retrieval contracts do not, by themselves, correlate that result to the opaque Metadusk callback state supplied to the API trigger.
3. Do not correlate by timestamp, submitted identity fields, customer data, or guessing which run produced the event.
4. Do not relay a result until a supported correlation channel is proven. Investigate whether a published Workflow can securely call a Metadusk server-to-server callback carrying both the trigger's opaque state and the completed Verification outcome, or whether Persona exposes another documented relationship/API for this purpose. Any callback must meet the project's signed/authenticated server-to-server requirement and must not create an Inquiry or Transaction dependency.

### Current implementation decision

Keep the existing Workflow Run client and its tests. Do not wire it into the provider runtime yet: the API trigger is implemented, but the Workflow's database-verification capability for this no-Transaction path and the result-to-callback correlation contract are not yet demonstrated end-to-end. Keep every Persona route disabled. The next engineering task is to validate the secure Workflow-to-Metadusk result callback path and then add a separate Workflow Run result adapter plus synthetic end-to-end tests. No live credentials, real identity data, merge, deployment, or production activation is authorized by this experiment.


### Candidate result callback: signed Make HTTPS Request action

A potentially viable correlation path has been identified in Persona's Workflow product:

- The **Make HTTPS Request** Workflow action can POST a custom JSON body to an external service, configure request headers, and use a Persona Secret to sign the request with a Persona HMAC signature.
- Persona's documentation explicitly describes this action as a way to deliver more precise information back to an external system, similar to a webhook.
- The same signature format can be validated using the existing raw-body Persona HMAC verification implementation, provided the workflow action is configured with the matching secret and the documented signature format.
- The API-triggered Workflow has access to the original trigger fields through its `trigger` method-chain root. That provides a possible way to echo the opaque Metadusk callback-state token into the signed callback body.

References:
- https://help.withpersona.com/articles/5QOFu1KYFl4l14DTWSnbV1/
- https://docs.withpersona.com/2025-12-08/workflows-best-practices
- https://help.withpersona.com/articles/nlTpuEIPeSmXpKY4Bgs9ac/
- https://help.withpersona.com/articles/6ADlpksU5PGtbzlxiT6KEh/

Important limitation: Persona's public method-chain guide explains how to read trigger fields and related objects, but does not explicitly document the exact method-chain path for the output of a standalone Run Verification action in an API-triggered Workflow. The callback body can likely carry the original trigger reference, but the exact supported path for the Verification ID, type, final status, and check results must be confirmed in the Workflow editor's field picker or with Persona. Do not guess method-chain expressions or build a parser around guessed fields.

The Make HTTPS Request action is listed as Growth and Enterprise only (not Startup Program or Essential). This is an additional account-plan gate.

This is now the preferred transactionless experiment:
1. API-triggered Workflow receives the normalized identity fields plus the opaque callback-state token.
2. Workflow executes the configured Run Verification action using the intended Database Verification template.
3. A subsequent Make HTTPS Request action POSTs the opaque trigger-state token and actual Verification result to Metadusk.
4. Persona signs that outgoing request using its configured Persona Secret; Metadusk verifies the signature against the raw request body, validates the exact schema, and relays only a provider-neutral result.
5. Workflow completion alone is never accepted as a verification result.

Before runtime wiring, confirm that the account supports this combination (API trigger + Database Verification Run Verification template + Make HTTPS Request), that the Run Verification step exposes its result to the later action, and that no Inquiry or Transaction is created. This combination could solve the callback correlation gap without a Transaction ID, but it has not yet been exercised against the actual Persona sandbox account.


## Documentation correction and result-callback feasibility review (9 December 2026)

### Correct plan entitlement

The current Persona Help Center's Run Verification page lists Essential, Growth, and Enterprise. The current Make HTTPS Request page lists **Enterprise only**; it is unavailable on Startup Program, Essential, and Growth. Earlier notes in this document that described Make HTTPS Request as Growth + Enterprise were incorrect and are superseded here.

- Run Verification plans: https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/
- Make HTTPS Request plans: https://help.withpersona.com/articles/5QOFu1KYFl4l14DTWSnbV1/

Therefore the proposed combination requires an Enterprise entitlement for the callback action, even though the Run Verification action itself is available on lower plans.

### What current method-chain documentation actually proves

Persona's current Method Chains guide says:
- Workflow action steps use the same `trigger` root as Workflow conditional steps.
- An API-triggered Workflow can access data passed in the API trigger body.
- Method chains can navigate attributes and relationships of the trigger object and objects available in that action's context.
- The guide's examples of verification relationships are attached to an Inquiry trigger (for example, `trigger > verification_government_id`); it does not document a generic path from an API-triggered Workflow's standalone Run Verification action to that action's newly created Verification object.

References:
- https://help.withpersona.com/articles/6ADlpksU5PGtbzlxiT6KEh/
- https://docs.withpersona.com/2026-09-29/workflows

The Run Verification step guide confirms that the selected Verification Template determines the checks and that the Workflow trigger fields can be mapped into its required fields. It does not document the result object's method-chain name or how a later Make HTTPS Request action accesses that result.

- https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/

The Make HTTPS Request guide confirms a later Workflow action can POST a custom JSON body and can sign the request with a Persona Secret; its optional Response Schema is for receiving a response back from Metadusk, not for exposing the preceding Verification result.

- https://help.withpersona.com/articles/5QOFu1KYFl4l14DTWSnbV1/
- https://docs.withpersona.com/2025-12-08/workflows-best-practices

### Engineering conclusion

The signed callback is a viable transport mechanism, but the critical value binding is not established by public docs: we do not yet know whether the Make HTTPS Request action's method-chain picker exposes the standalone Run Verification result in this API-triggered workflow.

Do not invent a chain such as `steps.run_verification.verification.status`. It is not documented. The actual Workflow editor must show the available output in its picker, or Persona Support must confirm the exact supported method chain / result object.

The safest no-Transaction experiment is now precisely defined:
1. Configure an API-triggered Workflow with required identity input fields and the opaque Metadusk callback reference.
2. Add Run Verification using a Database Verification template.
3. Inspect the subsequent Make HTTPS Request action's method-chain picker for the result created by that exact Run Verification step.
4. If available, POST the opaque trigger reference plus the actual Verification ID, type, final status, and any required check summary; sign with a dedicated Persona Secret.
5. Metadusk verifies the HMAC over raw bytes, validates a strict schema, rejects duplicate/out-of-order/unknown outcomes, and only then relays a provider-neutral result.
6. If the picker does not expose the result, do not send a success-like callback. Use a supported Verification event plus a documented correlation mechanism only if Persona confirms one; otherwise the transactionless route remains blocked.

No live request, runtime wiring, country activation, merge, or deployment has occurred.


## Full public-contract cross-check (9 December 2026)

This pass checked Persona's current Help Center, versioned developer documentation, event catalog, and the published 2026-09-29 OpenAPI specification.

### Standalone Verification capability: newly confirmed at the generic product level

Persona's current **Creating a Verification** article explicitly identifies three creation methods:
1. As part of an Inquiry.
2. Within a Workflow, for a Verification not included in an Inquiry Template or when a Verification Template is used independently.
3. Directly through Verification API endpoints (Enterprise-only; Persona says this is not its recommended path).

This is stronger evidence that Persona Workflows can create Verifications independently of an Inquiry. The Run Verification action uses a Verification Template and accepts values mapped from the Workflow trigger fields.

References:
- https://help.withpersona.com/articles/3wK7xYJEsovSTTaZTAjXuU/
- https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/

### Important distinction: generic Run Verification vs Database Verification API guide

The generic Workflow documentation describes **Run Verification** as a Workflow action that creates a Verification from a Verification Template. The Database Verification-specific API guide still documents the Transaction-based path and tells integrators to create a Transaction with a configured Transaction Type and Workflow. It does not explicitly state that a transactionless API-triggered Workflow can execute a Database Verification template.

Therefore the updated evidence supports "Workflow can create standalone Verifications" but does not conclusively establish "API-triggered Workflow can run this account's Database Verification product without a Transaction". Persona must confirm that exact product combination.

References:
- https://help.withpersona.com/articles/3wK7xYJEsovSTTaZTAjXuU/
- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/
- https://docs.withpersona.com/2026-09-29/integration-guide-database-verification-via-api

### Direct API creation: Enterprise-only statement, but no usable public create contract

The Help Center says direct Verification API creation is Enterprise-only and not recommended over Workflow or Inquiry. However, the public 2026-09-29 OpenAPI specification lists the generic Verification resource as GET retrieval, redaction, and PDF operations; the Database Verification-specific resource path is also retrieval-only. It does not define a general POST create operation for `/verifications` or `/verification/databases`.

This means the Enterprise-only statement is not enough to implement a direct-create client. Do not infer an undocumented URL, request body, template field, or permission scope. Ask Persona for the exact API endpoint and schema if this route is proposed.

References:
- https://help.withpersona.com/articles/3wK7xYJEsovSTTaZTAjXuU/
- https://github.com/persona-id/persona-openapi/blob/main/2026-09-29/openapi.yaml
- https://docs.withpersona.com/2026-09-29/api-reference/verifications/

### Event payload and correlation

The current `verification.passed` webhook example confirms a real Database Verification result can be represented as:
- resource type `verification/database`
- final `status: passed`
- a `checks` array with individual comparison results
- a Verification ID

The example's relationships include an Inquiry and a Verification Template; its Transaction relationship is null. It does not include a Workflow Run ID or caller-provided API-trigger reference. This example is not proof of the exact relationship shape for a standalone Workflow-created Database Verification.

Persona's Method Chains guide confirms that Workflow action steps use the `trigger` root and that API trigger inputs can be read from that root. It does not document the exact method-chain expression for the output of a preceding standalone Run Verification action. The field picker in the actual Workflow editor or written support confirmation is still required.

References:
- https://docs.withpersona.com/2026-09-29/api-reference/webhooks/verification-events/webhook-verification-passed
- https://help.withpersona.com/articles/6ADlpksU5PGtbzlxiT6KEh/
- https://docs.withpersona.com/2026-09-29/events

### Correct plan gates

- Run Verification: Essential, Growth, Enterprise; not Startup Program.
- Make HTTPS Request: Enterprise only.
- Direct Verification API creation: Enterprise only, and not recommended by Persona.
- Database Verification: product-specific plan and international add-on requirements still need account-side confirmation.

References:
- https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/
- https://help.withpersona.com/articles/5QOFu1KYFl4l14DTWSnbV1/
- https://help.withpersona.com/articles/3wK7xYJEsovSTTaZTAjXuU/
- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/

### Engineering conclusion

The best candidate remains an API-triggered Workflow that creates a standalone Database Verification through Run Verification, then uses a signed Make HTTPS Request action to return the actual result and original opaque trigger reference. This is now supported by generic product documentation, but the specific Database Verification no-Transaction path and the method-chain binding for the created Verification output remain unconfirmed.

Do not wire runtime or enable countries until Persona confirms:
1. The Database Verification template can be executed from an API trigger with no Transaction or Inquiry.
2. The exact supported method-chain/output binding for Verification ID, type, final status, and checks in a later Make HTTPS Request action.
3. The callback can include the original opaque trigger reference and is signed using the configured Persona Secret.
4. The actual account plan and country coverage/add-on support the target countries.

### CI root cause identified

The latest PR validation run #135 failed one test after TypeScript typecheck passed and 299 of 300 tests passed. The failing Workflow Version transport test never reached its injected DNS lookup because the shared test API-key fixture contained underscores in the suffix, while the client correctly rejects characters outside its configured sandbox-key syntax. This was a fixture error, not a DNS transport failure.

The fixture was corrected in commit `8695fa84ba4c91249a568dce4ad2f64b4cd12b7f` to use a syntactically valid test-only sandbox key. A new PR validation run is required; do not report CI as passing until that run completes.


## Country-level public evidence review (9 December 2026)

Persona's Help Center provides explicit Database Verification country pages for three of the eight requested markets:

| Country | Public Persona evidence | Published default input outline | Published plan gate |
|---|---|---|---|
| Nigeria (NG) | Country-specific Database Verification page exists | Name, birthdate, one supported national ID (including BVN, NIN, Voter ID, Driver's License, or vNIN), and address | Growth or Enterprise; not Startup Program or Essential |
| Kenya (KE) | Country-specific Database Verification page exists | Name, birthdate, one of Kitambulisho / Passport Number / Alien Card Number, and address | Growth or Enterprise; not Startup Program or Essential |
| South Africa (ZA) | Country-specific Database Verification page exists | Name, birthdate, South African ID number, and address | Growth or Enterprise; not Startup Program or Essential |
| Ghana (GH) | No country-specific Database Verification page found in this public search | Not established | Not established |
| Egypt (EG) | No country-specific Database Verification page found in this public search | Not established | Not established |
| Uganda (UG) | No country-specific Database Verification page found in this public search | Not established | Not established |
| Rwanda (RW) | No country-specific Database Verification page found in this public search | Not established | Not established |
| Senegal (SN) | No country-specific Database Verification page found in this public search | Not established | Not established |

Public country pages:
- Nigeria: https://help.withpersona.com/articles/4mqz5Maigq6eNmOmyK6JGT/
- Kenya: https://help.withpersona.com/articles/2gTrt2bnoBlFumtloD1c6s/
- South Africa: https://help.withpersona.com/articles/qQoTTJj7lgX8nJD9YHck5/

**Important:** A public country page confirms that Persona documents an off-the-shelf solution for that market; it does not prove this account's entitlement, available data-source depth, custom template configuration, or API-triggered Workflow compatibility. The public country pages describe their default inputs as being collected through an Inquiry flow. Their existence does not remove the need to confirm the independent Workflow path.

Persona says the complete Database Verification coverage map is account-gated and accessible to customers with an active plan/program. It lists supported countries and verifiable attributes (name, address, birthdate, national ID, phone, email). Therefore public search cannot reliably qualify the other five countries or verify the account's complete coverage.

- https://help.withpersona.com/articles/2e5oF5LSDBKT0ZsYaj45in/
- https://help.withpersona.com/articles/kXgdUdfFqp6RlznUp3Y1f/

Persona also states that African residents may be verified using SmileID as a third-party provider. This is an additional provider/data-processing detail that must be included in any privacy, subprocessor, and contractual review; it does not establish the exact country coverage or the no-Transaction Workflow API contract.

- https://help.withpersona.com/articles/64ypmBDSnUmmIq1GYBesRd/

### Country qualification decision

Do not mark NG, KE, or ZA as ready solely because public pages exist. Keep all eight countries at `not_assessed` until Persona confirms:
- the active account's country/attribute matrix from its Coverage Map;
- the actual national identifier and address inputs accepted by the configured Database Verification template;
- the data-source provider(s), including any SmileID processing;
- the plan and International Database Verification add-on entitlements;
- transactionless API-triggered Workflow execution and signed result callback for each market.

For GH, EG, UG, RW, and SN, no public country-specific Persona Database Verification evidence was found in this search. Treat these as unverified, not as unsupported or supported.


## Superseding correction: Make HTTPS Request plan availability (9 December 2026)

A fresh open of Persona's current Help Center article, last updated 23 November 2026, shows that **Make HTTPS Request is available on Growth and Enterprise**, and unavailable on Startup Program and Essential. Earlier statements in this research document that described it as Enterprise-only are incorrect and are superseded by this correction.

The currently documented plan gates are therefore:
- Run Verification: Essential, Growth, Enterprise.
- Make HTTPS Request: Growth, Enterprise.
- Database Verification (general): Growth, Enterprise; Essential is limited.
- Database Verification country pages for NG, KE, ZA: Growth, Enterprise; unavailable on Startup Program and Essential.
- Direct API creation of Verifications: Enterprise-only, according to the Creating a Verification Help Center article; this direct route remains without a published create contract in the current OpenAPI spec.

Thus the public documentation suggests **Growth is the lowest plan tier that could satisfy the generic Workflow + Make HTTPS Request + NG/KE/ZA Database Verification combination**, subject to the International Database Verification add-on and account-specific country coverage. This is a documented plan comparison, not confirmation that the specific transactionless Database Verification workflow works for the account.

Source:
- https://help.withpersona.com/articles/5QOFu1KYFl4l14DTWSnbV1/ (last updated 23 November 2026)


## Superseding correction: current Make HTTPS Request plan table (9 December 2026)

The current Persona Help Center page was reopened directly and its plan table checked. It states:

- Run Verification: Essential, Growth, Enterprise; unavailable on Startup Program.
- Make HTTPS Request: **Enterprise only**; unavailable on Startup Program, Essential, and Growth.
- Database Verification: Growth and Enterprise available; Essential limited; unavailable on Startup Program.
- Direct API creation of Verifications: Enterprise-only per the Creating a Verification article, but the currently published 2026-09-29 OpenAPI specification still does not provide a general POST create-Verification operation or a documented Database Verification create payload.

This section supersedes the immediately preceding note that incorrectly stated Make HTTPS Request was available on Growth. The Growth plan is not sufficient for the documented signed callback action. The minimum publicly documented plan tier for the proposed Workflow + Run Verification + Make HTTPS Request callback combination is Enterprise, subject to Database Verification add-on and account/country coverage.

Current official source pages, checked directly on 9 December 2026:
- https://help.withpersona.com/articles/5og9iSBjuzRbdpjHPwMUBH/ (Run Verification plan table)
- https://help.withpersona.com/articles/5QOFu1KYFl4l14DTWSnbV1/ (Make HTTPS Request plan table)
- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/ (Database Verification plan table and API integration method)
- https://help.withpersona.com/articles/3wK7xYJEsovSTTaZTAjXuU/ (Creating a Verification; direct API Enterprise-only)

The Database Verification page still describes API execution via a Transaction with a Workflow containing the **Run Database Verification** action. The generic Run Verification step supports Verification Templates and accepts trigger fields, but public docs do not explicitly say this action is equivalent to Run Database Verification or that it works from an API-triggered Workflow without a Transaction. This is the primary provider-side blocker.
