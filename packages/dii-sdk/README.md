# @metadusk/dii-sdk

Server-side TypeScript client for **Digital Identity Infrastructure (DII)**. This package is intentionally separate from MTS and contains no verification submission API.

## Install status

Private, unpublished release candidate. Do not publish until the consolidated release gates pass.

## Usage

```ts
import { DiiClient } from '@metadusk/dii-sdk';

const dii = new DiiClient({
  baseUrl: process.env.METADUSK_IDENTITY_URL!,
  getAccessToken: () => getCurrentDiiSessionToken(),
});
const { identity } = await dii.getCurrentIdentity();
```

The token provider runs per request and must return the authenticated DII bearer session token. The SDK accepts the DII opaque session-token format, does not cache tokens, persist identity data, or expose credentials to browser clients. HTTPS is required outside localhost. Responses are bounded to 1 MiB.
