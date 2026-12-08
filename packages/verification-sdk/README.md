# Legacy combined SDK — superseded

This package is retained only for repository compatibility and historical tests. It combines DII and MTS operations and is **not the SDK package for new integrations**. It is private and must not be published.

Use the separate packages instead:

- `@metadusk/dii-sdk` — identity, application registration, organisation and authorization APIs.
- `@metadusk/mts-sdk` — verification catalogue, capabilities, readiness and verification submission APIs.

Both packages use the same public Metadusk Identity origin. The MTS SDK automatically routes requests below `/mts/`; DII uses the root API paths. Install either package independently or both in the same Node.js backend.

Both packages are Node.js server-side SDKs (Node 24+). Never expose bearer-token providers or verification evidence to browser/mobile bundles. The MTS API remains fail-closed under the current no-persistence release policy; the SDK does not bypass that policy.

Publication of the new SDKs remains gated on the consolidated release approval. This legacy package must not be used as a workaround.
