# Smile ID sandbox setup for MTS

Status: sandbox-only operator runbook. It does not activate a provider route, submit a verification job, enable production, or create a database.

## Architecture
- MTS remains stateless and database-free.
- DII remains independent.
- Smile ID is an external sandbox provider.
- Customer-owned systems retain durable identity records, verification history, audit events, retention and deletion.
- Public MTS requests use opaque customer-owned subject references. Raw government ID numbers are resolved only inside the private customer-source resolver boundary.

## Existing sandbox credential
AWS Secrets Manager already contains `metadusk/identity/providers/smileid/sandbox` in `eu-north-1`. Its current version was checked without displaying values; both expected fields are present and the JSON schema is valid:
```json
{"partner_id":"<sandbox partner ID>","api_key":"<sandbox API key>"}
```
Never place credential values in source, command arguments, logs, CI output or ordinary environment variables.

The existing `deploy/prepare-smileid-secret-runtime.sh` streams the secret directly into a protected file on host `/run` tmpfs. The application reads it as UID 65532, read-only. Use:
- `SMILE_ID_CREDENTIALS_FILE=/run/metadusk-mts-secrets/smile-id.json`
- `SMILE_ID_ENVIRONMENT=sandbox`

Do not also set `SMILE_ID_PARTNER_ID` or `SMILE_ID_API_KEY` when using the credential file.

## Endpoint and existing integration
Sandbox origin: `https://testapi.smileidentity.com`.

Existing Basic KYC uses `POST /v1/id_verification`, with V1 HMAC signing. Do not switch it to V3 by changing the hostname or adding a V3 token header; V3 requires a separate product adapter and contract qualification.

## Provider sandbox access restrictions
Smile ID's current sandbox guidance states that sandbox jobs are free, but NIN and BVN ID types remain restricted until the Smile ID account's KYC is complete and its wallet is funded; the restriction applies in both sandbox and production. Where those account prerequisites are not complete, Smile ID documents `VOTER_ID` as the sandbox test alternative. This is a provider-side access rule and does not override project-owner approval for the launch-country scope.

Before selecting the sandbox fixture, the operator must confirm the exact ID type exposed to this partner account in its sandbox portal. Do not assume that NIN/BVN access is enabled merely because partner approval was confirmed, and do not silently substitute VOTER_ID for a launch-country production ID type. Official guidance: https://help.usesmileid.com/hc/en-us/articles/52752790849681-Sandbox-Access-and-Testing and https://docs.usesmileid.com/developer-resources/essentials/testing-in-sandbox.

## Basic KYC activation prerequisites
The adapter stays disabled unless all of these are satisfied:
1. Sandbox credential file passes the application loader.
2. `SMILE_ID_BASIC_KYC_ADAPTER_ENABLED=true`.
3. Customer resolver registrations and its Ed25519 signing-key file are configured.
4. `SMILE_ID_ENABLED_ID_TYPES_JSON` contains exact country/API ID-type values and current partner-admin evidence metadata.
5. OIDC issuer and coverage registry configuration are valid.
6. The runtime is an isolated non-production sandbox.

The ID-type registry is fail-closed. Each country entry requires exact API ID types, `partnerActivationConfirmed: true`, an opaque evidence reference, a canonical UTC confirmation timestamp no more than 365 days old, and `partnerConfirmedBy: "partner_admin"`. Project-owner confirmation of partner approval for the eight launch countries is acknowledged; do not infer exact API identifiers from public catalogues or invent evidence references. Populate those values from the partner-approved configuration.

Example shape only; placeholders are invalid and must never be deployed:
```json
[
  {
    "countryCode": "NG",
    "idTypes": ["<exact partner-approved API id_type>"],
    "partnerActivationConfirmed": true,
    "partnerEvidenceRef": "<opaque partner evidence reference>",
    "partnerConfirmedAt": "<canonical UTC timestamp>",
    "partnerConfirmedBy": "partner_admin"
  }
]
```

## Document and biometric flows
The separate asynchronous Web API adapter requires all of:
- `METADUSK_ASYNC_ADAPTER_ENABLED=false` by default. Set it to `true` only in an isolated sandbox after the exact partner-approved job type and image mapping have been independently checked.
- The protected adapter JSON must include `partnerActivationConfirmed: true`, an opaque `partnerEvidenceRef`, a canonical UTC `partnerConfirmedAt` no older than 365 days, and `partnerConfirmedBy: "partner_admin"`. These fields attest to the exact configured country/job/image mapping; they must not contain personal data or credentials.
- A missing, stale, future-dated, malformed or non-partner-admin evidence record blocks activation at process startup.
- `METADUSK_ASYNC_ADAPTER_CONFIG_FILE`
- `METADUSK_TENANT_CALLBACKS_FILE`
- `METADUSK_CALLBACK_BASE_URL`
- sandbox Smile ID credentials
- `METADUSK_CALLBACK_STATE_KEY_FILE`

It is constructed disabled by default. Do not enable jobs until product entitlement, exact job type, image mapping, callback signature contract and customer relay are qualified. MTS authenticates and normalizes callbacks; customer systems own durable correlation, idempotency and final state. Do not add a job database or persistent ledger to MTS.

## Qualification sequence
1. An authorized operator confirms the reviewed MTS image digest and isolated sandbox target.
2. Validate the sandbox secret file with the application loader. This is configuration validation, not an ID check.
3. Validate resolver key files and tenant registrations without logging endpoints or key material.
4. Validate country/type activation JSON against the fail-closed registry.
5. Run unit and contract tests with synthetic fixtures.
6. Confirm the partner-account sandbox ID type and follow Smile ID's current sandbox testing guide; use only provider-approved test data (never real customer identity data).
7. Verify response signature, correlation, normalized outcome and sensitive-data scrubbing.
8. For async products, qualify callback signature, replay/correlation and customer relay with synthetic callback fixtures before a provider job.
9. Capture redacted evidence only: image digest, config version, sandbox environment, non-PII fixture reference, timestamp, normalized outcome and test run. Never capture credentials, raw identity values, images, selfies or full provider payloads.

A sandbox success is test evidence only, not production entitlement or real-world identity assurance.

## Explicit non-goals
- No MTS database or persistent verification ledger.
- No production credentials, endpoints or jobs.
- No auto-activation of countries from public catalogue data.
- No V3 migration as part of this sandbox setup.
- No production deployment, Cloudflare routing change, IAM mutation or new paid infrastructure.
- No raw customer identity data in public MTS API, logs, metrics, traces or repository.
