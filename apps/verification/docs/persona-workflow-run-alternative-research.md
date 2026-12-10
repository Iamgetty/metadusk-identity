# Persona Workflow Run alternative

**Status: selected for the current PR implementation; sandbox-only and disabled.**

The project owner directed MTS to use the API-triggered Workflow path: API Trigger → Find or Create Account → Create Inquiry → Output. Customer-facing consent, profile collection and document upload remain in Metadusk Identity.

The current implementation pins the exact configured Workflow Version ID and validates that it is published, live and `trigger-api` before submission. It sends validated profile/document fields plus a pseudonymous Account Reference ID that is unique to the tenant, subject and verification attempt. The configured Workflow maps that field into Find or Create Account's Reference ID identifier, then creates one Inquiry attached to that Account using the configured template.

MTS polls List Inquiries using the exact `filter[reference-id]` value and requires one Inquiry, exact reference equality, and the expected template relationship. The returned verification handle is AES-256-GCM encrypted, expiring and tenant-bound. Only Inquiry `approved` maps to verified; Workflow Run completion alone never means verified.

**Known trade-off:** Persona creates a separate Account for each verification attempt. This avoids relying on an Inquiry note field that is not configured in the confirmed Workflow, and avoids undocumented Workflow Run outputs or ambiguous searches across multiple Inquiries on a shared Account. The resulting Account duplication must be explicitly accepted before any route can be enabled.

No Transactions API, resource, status, webhook, Persona callback, or Make HTTPS Request action is used. No country is qualified by this decision. No production activation, merge or deployment is authorized.
