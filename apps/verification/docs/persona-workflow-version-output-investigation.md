# Persona Workflow Version output investigation

**Status: reopened by the project owner on 2026-12-10; relevant to the selected Workflow integration.**

The Workflow Version client is used read-only to retrieve the published sandbox API-trigger input/output schema for the configured Workflow ID. The runtime requires a live published `trigger-api` version and rejects missing required fields or unknown mapped fields before it submits evidence.

Declared output names alone are not verification outcomes. The integration does not infer approval from Workflow Run lifecycle status or from an output's existence. The current Retrieve Workflow Run API documents lifecycle status only. MTS polls that resource and treats a completed run without a separately documented machine-readable decision as `not_verified`; output-field names or lifecycle completion are never approval.

This investigation does not qualify any country or authorize production use. All adapters remain disabled until a synthetic end-to-end sandbox test passes.


## Non-Transaction decision-source investigation — 2026-12-10

**Architecture constraint:** Persona Transactions and Transaction events are explicitly out of scope. The implementation must not call Transaction endpoints, consume Transaction webhooks, or derive verification outcomes from Transaction resources or statuses.

The documented Retrieve Workflow Run API exposes lifecycle attributes such as `status`, `created-at` and `completed-at`; the documented `workflow-run.completed` webhook likewise describes Workflow Run lifecycle and relationships. These contracts do not, by themselves, establish a machine-readable identity decision.

The remaining research is restricted to official, documented non-Transaction mechanisms: published Workflow Version output schemas, Workflow Run output/result fields or related Workflow resources/events. Each candidate must be verified against the current API schema and the actual configured sandbox Workflow. Do not infer semantics from output field names, output presence, timestamps, or lifecycle completion.

Current fail-closed behavior remains mandatory:
- `in_progress` → `processing`.
- `completed` without a separately documented decision → `completed / not_verified`.
- Missing, malformed, ambiguous, or unknown decision data never maps to `verified`.

No Transaction API, Transaction event, or Transaction status is an allowed fallback. No adapter or country route is enabled by this research.
