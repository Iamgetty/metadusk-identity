# Smile ID public country/document catalogue — qualification record

Status: **public catalogue presence confirmed for all eight planned markets. The project owner confirmed on 2026-12-04 that Smile ID partner approval covers all eight launch countries, intended identity document types and biometric checks. Exact machine-readable country-to-API-ID mappings, partner evidence references and authenticated partner entitlement checks remain unverified; no country or ID type is activated by this document alone.**

Checked: 2026-12-03.

## Evidence boundary

Smile ID's public [Supported Documents catalogue](https://smile.id/supported-documents) lists document categories for the eight countries in the planned first cohort. This is evidence that those country/document categories appear in Smile ID's public catalogue. It is **not** evidence that:

- the Metadusk partner account is enabled for any listed document or product;
- a particular API `id_type` identifier is enabled for the account;
- government-database lookup, document verification, face matching, liveness or a specific SmartSelfie job type is available in that country;
- the partner has the required commercial agreement, data-processing terms, residency permissions or sandbox entitlements;
- a sandbox request or callback has been successfully executed.

The public website uses human-readable document labels. MTS requires exact provider identifiers and partner-side activation evidence. Do not derive API identifiers from display labels.

## Public catalogue entries for the planned cohort

| Country | Publicly listed document categories |
| --- | --- |
| Nigeria (NG) | National Identity Cards; Passport; Registration Certificate; Resident ID; Travel Documents; NIN Slip Verification |
| Kenya (KE) | Identity Cards; Passport Document; Driver's License; Alien Identity Card; Resident ID; KRA PIN; Uniformed Services ID Card; Travel Documents |
| South Africa (ZA) | Identity Cards; Passport; Resident ID; Driver's License; Seaman ID; Travel Documents |
| Ghana (GH) | National Identity Documents; Driver's License; Health Card; Passport; Registration Certificate; Resident ID; Seaman's ID; Social ID; Travel Document; Voter's ID |
| Egypt (EG) | Driver's License; National Identity Card; Passport; Resident Card |
| Uganda (UG) | National Identity Card; Driver's License; Passport; Resident ID; Travel Documents; Voter's ID |
| Rwanda (RW) | Identity Card; Driver's License; Passport; Resident ID; Travel Documents |
| Senegal (SN) | National Identity Card; Voter ID Card; Passport; Driver's License; ECOWAS ID |

Source: Smile ID, [Supported Documents](https://smile.id/supported-documents), checked 2026-12-03. The catalogue can change; re-check it before each qualification cycle.

## Official integration model

Smile ID's developer documentation describes verification as asynchronous: submit a request with a callback URL, receive HTTP 202 with job and user identifiers, and receive the result at the callback URL. The callback receiver and durable job tracking therefore remain customer-owned. See [Smile ID developer documentation](https://docs.usesmileid.com/).

The documentation also separates biometric onboarding from other verification products. Biometric onboarding pairs an identity check with selfie/liveness capture; country document catalogue presence alone does not establish that this full product flow is available. See [Onboarding with Biometrics](https://docs.usesmileid.com/products/onboarding-with-biometrics).

## Required partner evidence before activation

For **each** of NG, KE, ZA, GH, EG, UG, RW and SN, obtain written confirmation from the Smile ID partner administrator for:

1. Exact API `id_type` identifiers and their enabled status for the Metadusk partner account.
2. Exact product/endpoint and supported verification method for each identifier (database lookup versus document-based verification).
3. Whether biometric capture, face match and liveness are included, and which job types/SDKs are supported.
4. Sandbox versus production entitlement, callback behavior, test identity/document fixtures and rate limits.
5. Contractual coverage, permitted purposes, data processing/retention, subprocessors, residency and cross-border transfer terms.
6. Any country-specific restrictions, required fields, image requirements and known limitations.

Record the partner evidence reference, confirmation date, partner contact/role and approval version without storing personal identity data or credentials in this repository.

## Runtime activation evidence contract

Even after partner confirmation is received, a country/ID-type entry is not enabled by a boolean alone. The runtime configuration must include:

- the exact provider `id_type` value copied from the partner's approved configuration;
- `partnerActivationConfirmed: true`;
- an opaque `partnerEvidenceRef` pointing to the partner-admin ticket or written confirmation (never a person's name, email, credential or identity data);
- a canonical UTC `partnerConfirmedAt` timestamp no more than 365 days old;
- `partnerConfirmedBy: "partner_admin"`.

The service rejects missing, stale, future-dated, malformed or unknown-country evidence, duplicate country entries, duplicate ID types and unexpected configuration fields. The 365-day freshness check is a runtime guard, not a substitute for rechecking partner entitlements before production launch. Evidence references are metadata only; reviewers must inspect the underlying partner confirmation outside this repository and approve the exact scope.

The project owner has confirmed that partner approval has been granted for all eight launch countries and intended ID/biometric checks. This owner confirmation is acknowledged; this repository does not independently contain the partner's exact API ID-type mapping or opaque evidence references. The registry therefore remains empty by default until the exact approved identifiers and evidence metadata are supplied to the protected runtime configuration and reviewed. Do not ask the project owner to repeat the approval confirmation.

## Release decision

- Public catalogue presence: **confirmed for all eight countries**.
- Partner approval: **owner-confirmed for all eight countries, intended identity document types and biometric checks (2026-12-04); signed partner evidence not attached**.
- Exact API ID-type identifiers: **not yet mapped to the approved partner scope or recorded in protected runtime configuration**.
- Authenticated partner entitlement / ID authority status: **not yet verified**.
- Product/biometric/liveness coverage: **owner-confirmed in scope; exact per-country API job mappings still require qualification**.
- Sandbox execution: **not performed**.
- MTS provider/country activation: **disabled**.

Keep the fail-closed registry unchanged until the partner evidence above is received, reviewed and explicitly approved. No live or sandbox job is submitted by this qualification record.