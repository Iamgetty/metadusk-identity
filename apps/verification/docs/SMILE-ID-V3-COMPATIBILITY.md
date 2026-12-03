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
