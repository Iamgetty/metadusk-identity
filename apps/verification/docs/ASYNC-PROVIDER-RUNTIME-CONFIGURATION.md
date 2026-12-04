# Asynchronous verification runtime configuration

This is an internal operator reference. Customer applications integrate only with the Metadusk Identity API and its normalized callback contract. Provider names, credentials, callback endpoints, upstream job identifiers and provider response formats are not part of the customer contract.

## Current release state

The executable can now compose the asynchronous adapter and tenant-bound callback relay from operator-protected files. The adapter is **hard-coded disabled at startup**. Loading configuration does not activate a provider, country, product or verification route. The executable also enforces the production no-persistence release gate, so production verification and callback ingress remain unavailable.

Do not change the adapter status to enabled, mark a country route live, submit real identity evidence, or enable production verification as part of configuration work.

## Required configuration

All three settings below must be supplied together or omitted together:

- `METADUSK_ASYNC_ADAPTER_CONFIG_FILE`: absolute path to a JSON metadata file, owned by the service UID and mode `0400` or `0600`.
- `METADUSK_TENANT_CALLBACKS_FILE`: absolute path to a JSON tenant callback registry, owned by the service UID and mode `0400` or `0600`.
- `METADUSK_CALLBACK_BASE_URL`: the MTS public HTTPS origin, with no path, query, fragment, credentials or non-default port.

The adapter and tenant files are read with no-follow semantics, bounded to 64 KiB, parsed at startup and not reloaded dynamically. The tenant file contains customer webhook signing secrets and must be provisioned as a protected secret-bearing file.

The callback encryption key is separately supplied through `METADUSK_CALLBACK_STATE_KEY_FILE`. It must be an absolute path to a service-owned regular file with mode `0400` or `0600`, containing exactly 44 canonical base64 characters encoding 32 random bytes.

Sandbox provider credentials continue to use `SMILE_ID_CREDENTIALS_FILE` (protected JSON with exactly `partner_id` and `api_key`) or the existing paired credential environment variables. The environment must remain `sandbox`.

The normal service runtime still requires both `METADUSK_OIDC_ISSUERS_JSON` and `METADUSK_COVERAGE_REGISTRY_JSON`.

## Adapter metadata file

The metadata file contains no credentials and must have exactly these keys:

```json
{
  "adapterKey": "internal-sandbox-route",
  "countryCodes": ["NG"],
  "productIds": ["kyc"],
  "assuranceLevels": ["standard"],
  "verificationKinds": ["government_id"],
  "jobType": 4,
  "imageTypeIds": {
    "government_id_front": 0
  }
}
```

This is a schema example only, not an approved partner mapping. The job type, product IDs, countries, verification kinds and evidence image IDs must be confirmed against the partner account and reviewed configuration before any future activation. The runtime loader always constructs this adapter with status `disabled`.

## Tenant callback registry file

The file is a JSON object keyed by the exact tenant ID from the validated authorization token:

```json
{
  "tenant-opaque-id": {
    "callbackUrl": "https://hooks.customer.example/identity/events",
    "callbackSecret": "replace-with-a-random-secret-of-at-least-32-bytes",
    "allowedHosts": ["hooks.customer.example"]
  }
}
```

Each tenant entry must have exactly the three shown fields. Callback URLs must use HTTPS, default port, no credentials, query or fragment, and their hostname must exactly match one entry in that tenant's hostname allowlist. Wildcards, IP literals, private destinations and customer-supplied callback settings are not accepted.

The customer callback URL and signing secret are encrypted into a short-lived, self-contained callback-state token. The upstream callback URL points to the MTS origin only. MTS decrypts the state in memory, normalizes the event, then delivers the provider-neutral event to the tenant's configured destination using DNS-pinned HTTPS. No callback state or verification result is persisted by MTS.

## Customer contract

Customers submit an opaque `correlationId` in an asynchronous verification request. The customer does not send a callback URL, callback secret, provider selection, provider job ID, provider result code or provider-specific field. MTS returns HTTP 202 with a provider-neutral `accepted` response. Later notifications use the documented Metadusk Identity webhook event and signature contract.

The customer owns durable correlation, replay protection, idempotency and final decision records. MTS callback delivery is best-effort and does not provide a durable retry ledger.

## Activation boundary

No real provider job, production route, country activation, live credential, callback destination or AWS resource is enabled by this code. Before a future sandbox staging qualification, the operator must provision the protected files and callback key, verify the partner-specific metadata mapping, configure the OIDC and coverage registries, and run end-to-end tests using synthetic evidence and a controlled customer receiver. Production remains separately blocked by the release policy.
