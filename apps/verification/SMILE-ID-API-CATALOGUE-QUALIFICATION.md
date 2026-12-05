# Smile ID reference catalogue for MTS

Status: **provider-integration research only; no production activation or provider configuration changed.**

Research date: 2026-12-05

## Architecture decision

Metadusk Trust Services (MTS) is Metadusk's provider-independent verification infrastructure. It is **not a clone of Smile ID**, and this project does not intend to reproduce Smile ID's customer database, dashboard, account model, commercial workflows, or full product suite.

Smile ID is an external verification source. MTS may use:
- Smile ID's public reference catalogue to discover supported identity/document types and their technical identifiers.
- Smile ID's verification service to submit an authorized verification request and receive its result.
- Other approved verification sources through separate provider adapters when required.

MTS owns the provider-neutral integration boundary, request validation, policy enforcement, normalized result contract, error handling and operational controls. It must not claim that a person is verified merely because an ID type appears in a public catalogue.

MTS remains stateless under the current architecture decision. Durable identity profiles, verification evidence, case state, audit records and retention/deletion obligations remain with the customer-owned authority. Do not introduce an MTS-owned identity database or copy Smile ID's private customer data.

## Scope of this change

This pull request adds a **read-only discovery client** for Smile ID's public technical reference catalogue. It does not implement a new verification workflow, copy a database, enable a provider, or change runtime behavior.

The client is useful for resolving exact provider identifiers and document metadata without hardcoding guessed values. The returned catalogue is reference data only; it is not a verification result and does not grant entitlement.

## Smile ID public reference endpoints

The maintained Smile ID server SDK documents these unauthenticated service endpoints:

- `GET /v3/services/supported_id_types?country=NG` — supported KYC ID types, including provider identifier, label, validation regex, required fields and optional bank code.
- `GET /v3/services/supported_documents?country_code=NG` — public document reference catalogue.

The authenticated `GET /v3/services/id_status?country=NG&id_type=NIN` endpoint reports partner-account ID authority status. It is separate from the public catalogue and is not called by this client.

Repeat the public catalogue requests for the agreed launch countries: `NG`, `KE`, `ZA`, `GH`, `EG`, `UG`, `RW`, and `SN`.

Maintained references:
- Smile ID Go SDK service API: https://pkg.go.dev/github.com/smileidentity/smileid-sdk-go/v12
- Smile ID Go SDK response models: https://pkg.go.dev/github.com/smileidentity/smileid-sdk-go/v12/generated/models
- Smile ID supported-document reference page: https://smile.id/supported-documents

## Existing Smile ID verification adapter

The repository already contains a Basic KYC integration in `apps/verification/src/smile-id-client.ts`:

- `POST /v1/id_verification`
- `partner_params.job_type: 5`
- country, ID type and ID number, with optional comparison fields.

The adapter checks the fail-closed `SmileIdIdTypeRegistry` before submitting an ID type. The registry is configuration/policy, not a mirror of Smile ID's database.

The separate legacy WebAPI integration in `smile-id-webapi.ts` and `smile-id-webapi-adapter.ts` uses `/v1/upload` for SmartSelfie registration/authentication. It is not the Basic KYC ID-number verification request. Keep these distinct.

The V3 token helper currently targets sandbox. This catalogue client does not change that helper or the existing verification adapter.

## Catalogue client and safeguards

`apps/verification/src/smile-id-public-catalogue.ts` retrieves the two public catalogue endpoints for one of the eight agreed launch countries. It validates response content type and size, country binding, identifier shape, duplicate identifiers and document metadata. It uses bounded timeouts, rejects redirects and disables caching.

`apps/verification/src/smile-id-public-catalogue.test.ts` contains synthetic tests for valid results, invalid countries, malformed/duplicate/cross-country entries, HTTP/content-type/size errors and absent country entries.

The client:
- sends no credentials or identity data;
- does not call the authenticated ID-status endpoint;
- does not submit verification jobs;
- does not persist or replicate catalogue data;
- does not activate a country, ID type, product or provider route.

A live public catalogue snapshot was retrieved successfully for all eight launch countries on 2026-12-05 between 08:44:44Z and 08:44:46Z, using an outbound-enabled GitHub Actions runner and no credentials. The reviewed raw normalized snapshot is committed at apps/verification/SMILE-ID-PUBLIC-CATALOGUE-SNAPSHOT-2026-12-05.json.

The live response exposed schema variants that the first synthetic-only parser did not cover:
- Ghana publishes three distinct PHONE_NUMBER validation variants with the same provider type identifier.
- Document catalogues include an Others placeholder with an empty code.
- South Africa's IDENTITY_CARD includes a green_book subtype.
- Document entries include format and optional sub_types metadata.

