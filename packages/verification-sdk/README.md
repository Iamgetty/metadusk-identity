# @metadusk/identity-sdk

Server-side TypeScript SDK for the headless Metadusk Identity API. Do not use it in browser/mobile bundles: the bearer token belongs only on the integrator's backend.

## Availability

The SDK is implemented in this repository but is **not published to npm** yet. Publication is intentionally blocked until the standalone package, security review and release process are approved. For development, work from this package directory:

```sh
npm install
npm test
```

After an approved release, the intended install command will be:

```sh
npm install @metadusk/identity-sdk
```

## Create a client

```ts
import { MetaduskIdentityClient } from '@metadusk/identity-sdk';

const identity = new MetaduskIdentityClient({
  baseUrl: process.env.METADUSK_IDENTITY_URL!,
  // Return a short-lived signed token containing tenant_id, products and scopes.
  // The SDK calls this for each request and does not cache or persist the token.
  getAccessToken: async () => issueShortLivedIdentityToken(),
});

const products = await identity.listProducts();
const versions = await identity.getProductVersions('kyc');
```

## Submit a verification

```ts
const result = await identity.createVerification('kyc', {
  kind: 'government_id',
  countryCode: 'NG',
  subject: { reference: 'customer-ref-123', type: 'individual' },
  consent: {
    captured: true,
    capturedAt: new Date().toISOString(),
    noticeVersion: 'notice-v1',
  },
  evidence: [{
    type: 'government_id_front',
    mediaType: 'image/jpeg',
    data: base64EncodedDocument,
  }],
});
```

The SDK does not collect consent, capture evidence, store tokens, persist identity data, retry verification requests or retain results. API responses are read with a 1 MiB ceiling and invalid UTF-8/JSON or oversized bodies are rejected. It forwards the request to the configured API and returns the normalized response. Do not expose this SDK or its token provider to end-user clients.

KYC, KYB and biometric have initial request contracts. Other catalogue products remain proposals. The API returns 503 unless the service has an explicitly configured issuer, country coverage registry and approved provider adapters.

## Errors

Non-2xx API responses throw `MetaduskIdentityError` with `status`, `code` and optional `requestId`. Transport failures are reported as `transport_error`. The SDK never includes bearer tokens or request evidence in error messages. Exceptions from the token provider are replaced with a generic token_provider_error so issuer secrets in underlying exception text are not propagated.

## Development

```sh
npm install
npm test
```


## Health and readiness helpers

The SDK exposes three read-only operational checks:

- `getLiveness()` checks whether the service process is responding.
- `getReadiness()` reports whether the service can serve its read-only catalogue.
- `getVerificationReadiness()` reports whether verification routes are configured and approved.

The readiness methods return a typed `not_ready` response when the service responds with HTTP 503. They do not retry, enable verification, or bypass the production no-persistence gate.

```ts
const live = await client.getLiveness();
const service = await client.getReadiness();
const verification = await client.getVerificationReadiness();

if (live.status !== 'ok') throw new Error('Identity service is not live');
if (service.status !== 'ready') throw new Error('Identity service is not ready');
if (verification.status !== 'ready') {
  // Keep verification unavailable; never bypass this release gate.
  console.info('Verification is not currently available');
}
```

These methods are for trusted server-side integrators. Never expose service credentials in browser or mobile applications.
