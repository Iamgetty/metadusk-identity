# Smile ID API catalogue and integration qualification

Status: **research completed; no production activation or provider configuration changed.**

Research date: 2026-12-05  
Repository baseline: `3483ac2d8aa83f584e6399a4506b3d25b189a445`

## Executive finding

The earlier request for a manually supplied list of document identifiers was too broad. Smile ID exposes unauthenticated service-catalogue endpoints for supported ID types and supported document types. These should be queried and recorded as the public technical catalogue rather than asking the customer to transcribe values from a dashboard.

The public catalogue is not the same as the partner account's entitlement. The authenticated ID-status endpoint and a controlled sandbox qualification are needed to establish which ID authorities are currently available to this partner account. Production account access must not be inferred from public catalogue presence.

## Relevant Smile ID service endpoints

The current Smile ID V3 server SDK documents these service endpoints:

- `GET /v3/services/supported_id_types?country=NG` — supported KYC ID types, including type identifier, label, validation regex, required fields and optional bank code. The endpoint is unauthenticated.
- `GET /v3/services/supported_documents?country_code=NG` — public document catalogue. The endpoint is unauthenticated.
- `GET /v3/services/id_status?country=NG&id_type=NIN` — ID authority availability/status. This endpoint is authenticated.

Repeat the first two requests for each launch country: `NG`, `KE`, `ZA`, `GH`, `EG`, `UG`, `RW`, and `SN`.

Official/maintained references:
- Smile ID Go SDK service API documentation: https://pkg.go.dev/github.com/smileidentity/smileid-sdk-go/v12
- Smile ID Go SDK supported-ID response model: https://pkg.go.dev/github.com/smileidentity/smileid-sdk-go/v12/generated/models
- Smile ID supported-document catalogue: https://smile.id/supported-documents
- Smile ID Kenya National ID technical example (`NATIONAL_ID`): https://docs.usesmileid.com/supported-id-types/for-individuals-kyc/backed-by-id-authority/supported-countries/kenya/national-id

The SDK describes the public service catalogue endpoints as unauthenticated and the ID-status endpoint as authenticated. Public catalogue results are technical discovery only; they do not establish partner-account production entitlement.

## What the current Metadusk code actually implements

### Basic KYC

`apps/verification/src/smile-id-client.ts` implements a Basic KYC request to:

- `POST /v1/id_verification`
- `partner_params.job_type: 5`
- `country`, `id_type`, and `id_number`
- optional name, date-of-birth and gender comparison fields

It accepts an `idType` only when `SmileIdIdTypeRegistry.isEnabled(countryCode, idType)` returns true.

### ID-type activation guard

`apps/verification/src/smile-id-id-types.ts` loads `SMILE_ID_ENABLED_ID_TYPES_JSON`. Each country entry requires exact `idTypes`, an explicit partner activation assertion, opaque evidence reference, UTC confirmation date and `partner_admin` confirmation source. The default registry is empty and fail-closed.

### Legacy WebAPI SmartSelfie

`apps/verification/src/smile-id-webapi.ts` and `smile-id-webapi-adapter.ts` implement the legacy `/v1/upload` flow. The configured job types are 2 (SmartSelfie authentication) and 4 (SmartSelfie registration), and the image type IDs are 0 or 2. This is not the Basic KYC ID-number request and must not be treated as document KYC activation.

### V3 token helper

`apps/verification/src/smile-id-v3-auth.ts` currently mints V3 tokens against the sandbox origin only. It does not implement production V3 verification requests or public service-catalogue retrieval.

## Public catalogue client added in this change

`apps/verification/src/smile-id-public-catalogue.ts` now implements a read-only client for both unauthenticated V3 catalogue endpoints. It is limited to the eight agreed launch countries and validates the response content type, body size, country binding, identifier formats, duplicate identifiers and document metadata. It uses bounded timeouts, rejects redirects, disables caching, and has no credential, persistence or activation path.

`apps/verification/src/smile-id-public-catalogue.test.ts` adds synthetic tests for valid results, invalid countries, malformed and duplicate entries, country mismatches, HTTP/content-type/size failures, and missing document-catalogue results.

The client is implemented but the live public endpoint responses have not yet been retrieved in this environment. Therefore no actual eight-country catalogue snapshot is claimed or embedded in source control. The client must be run in an approved environment and its output reviewed before a country/document matrix is accepted.

## What cannot be inferred from public data

- Whether an ID type is enabled for Metadusk's partner account in sandbox or production.
- Whether an ID authority is currently reachable for this partner account.
- Whether Basic KYC, Enhanced KYC, Biometric KYC, document verification, face matching and liveness are all entitled for each country.
- Whether production credentials are accepted by a particular endpoint.
- Whether the current customer contract and country-specific processing terms authorize each intended use.

The authenticated `id_status` endpoint and approved partner-account configuration are the proper sources for account-specific status. Production credentials must not be read, copied into source control, logged, or exposed to retrieve these values without a separately approved secret-use procedure.

## Release and safety decision

- Do not populate `SMILE_ID_ENABLED_ID_TYPES_JSON` from guessed mappings or display labels.
- Do not convert public document catalogue presence into a live country/product route.
- Do not change the production no-persistence gate.
- Do not switch the Smile ID runtime from sandbox to production.
- Do not submit real identity documents or live jobs as part of catalogue research.
- Keep the eight-country launch cohort disabled until the public catalogue snapshot, account-specific authority status, product entitlements, security qualification and independent review are complete.

## Remaining qualification work

1. Execute the public catalogue client for all eight countries from an environment with outbound access to Smile ID's public API and review the returned snapshot.
2. Separately qualify authenticated `id_status` results and partner-account product entitlements through the approved partner account. This step requires an approved, narrowly scoped use of the production credential; no secret value should be displayed or committed.
3. Compare the account-specific ID-type and product results against the intended launch scope, then record only non-sensitive evidence metadata.
4. Keep the country/product registry disabled until the account-specific results, product entitlements, security qualification and independent review are complete.

Do not silently auto-enable any provider route from public catalogue results.
