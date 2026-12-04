# @metadusk/mts-sdk

Headless, stateless TypeScript client for **Metadusk Trust Services (MTS)**. This package exposes verification catalogue, readiness and verification submission only. It does not expose DII account, session, MFA, organisation or authorization APIs.

## Install status

Private, unpublished release candidate. Do not publish until provider, country, privacy and independent security gates pass.

## Usage

```ts
import { MtsClient } from '@metadusk/mts-sdk';

const mts = new MtsClient({
  baseUrl: process.env.METADUSK_IDENTITY_URL!, // shared public origin; SDK routes under /mts
  getAccessToken: () => issueShortLivedMtsToken(),
});
const readiness = await mts.getVerificationReadiness();
if (readiness.status === 'ready') {
  // Submit only a product/country route explicitly enabled for your tenant.
}
```

The client is headless and does not persist evidence, tokens, identity records, jobs or results. It never retries submissions automatically. The API remains authoritative and may return 503/422 while a product/country route is disabled or unqualified.
