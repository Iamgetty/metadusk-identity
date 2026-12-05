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
- `SMILE_ID_CREDENTIALS_FILE=/run/metadusk-secrets/smile-id.json`
- `SMILE_ID_ENVIRONMENT=sandbox`

Do not also set `SMILE_ID_PARTNER_ID` or `SMILE_ID_API_KEY` when using the credential file.

## Endpoint and existing integration
Sandbox origin: `https://testapi.smileidentity.com`.

Existing Basic KYC uses `POST /v1/id_verification`, with V1 HMAC signing. Do not switch it to V3 by changing the hostname or adding a V3 token header; V3 requires a separate product adapter and contract qualification.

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
6. Submit a provider-approved sandbox fixture only after the provider's sandbox test identity/document and permitted test procedure are confirmed.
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
