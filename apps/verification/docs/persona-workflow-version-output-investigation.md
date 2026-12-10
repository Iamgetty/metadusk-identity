# Persona Workflow Version output investigation

**Status: reopened by the project owner on 2026-12-10; relevant to the selected Workflow integration.**

The Workflow Version client is used read-only to retrieve the published sandbox API-trigger input/output schema for the configured Workflow ID. The runtime requires a live published `trigger-api` version and rejects missing required fields or unknown mapped fields before it submits evidence.

Declared output names alone are not verification outcomes. The integration does not infer approval from Workflow Run lifecycle status or from an output's existence. The current Retrieve Workflow Run API documents lifecycle status only. MTS polls that resource and treats a completed run without a separately documented machine-readable decision as `not_verified`; output-field names or lifecycle completion are never approval.

This investigation does not qualify any country or authorize production use. All adapters remain disabled until a synthetic end-to-end sandbox test passes.


## Additional decision-source research — 2026-12-10

The current API-triggered Workflow Run route still has no documented final verification decision in the Workflow Run resource:

- The Retrieve Workflow Run API documents lifecycle attributes such as `status`, `created-at` and `completed-at`; its documented resource example does not expose a decision or result attribute: https://docs.withpersona.com/2026-09-29/api-reference/workflows/retrieve-a-workflow-run
- The `workflow-run.completed` webhook example likewise carries the completed Workflow Run lifecycle resource and its workflow/version/event relationships, not a verification decision: https://docs.withpersona.com/2026-09-29/api-reference/webhooks/workflow-run-events/webhook-workflow-run-completed
- Persona's Database Verification integration guide says to listen for `transaction.status-updated` to learn the result. It documents transaction statuses including `approved`, `declined`, `needs_review` and `errored`: https://docs.withpersona.com/2026-09-29/integration-guide-database-verification-via-api
- The documented `transaction.status-updated` payload contains the transaction status and a `reviewer` relationship whose resource is a Workflow Run. This could correlate a resulting transaction to the Workflow Run that reviewed it: https://docs.withpersona.com/2026-09-29/api-reference/webhooks/transaction-events/webhook-transaction-status-updated

**Qualification still required:** the actual published API-trigger Workflow must be shown to create or update the relevant Transaction, and Persona must confirm that the resulting transaction status is the authoritative decision for the configured verification path. The current public List Transactions contract does not, in the retrieved documentation, establish a filter by reviewer Workflow Run ID. Do not invent such a filter or infer a decision from Workflow Run completion.

Until this is proven against the actual sandbox Workflow and its published schema, MTS continues to fail closed: completed Workflow Run without a separate verified decision remains `not_verified`. No adapter or country route is enabled by this research.
