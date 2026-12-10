# Persona API-triggered Workflow integration

**Selected design: Sandbox-only, disabled by default.**

The confirmed Persona Workflow is API Trigger → Find or Create Account → Create Inquiry → Output. MTS submits the Workflow through Persona's API-trigger endpoint. The Workflow creates the Inquiry and attaches it to the Account produced by Find or Create Account.

The API-trigger schema has one required top-level `fields` object. MTS supplies the configured nested profile, evidence and Account Reference fields there. The exact Workflow and published API-trigger version are pinned and validated before submission.

## Result correlation

MTS derives a pseudonymous Account Reference ID scoped to tenant + subject + attempt. It is deterministic for retries of the same attempt and unique across attempts. MTS polls List Inquiries with `filter[reference-id]`, requiring exactly one result, exact reference equality, no additional page and the expected Inquiry Template relationship.

The encrypted, expiring, tenant-bound verification handle carries the Workflow Run ID and Inquiry reference. No durable verification state is stored.

## Outcome rules

Inquiry `approved` is the only status that maps to `verified`. `created`, `pending` and `needs_review` remain processing. `declined`, `failed`, `expired`, and terminal `completed` without explicit approval map to not verified. Workflow Run completion alone never means verified. Ambiguous or mismatched Inquiry results fail closed.

## Trade-off and exclusions

A separate Persona Account is created for each verification attempt. This is the selected exact-correlation method because the confirmed Workflow has no Inquiry-note mapping or Update Object step. It sacrifices stable Account grouping across attempts, but avoids undocumented Workflow Run outputs and ambiguous matching.

No Persona Transactions API/resource/status/event, callbacks, webhooks, or Make HTTPS Request action is used. No real customer data, production activation, merge or deployment is authorized. The adapter remains disabled pending synthetic Sandbox end-to-end qualification.
