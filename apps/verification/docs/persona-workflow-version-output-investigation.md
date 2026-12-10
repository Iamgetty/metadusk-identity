# Persona Workflow Version output investigation

**Status: reopened by the project owner on 2026-12-10; relevant to the selected Workflow integration.**

The Workflow Version client is used read-only to retrieve the published sandbox API-trigger input/output schema for the configured Workflow ID. The runtime requires a live published `trigger-api` version and rejects missing required fields or unknown mapped fields before it submits evidence.

Declared output names alone are not verification outcomes. The integration does not infer approval from Workflow Run lifecycle status or from an output's existence. The final result must be explicitly mapped by the Persona Workflow's Make HTTPS Request action and sent to the MTS callback endpoint with the encrypted callback token.

This investigation does not qualify any country or authorize production use. All adapters remain disabled until a synthetic end-to-end sandbox test passes.
