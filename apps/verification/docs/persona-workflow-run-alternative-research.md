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
