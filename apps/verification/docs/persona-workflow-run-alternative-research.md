# Persona Workflow Run alternative

**Status: reopened by the project owner on 2026-12-10; selected for the current PR implementation.**

The project owner explicitly directed the implementation to use the API-triggered Workflow path: Workflow Trigger → Workflow Run → Run Verification → Database Verification. This route keeps customer-facing consent, profile collection and document upload in Metadusk Identity.

The current implementation pins the exact configured Workflow Version ID and validates that it is published, live and `trigger-api` before submission. It sends file-valued trigger inputs, a stable tenant-scoped Account Reference ID derived from the tenant subject reference, and a separate unique opaque attempt note. The configured Workflow uses the stable reference in Find or Create Account, creates an Inquiry attached to that Account, and uses Update Object to set the Inquiry note from the attempt-token input. MTS returns an AES-256-GCM encrypted, expiring, tenant-bound verification ID and polls List Inquiries by exact note without database persistence. Only one exact Inquiry match with the expected template is accepted; only Inquiry `approved` maps to verified. Workflow Run lifecycle is used only to stop waiting when a run ends without creating its correlated Inquiry.

The Workflow creates the Inquiry internally; MTS does not create it directly. No Transaction API, resource, status, webhook, Persona callback, or Make HTTPS Request action is used. The route remains sandbox-only and disabled until the actual Workflow action graph and synthetic end-to-end note-correlation polling are verified.

No country is qualified by this decision. No production activation, merge or deployment is authorized.
