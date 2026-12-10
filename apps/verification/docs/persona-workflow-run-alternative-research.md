# Persona Workflow Run alternative

**Status: reopened by the project owner on 2026-12-10; selected for the current PR implementation.**

The project owner explicitly directed the implementation to use the API-triggered Workflow path: Workflow Trigger → Workflow Run → Run Verification → Database Verification. This route keeps customer-facing consent, profile collection and document upload in Metadusk Identity.

The current implementation uses the Workflow Run API with file-valued trigger inputs, validates the live published Workflow Version schema before submission, and retrieves run lifecycle state with `GET /api/v1/workflow-runs/{id}`. MTS returns an AES-256-GCM encrypted, expiring, tenant-bound verification ID and exposes authenticated status polling without database persistence. The documented Retrieve Workflow Run resource exposes lifecycle status but no verification decision; completed runs without an explicit decision are returned as `not_verified`.

This route does not create an Inquiry or directly create a Transaction. It remains sandbox-only and disabled until the actual Workflow ID, exact published trigger schema, documented decision source and synthetic end-to-end polling run are verified.

No country is qualified by this decision. No production activation, merge or deployment is authorized.
