# Digital Signature and Trust Transactions

**Parent:** Metadusk Identity & Verification Center (MIVC)  
**Status:** Planned — workspace established; implementation has not started.

## Responsibility

Owns digital signing and trust-transaction capabilities, including signing workflows, digital seals, timestamps, signature validation, and transaction evidence. Key custody and cryptographic provider boundaries must be explicit before implementation.

## Engineering boundary

- This directory is a service workspace inside the MIVC parent repository; it is not a nested Git repository or Git submodule.
- Keep implementation, tests, API contracts, documentation, and release evidence within this service boundary as development begins.
- Keep the service headless and API-first; do not make a dashboard or frontend a mandatory runtime dependency.
- Preserve provider neutrality through replaceable adapters and explicit integration contracts.
- Customer-installed deployments must remain database-free and stateless: no mandatory local database, Redis, filesystem-backed customer state, or hidden persistence. Any durable state required by a capability must be owned by an explicitly selected customer-controlled or remote authority, not silently stored by this service.
- Do not assume dependencies on the wider Metadusk ecosystem; define optional integrations explicitly.
- Do not claim implementation, operational enablement, or production availability until supported by tests and release evidence.

## Initial contents

Implementation, tests, versioned API contracts, threat model, operational guidance, and release evidence will be added here when development is authorized to begin.
