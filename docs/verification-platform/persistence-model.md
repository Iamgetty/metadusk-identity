# Verification Platform — Persistence Model (Superseded)

**Status: REJECTED / NOT APPLICABLE.** This proposal is retained only as historical context. It is superseded by the accepted stateless, no-storage Metadusk Identity architecture in [architecture.md](./architecture.md) and [persistence-adapter-architecture-gate.md](./persistence-adapter-architecture-gate.md).

Metadusk Identity must not implement this model.

The product is permitted to read and process submitted identity information transiently in memory to perform verification, return a normalized result, and discard the submitted information. It must never save or retain identity details, documents, biometrics, government identifiers, end-user credentials or raw provider responses.

Accordingly, none of the following proposed records or workflows are authorized:
- Tenant, tenant membership or provisioning records stored by Metadusk Identity.
- Persistent API-key registries, key verifier records or durable revocation records.
- Durable product entitlements or audit records.
- Verification case/result records or idempotency tables.
- Provider execution records, evidence references or raw provider responses.
- Webhook endpoints, durable outbox records, delivery queues or retry/dead-letter storage.
- Database schemas, migrations, backups, object storage, caches or any other persistent operational store.

The repository contracts and transactional domain services created from this proposal are exploratory prototypes only. They must be removed or isolated from the production runtime; they are not requirements and must not be implemented by adding a database adapter.

Stateless authentication, tenant context, key expiry, scope enforcement, replay limitations and provider credential custody require a separate design that does not introduce persistent storage. If a desired guarantee cannot be provided statelessly, document that limitation rather than adding storage without explicit product-owner approval.

Do not use this document as an implementation checklist, database specification or authorization to provision infrastructure.
