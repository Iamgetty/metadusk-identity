# Persona API-triggered Workflow integration

## Confirmed Sandbox Workflow

- Workflow: `wfl_A1bYKFHMbpUMAMC7fqAVLChAcMheCd`
- Workflow Version: `wfv_A1bYKFHPpw6dcdHu8rBXUEeVtEmWM7`
- Published, live and `trigger-api`; exact-version read-only preflight passed.
- Confirmed graph: API Trigger → Find or Create Account → Create Inquiry → Output.
- The API Trigger schema exposes one required top-level `fields` object. Configured custom fields are nested inside it.
- **Confirmed trigger field key:** `mts_account_reference`.
- **Confirmed Find or Create Account → Identifier expression:** `Trigger_params.fields.mts_account_reference`.
- The Workflow Version declares one required top-level object input named `fields`. Its expanded API Trigger schema requires two string properties: `mts_callback_state` and `mts_account_reference`. MTS sends both directly inside `data.attributes.fields`. The callback-named value is an opaque inert compatibility value only; this integration has no callback endpoint, webhook, or delivery action.

The older Workflow `wfl_A1bYKFH2nzGbpDUTK6aruQbbPeb5uu` / version `wfv_A1bYKFHPX8wSTSsn5RpPcP12SWdqcg` is historical and incompatible: it is event-triggered, not API-triggered. Do not configure it.

## Confirmed Inquiry Template field inventory

The project owner previously supplied a Persona Dashboard screenshot for the selected template, **KYC + AML: GovID + Selfie**. Preserve these exact field keys; do not ask the owner to resend the screenshot:

| Persona field key | Intended source |
| --- | --- |
| `country_code` | Verification request country code |
| `selected_id_class` | Explicitly selected government-ID class |
| `front_photo` | Government ID front evidence |
| `back_photo` | Government ID back evidence |
| `center_photo` | Center selfie capture |
| `left_photo` | Left-angle selfie capture |
| `right_photo` | Right-angle selfie capture |

This is a recovered field-name inventory, not proof that every field is required or that the configured Workflow currently accepts each value. The selected ID class must use an exact option value accepted by the template; do not infer that value from a display label.

### Implementation compatibility finding

The current MTS request contract supports only one `selfie` evidence item. The Persona adapter also maps one evidence type to one Persona field. Consequently, it cannot faithfully populate all three distinct selfie-angle fields (`center_photo`, `left_photo`, `right_photo`) from the current request contract. Do not duplicate one selfie image into three fields or treat a single capture as three-angle liveness evidence.

The adapter's profile mapper also has no direct mapping for the request country code or the selected ID-class value as standalone Persona fields. These need explicit, validated mapping support. Until that request-contract and adapter work is completed and tested with synthetic fixtures, the selected template mapping is **not implementation-complete** and the Persona adapter must remain disabled.

The project owner has confirmed that the security, privacy, legal and operational reviews are approved. This confirmation does not itself activate the adapter, qualify the template's accepted ID-class option values, authorize production credentials, or authorize deployment.

## Request and result flow

1. The consuming product owns consent, profile collection, evidence capture, progress and customer-facing decisions.
2. MTS validates tenant authorization, country, product/assurance scope, consent, profile and evidence before provider submission.
3. MTS derives an opaque pseudonymous Account Reference ID scoped to tenant + subject + verification attempt. Retries of the same attempt use the same correlation ID; distinct attempts get distinct references.
4. MTS maps the configured profile and document fields into Persona's top-level `fields` object. The reference field is `mts_account_reference`, mapped in Persona to Find or Create Account's Reference ID identifier.
5. MTS validates the exact published Workflow Version and submits the API-triggered Workflow Run. Persona's Workflow creates the Inquiry and attaches it to the Account returned by Find or Create Account.
6. MTS returns an AES-256-GCM encrypted, expiring, tenant-bound verification handle. It contains the Workflow Run ID and Inquiry correlation reference; no durable verification state is stored.
7. On authenticated polling, MTS decrypts the handle in memory and queries Persona List Inquiries with `filter[reference-id]`. It requires exactly one matching Inquiry, exact reference equality, no additional page, and the configured Inquiry Template relationship.
8. MTS bases the verification outcome on the Inquiry status—not Workflow Run completion.

## Outcome mapping

- Inquiry `approved` → `completed / verified`.
- `created`, `pending`, `needs_review` → `processing`.
- `declined`, `failed`, `expired`, or terminal `completed` without explicit approval → `completed / not_verified`.
- No Inquiry yet → `processing` while the Workflow is still running.
- Unknown statuses, multiple matches, pagination, mismatched reference/template, malformed responses, provider errors, expired or tenant-mismatched handles fail closed. Never infer approval from Workflow Run completion.

## Correlation trade-off

