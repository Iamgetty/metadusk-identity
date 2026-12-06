# Customer-owned Basic KYC source resolver protocol

**Status:** Implemented as a private runtime seam; draft PR, not production-enabled  
**Public API:** Unchanged  
**Persistence:** MTS stores no resolver challenge, customer identity record, ID number, provider response or verification history

## Purpose and trust boundary

The public MTS request continues to carry only an opaque customer-owned subject reference and consent metadata. The customer resolver is the authority for subject ownership, current consent and durable challenge consumption. MTS requests only the minimum source attributes needed by the selected Basic KYC route and passes them transiently to the private Smile ID adapter.

The customer resolver must atomically consume each challenge in its own durable authority before returning attributes. MTS is stateless and cannot provide fleet-wide replay prevention itself.

## Wire protocol

All envelopes are UTF-8 JSON. Signatures are Ed25519 and are encoded as unpadded base64url.

### Canonical JSON

Sign the canonical representation, not the whitespace or property order received over HTTP:

- Objects are serialized with property names sorted lexicographically by UTF-16 code units.
- Arrays retain their original order.
- No insignificant whitespace is emitted.
- Strings and scalar values use JSON serialization escaping.
- The canonical UTF-8 bytes are signed directly with Ed25519.

This is the protocol's canonicalization rule; implementations must not sign a re-serialized object using arbitrary insertion order.

### MTS request

```json
{
  "payload": {
    "version": 1,
    "challengeId": "random-uuid",
    "tenantId": "registered-tenant-id",
    "audience": "metadusk-mts-basic-kyc",
    "subjectReference": "customer-owned-opaque-reference",
    "productId": "kyc",
    "countryCode": "NG",
    "requestedAttributes": ["countryCode", "idType", "idNumber"],
    "consentCapturedAt": "2026-12-05T10:00:00.000Z",
    "consentNoticeVersion": "v1",
    "expiresAt": "2026-12-05T10:00:30.000Z"
  },
  "signature": "base64url-ed25519-signature"
}
```

The request is signed using the MTS Ed25519 private key. The resolver must verify the signature, exact audience, tenant, expiry, subject ownership and its own current consent record. It must atomically consume challengeId before releasing any source attributes.

### Customer response

```json
{
  "payload": {
    "version": 1,
    "challengeId": "same-challenge-id",
    "tenantId": "same-tenant-id",
    "subjectReference": "same-opaque-reference",
    "productId": "kyc",
    "countryCode": "NG",
    "consentNoticeVersion": "v1",
    "expiresAt": "same-exact-expiry",
    "attributes": {
      "countryCode": "NG",
      "idType": "NIN",
      "idNumber": "customer-source-value"
    }
  },
  "signature": "base64url-ed25519-signature"
}
```

The response is signed with the customer's registered Ed25519 private key. MTS verifies it using the tenant public key provisioned out-of-band. The payload must bind exactly to the request challenge, tenant, subject, product, country, consent notice version and expiry. Additional attributes are rejected.

The only attributes requested by this implementation are countryCode, idType and idNumber. Optional name/date-of-birth/gender comparisons are not currently requested or accepted.

## Runtime configuration

Configuration is supplied only by trusted runtime operators. No endpoint, key path, key, or provider selection is accepted from an API caller.

```json
[
  {
    "tenantId": "registered-tenant-id",
    "endpoint": "https://resolver.customer.example/v1/mts/source",
    "responseVerificationKeyFile": "/run/secrets/customer-resolver-public-key.pem"
  }
]
```

Required settings when using the private Basic KYC route:

- METADUSK_SOURCE_RESOLVERS_JSON: tenant resolver registrations in the shape above.
- METADUSK_SOURCE_RESOLVER_SIGNING_KEY_FILE: absolute path to the MTS Ed25519 private key PEM.
- SMILE_ID_CREDENTIALS_FILE or the existing Smile ID credential variables: sandbox credentials only for this dedicated MTS runtime.
- SMILE_ID_ENABLED_ID_TYPES_JSON: exact country/ID-type identifiers and current partner-admin evidence, using the existing SmileIdIdTypeRegistry schema.
- SMILE_ID_BASIC_KYC_ADAPTER_ENABLED=true: explicit opt-in to register the Basic KYC adapter.

Key files must be regular files, owned by the runtime user, not symlinks, and have no group/other permissions. Store private keys in a protected secret mount. Never commit keys or put them in the tenant JSON.

Example ID-type activation shape (the identifier below is intentionally a placeholder and must be replaced with the exact value from the live Smile ID catalogue and partner account configuration):

```json
[
  {
    "countryCode": "NG",
    "idTypes": ["EXACT_PROVIDER_ID_TYPE"],
    "partnerActivationConfirmed": true,
    "partnerEvidenceRef": "opaque-partner-evidence-reference",
    "partnerConfirmedAt": "2026-12-05T00:00:00.000Z",
    "partnerConfirmedBy": "partner_admin"
  }
]
```

The public supported-ID catalogue is not proof of account entitlement. Do not enable an ID type based only on its appearance in a public catalogue.

## Transport controls

The runtime transport requires exact endpoint allowlisting. It performs DNS resolution for each request, rejects the complete DNS answer set if any address is non-public, pins the selected validated address for the HTTPS connection, preserves TLS hostname verification, rejects IP-literal endpoints, uses no proxy and does not follow redirects. Resolver responses are bounded to 16 KiB and read with strict UTF-8 validation and duplicate-key rejection.

The customer resolver endpoint must be available over public HTTPS. Private destinations are not supported by this transport.

## Release boundary

The adapter is disabled by default and can only be enabled with sandbox Smile ID credentials in this service. Country/product routing still requires the existing coverage registry's legal, provider-contract, security, operations and privacy/transfer approvals. The production no-persistence gate remains unchanged and blocks production verification POST requests.

This implementation does not fetch live catalogues automatically, does not perform authenticated production ID-status checks, does not read production credentials, and does not submit live identity checks. Those are separate qualification activities.