The parser now preserves distinct validation variants, the generic Others entry, document formats and nested subtypes while still rejecting exact duplicate entries and malformed data.


## Live public catalogue findings (2026-12-05)

All 16 public endpoint calls (two per country) returned HTTP 200 and were parsed successfully without credentials. The public V3 ID-type and document catalogues returned:

| Country | Supported ID-type entries | Document entries |
|---|---:|---:|
| Nigeria (NG) | 11 | 8 |
| Kenya (KE) | 8 | 8 |
| South Africa (ZA) | 4 | 7 |
| Ghana (GH) | 10 | 11 |
| Egypt (EG) | 0 | 10 |
| Uganda (UG) | 2 | 7 |
| Rwanda (RW) | 0 | 6 |
| Senegal (SN) | 0 | 7 |

Notable technical identifiers returned by the public ID-type catalogue:

- **NG:** BANK_ACCOUNT, BVN, BVN_MFA, DRIVERS_LICENSE, NATIONAL_ID, NIN, NIN_SLIP, NIN_V2, PASSPORT, PHONE_NUMBER, VOTER_ID.
- **KE:** ALIEN_CARD, DRIVERS_LICENSE, KRA_PIN, NATIONAL_ID, NATIONAL_ID_NO_PHOTO, PASSPORT, PHONE_NUMBER, TAX_INFORMATION.
- **ZA:** NATIONAL_ID, NATIONAL_ID_NO_PHOTO, PHONE_NUMBER, REFUGEE_ID.
- **GH:** DRIVERS_LICENSE, GHANA_CARD, GHANA_CARD_NO_PHOTO, NEW_VOTER_ID, PASSPORT, three PHONE_NUMBER variants with different regex patterns, SSNIT, VOTER_ID.
- **UG:** NATIONAL_ID_NO_PHOTO, PHONE_NUMBER.
- **EG, RW and SN:** the public supported-ID-type endpoint returned an empty id_types array for each country at snapshot time.

The public document catalogue separately listed document categories for all eight countries. The generic Others entry is a provider placeholder, not a usable ID-type identifier. South Africa's IDENTITY_CARD included the green_book subtype.

**Important:** the zero-entry result for Egypt, Rwanda and Senegal is a public-catalogue observation, not proof that the partner account has no entitlement. Conversely, the non-empty lists for the other five countries are not proof that the partner account is enabled. The authenticated account-specific id_status endpoint must be checked for each intended identifier before activation. No production credential was read and no authenticated status request was made in this research run.

## Verification and activation boundaries

A public catalogue entry only tells us that Smile ID documents a technical identifier. It does not prove that a particular partner account has access to that authority or product, nor does it prove a submitted identity is valid.

Actual verification must use the approved Smile ID verification endpoint through the existing provider adapter, with:
- exact identifiers taken from the provider's current catalogue;
- the agreed partner authorization and account configuration;
- input validation and consent/legal basis enforced by the calling product;
- normalized provider outcomes, with unavailable, inconclusive and failed outcomes kept distinct from verified;
- no raw identity documents, ID numbers, credentials or provider payloads written to logs.

Do not build a parallel MTS identity database, copy Smile ID's private database, or make MTS's public API mimic Smile ID's API. Keep Smile-specific request/response handling inside the Smile ID adapter and expose only MTS's provider-neutral contract to callers.

## Release decision

- Keep the existing provider and country gates fail-closed until exact catalogue identifiers and applicable account configuration have been verified.
- Do not derive activation settings from labels or public catalogue presence alone.
- Do not switch sandbox to production or change the production no-persistence gate in this PR.
- Do not submit real identity documents or live verification jobs as part of catalogue research.
- Do not add MTS-owned persistence or recurring infrastructure as part of this work.

## Remaining work

1. **Completed:** retrieved and reviewed both public catalogues for all eight countries; committed the 2026-12-05 snapshot and updated parser/tests for the live response schema.
2. Perform authenticated account-specific id_status checks for each intended ID type, reconcile the empty public ID-type catalogues for EG/RW/SN, and compare results with the partner-approved scope. This requires authorized access to the appropriate provider credential; no credential was read in this research.
3. Exercise the real sandbox provider endpoint with approved synthetic/test identities and verify normalized outcomes, failure handling and logging redaction. The current end-to-end automated test uses synthetic resolver and provider responses; it is not a live Smile ID sandbox job.
4. Keep production activation, production secret access, deployment and customer traffic as separately controlled operations requiring their own authorization and security qualification.
