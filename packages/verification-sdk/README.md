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

## Shared identity infrastructure

The SDK also exposes the central control-plane operations:

- `createApplication({ name, type, redirectUris })` and `listApplications()` for registered relying applications. Confidential client secrets are returned once at creation or rotation.
- `createOrganisation(name)` and `listOrganisations()` for organisation tenancy.
- `decidePermission(organisationId, permission)` to request a central role-based authorization decision.

The HTTP API additionally supports organisation member management and service-identity lifecycle operations:

- `POST /v1/organisations/{id}/members`, `PATCH /v1/organisations/{id}/members/{identityId}`, `DELETE /v1/organisations/{id}/members/{identityId}`
- `POST /v1/organisations/{id}/service-identities`, with secret rotation and revocation endpoints.
- `GET /v1/authorization/catalogue` for the versioned permission and role catalogue.

The initial implementation uses in-memory adapters for development and tests only. It deliberately refuses production startup until approved durable repositories are supplied. This batch does not enable OAuth/OIDC token issuance, federation, production persistence or cross-product entitlements. Those remain separate implementation steps.

## Asynchronous verification updates

The customer callback contract is provider-neutral: customers receive only Metadusk Identity event names, correlation identifiers, normalized check categories and normalized outcomes. For an async-capable route, submit an opaque `correlationId`; MTS responds with HTTP 202 and a verification result whose status is `accepted`. The callback destination and signing secret are provisioned separately in trusted tenant configuration. Never include a callback URL or webhook secret in the verification request.

For an async-capable route, include a customer-owned opaque attempt reference:

```ts
const accepted = await identity.createVerification('kyc', {
  kind: 'government_id',
  countryCode: 'NG',
  correlationId: 'customer-attempt-2026-000123',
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

if (accepted.status === 'accepted') {
  // Match the later normalized callback using correlationId.
}
```

**Asynchronous callback delivery is not enabled in the current release.** The current executable does not provision tenant callback registrations or activate an async provider adapter. Do not assume a submitted verification will produce an event until MTS explicitly enables the route.

When enabled, MTS signs the exact raw request body with HMAC-SHA256 using the tenant's provisioned callback secret. The signature input is the timestamp header, a literal period, then the raw body bytes. The SDK exports `verifyMetaduskWebhookSignature` and the `MetaduskIdentityWebhookEvent` type:

```ts
import { verifyMetaduskWebhookSignature, type MetaduskIdentityWebhookEvent } from '@metadusk/identity-sdk';

// Capture rawBody before your framework parses JSON.
const verified = verifyMetaduskWebhookSignature({
  secret: process.env.METADUSK_WEBHOOK_SECRET!,
  timestamp: request.headers['x-metadusk-event-timestamp']!,
  signature: request.headers['x-metadusk-event-signature']!,
  rawBody,
});
if (!verified) {
  response.status(401).end();
  return;
}

const event = JSON.parse(rawBody.toString('utf8')) as MetaduskIdentityWebhookEvent;
// Persist event.eventId with your own transaction to deduplicate deliveries.
```

The event ID is stable for an identical upstream event. Delivery is best-effort rather than exactly-once; customer systems own durable correlation, signature replay handling, idempotency, final decisions and audit records. Never store raw evidence or provider-specific payloads in callback handlers.

## Errors

Non-2xx API responses throw `MetaduskIdentityError` with `status`, `code` and optional `requestId`. Transport failures are reported as `transport_error`. The SDK never includes bearer tokens or request evidence in error messages. Exceptions from the token provider are replaced with a generic token_provider_error so issuer secrets in underlying exception text are not propagated.

## Development

```sh
npm install
npm test
```


## Customer-owned identity providers

In delegated customer-provider mode, `getAccessToken` may return the customer's opaque session token (40–128 URL-safe characters) as well as a signed JWT used by other service integrations. The SDK passes the token to the configured API for each request; it does not persist or cache it. Keep this SDK on the integrator's server and do not expose customer session tokens to browser or mobile code.

For the delegated identity surface:

```ts
const identity = await client.getCurrentIdentity();
```

The customer remains responsible for credential verification, session issuance/revocation, identity records and account lifecycle. Metadusk Identity does not create or migrate customer identity records in this mode.


## Implementing a customer provider in TypeScript

The current customer identity-provider contract is **2.0.0**, matching the DII runtime. Both `authenticate` and `verifySession` results must include the original `authTime` as an ISO-8601 timestamp; adapters generated against contract 1.0.0 must be upgraded before they can be registered.

The SDK exports the versioned provider contract types for adapter authors:

```ts
import {
  CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION,
  type CustomerIdentityProvider,
} from '@metadusk/identity-sdk';

export const contractVersion = CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION;

export function createCustomerIdentityProvider({ tenantId, env }): CustomerIdentityProvider {
  // Delegate to the customer's existing identity/session authority.
  // Do not create a Metadusk-owned credential store.
  return {
    async authenticate(credentials, context) { /* verify with customer auth */ return null; },
    async verifySession(sessionToken, context) { /* verify customer session */ return null; },
    async revokeSession(sessionToken, context) { /* revoke customer session */ return false; },
    async getIdentity(subject, context) { /* read customer identity */ return null; },
    async updateProfile(subject, patch, context) { /* update customer profile */ return null; },
    // healthCheck is optional.
  };
}
```

The type contract documents that `healthCheck` is optional and that authentication may return `null` for invalid credentials. The customer remains the system of record for credentials, identity lifecycle and sessions.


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