The confirmed Workflow has no configured Inquiry-note mapping or Update Object step. The selected supported correlation method uses a separate Persona Account Reference ID for each verification attempt. This avoids undocumented output fields, callbacks, webhooks, Transactions, and Make HTTPS Request. It also means separate Persona Accounts are created for separate attempts rather than grouping all attempts under one stable Account. This is an intentional trade-off. The synthetic Sandbox path is qualified; the adapter remains disabled pending the separate production-readiness and activation review.

## Security and privacy

- Persona is a backend provider only; no Persona UI, SDK, redirect, callback or webhook is used by this Workflow integration.
- No Persona Transactions API, resource, status or event is used.
- No customer identity data or provider payloads are persisted by this stateless path.
- Verification handles are encrypted, expiring and tenant-bound; raw run IDs are never returned.
- Workflow adapter remains disabled by default. No production activation or deployment.

## Protected configuration

`METADUSK_PERSONA_WORKFLOW_CONFIG_FILE` points to an owner-protected JSON file (absolute path, service-owned regular file, mode `0400` or `0600`, maximum 64 KiB). Each country mapping pins:
- exact Workflow ID and Workflow Version ID;
- `accountReferenceField: "mts_account_reference"` (must match the API Trigger field key exactly);
- exact profile and evidence field names;
- required profile attributes and evidence types;
- supported product IDs and assurance levels.

The Persona sandbox API key and Inquiry Template ID are supplied through `METADUSK_PERSONA_WORKFLOW_SECRETS_FILE`, a separate service-owned JSON file containing only `apiKey` and `inquiryTemplateId`. The file must be a regular non-symlink file owned by the service UID with mode `0400` or `0600`; the loader rejects extra keys, non-sandbox credentials, malformed identifiers and permissive file modes. This is separate from the country mapping file. The mapping must use the new Workflow and its exact published API-trigger version. Never infer country document support from the eight-country engineering cohort (NG, KE, ZA, GH, EG, UG, RW, SN). Persona Sandbox API credentials do not expose the selected Inquiry Template's complete field schema; confirm every mapped field name and requirement in the Persona dashboard. Do not provision or use a production API key solely to discover template fields.

## Verification-ID key

Set `METADUSK_VERIFICATION_ID_KEY_FILE` to an absolute path containing canonical base64 for a 32-byte AES-256 key. The Persona Workflow runtime uses this dedicated key; the legacy callback-state key is accepted only as a migration fallback. The file must be a regular file owned by the service UID with mode `0400` or `0600`; symlinks are rejected. The key is loaded in memory and cleared on shutdown. The legacy callback-state key is a migration fallback only; new deployments should use the dedicated verification-ID key.

## Validation and release gates

- Exact Workflow/version preflight: passed.
- Focused branch validation: typecheck, no-persistence checks, compile and all 241 verification-service tests passed before the latest focused test assertion.
- The focused test now additionally asserts that the outgoing API Trigger `fields.mts_account_reference` equals the exact Account Reference ID mapped in Persona.
- Synthetic Sandbox trigger-to-Inquiry qualification passed in GitHub Actions run [48629959791](https://github.com/Iamgetty/metadusk-identity/actions/runs/48629959791): Persona accepted the exact API-triggered Workflow, created the synthetic Account/Inquiry path, and List Inquiries returned exactly one Inquiry with the expected Account Reference and configured template. The test sent no identity details or documents and did not approve or decline the Inquiry.
- Latest focused Persona adapter validation [48633457855](https://github.com/Iamgetty/metadusk-identity/actions/runs/48633457855) and full Verification Platform CI [48633457966](https://github.com/Iamgetty/metadusk-identity/actions/runs/48633457966) passed.
- Remaining release qualification: implement and validate the screenshot-confirmed template fields against synthetic fixtures, including three distinct selfie-angle captures and explicit ID-class values. The project owner confirmed the security, privacy, legal and operational reviews are approved. Production credentials remain a separate, later gate and must not be provisioned for template-field discovery. Unit and HTTP tests already cover approval/decline mapping, unknown states, retry/idempotency, tenant mismatch, expiry, malformed handles, ambiguous/paginated Inquiry results, provider failures, rate limits and customer-response privacy. The one synthetic Sandbox run did not submit identity details/documents or produce an approval/decline decision.
- No real customer evidence, production activation or deployment is authorized. Merging this backend implementation does not enable Persona routes or permit production use; adapter activation remains a separate approval and release gate.


## Mainline port status

This document describes the API-triggered Workflow implementation ported onto the mainline service architecture. The port preserves the existing callback-based provider path for legacy adapters and adds a separate callback-free Persona polling path. Persona is not used by the customer browser and does not expose hosted Persona links, SDKs, redirects, callbacks, webhooks or Transactions.

The Persona adapter is always constructed with status `disabled`; the protected configuration must also state `enabled: false`. No environment flag can activate it. Production verification remains blocked by the service's strict no-persistence release policy. A successful CI run or merge does not authorize production activation.

The mainline runtime reads sandbox credentials only from the protected file above. No AWS Secrets Manager resource or production Persona credential is created or required by this code port.
