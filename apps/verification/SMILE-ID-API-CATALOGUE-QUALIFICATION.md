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

A live eight-country catalogue snapshot has **not** yet been retrieved in this environment. Synthetic tests are not evidence of live provider responses. Do not represent the catalogue as fetched until an outbound-enabled environment has successfully run the client and the results have been reviewed.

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

1. Run the public catalogue client for all eight countries in an outbound-enabled environment and review the real response snapshot.
2. Confirm that the existing Smile ID adapter's configured identifiers match the provider's current reference catalogue and the partner-approved scope.
3. Exercise the existing adapter in sandbox using synthetic/test identities and verify normalized outcomes, failure handling and logging redaction.
4. Keep production activation, secrets access, deployment and customer traffic as separately controlled operations requiring their own authorization and security qualification.
