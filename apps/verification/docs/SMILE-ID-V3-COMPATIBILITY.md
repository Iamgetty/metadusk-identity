# Smile ID V3 Compatibility Boundary

**Status:** V3 authentication adapter implemented and mock-tested; no live authenticated token exchange or V3 verification job has been run.

## V3 authentication contract

The dedicated MTS sandbox origin is `https://testapi.smileidentity.com`, with token endpoint `POST /v3/token`.

The adapter in `src/smile-id-v3-auth.ts`:
- sends `smileid-partner-id` and `smileid-api-key` headers to the token endpoint;
- sends no body for an unscoped token, or multipart `product` and optional opaque `user_id` claims when a resource request needs them;
- accepts only a bounded JSON response containing a JWT-shaped `token`;
- disables redirects, uses a 10-second timeout, bounds response size and does not log credentials or token contents;
- returns a fresh token per call and does not cache, persist or share it;
- builds subsequent `SmileID-Token` headers, with `SmileID-Partner-ID` only where the resource contract requires it;
- verifies V3 `Response-Signature` using the exact raw `Response-Timestamp` value.

The allowlisted token product claims match the operation product identifiers in Smile ID's official Go SDK generated operations as checked on 2026-12-04:
`address_verification`, `aml`, `basic_kyc`, `biometric_kyc`, `document_verification`, `enhanced_document_verification`, `enhanced_kyc`, `one_time_aml`, `phone_number_verification`, `residency_document_verification`, `smart_selfie_authentication`, `smart_selfie_compare`, and `smart_selfie_registration`.

## Compatibility distinction: authentication is not product integration

The V3 helper is currently a standalone authentication/headers/signature module. The existing Basic KYC and Web API job implementations still call V1 endpoints (`/v1/id_verification` and `/v1/upload`). They have not been silently switched to V3. A production-ready V3 product adapter still needs an explicit endpoint-by-endpoint contract review, field mapping, callback/result normalization, country/ID-type activation evidence and independent tests.

This separation is intentional:
- Token minting alone does not submit a verification job.
- The existing V1 `/v1/upload` call creates a real provider job and must never be used as a connectivity or credential test.
- V3 `/v3/basic_kyc`, `/v3/basic_kyc/sync`, document and biometric endpoints are job/product operations; never call them merely to qualify credentials.
- No real identity data, real provider job, live country activation or production credential is authorized by this document.

## Mock qualification

`src/smile-id-v3-auth.test.ts` covers the sandbox URL and request headers, no-body token requests, scoped multipart claims, malformed configuration, production rejection, non-2xx and malformed responses, JWT shape, response-size bounds, timeout/transport error scrubbing, fresh-token-per-call behavior, resource header construction and exact raw timestamp signature verification.

All tests use synthetic credentials and mock fetchers. Passing these tests demonstrates local contract behavior only; it does not prove that the configured partner credentials are accepted by Smile ID.

## Official references

- [Smile ID Go SDK — configuration](https://github.com/smileidentity/smileid-sdk-go/blob/main/config.go) (sandbox and production base URLs).
- [Smile ID Go SDK — transport](https://github.com/smileidentity/smileid-sdk-go/blob/main/transport.go) (V3 token endpoint, headers, multipart claims, resource token header).
- [Smile ID Go SDK — generated operations](https://github.com/smileidentity/smileid-sdk-go/blob/main/generated/operations/operations.go) (product identifiers and V3 operation paths).
- [Smile ID API reference](https://docs.usesmileid.com/api-reference).

## Release decision

Do not enable a V3 product adapter or activate any market until the endpoint and product contract is verified against the partner's enabled products, the customer's callback/result contract is agreed, and all legal, privacy, security and operations approvals are complete.


## V1-to-V3 migration map (review only; no routing change)

| Existing MTS path | Current provider contract | V3 candidate | Required work before migration |
|---|---|---|---|
| `submitSmileIdBasicKyc` | `POST /v1/id_verification`, JSON body, HMAC signature, synchronous response | `POST /v3/basic_kyc/sync`, multipart body, token claim `basic_kyc`, signed response headers | Collect required `user_details` and explicit `consent` inputs; map outcome semantics; validate `Response-Signature` and `Response-Timestamp`; ensure country/ID-type activation is current |
| `prepareSmileIdWebApiJob` + archive upload | `POST /v1/upload` returns a presigned upload URL; ZIP is then uploaded separately | `POST /v3/document_verification` or `POST /v3/enhanced_document_verification`, multipart request with token claim and partner-ID header | Confirm enabled document product, exact evidence part requirements, consent/user details, and MTS-owned callback relay behavior; customer callback delivery must use the normalized MTS event contract |
| V1 callback normalizer | HMAC `timestamp + partner ID + sid_request` verification | V3 response signature and timestamp headers on synchronous result; callback schema must follow selected V3 product | Confirm callback signing contract and exact header/body mapping for each product; do not assume V1 callback payload compatibility |

The V3 SDK contract requires a `user_details` JSON part and a `consent` JSON part for Basic KYC. Its consent object includes `granted`, `granted_at`, `notice_language` and `notice_privacy_policy_url`; user details require given names, last name, and at least one of email or phone number. The current V1 input model does not provide a complete source for those fields. Do not fabricate them or silently map unrelated customer fields.

The V3 synchronous Basic KYC endpoint is a billable verification operation and is explicitly not retried by the official SDK. It must only be invoked by an approved MTS adapter workflow, never by a health check, CI qualification or credential test. Asynchronous upstream events must target the MTS-owned callback receiver and be relayed to customers only after normalization. That relay is not implemented or enabled; asynchronous routes remain unavailable.

This matrix is based on Smile ID's official SDK generated operation definitions and parameter models, not a live provider call. The partner's enabled products, country coverage and exact contractual callback terms still need confirmation.
