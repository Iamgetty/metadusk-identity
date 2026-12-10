# Persona Workflow Run alternative

**Status: reopened by the project owner on 2026-12-10; selected for the current PR implementation.**

The project owner explicitly directed the implementation to use the API-triggered Workflow path: Workflow Trigger → Workflow Run → Run Verification → Database Verification. This route keeps customer-facing consent, profile collection and document upload in Metadusk Identity.

The current implementation uses the Workflow Run API with file-valued trigger inputs, validates the live published Workflow Version schema before submission, and returns final results through a configured Workflow Make HTTPS Request action to the provider-neutral MTS callback endpoint.

This route does not create an Inquiry or directly create a Transaction. It remains sandbox-only and disabled until the actual Workflow ID, exact published trigger schema, final callback action and synthetic end-to-end run are verified.

No country is qualified by this decision. No production activation, merge or deployment is authorized.
