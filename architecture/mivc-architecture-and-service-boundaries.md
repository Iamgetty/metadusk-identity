# MIVC architecture and service boundaries

## 1. Platform model

Metadusk Identity & Verification Center (MIVC) is the parent platform domain for seven specialist service domains. This repository is the consolidated engineering workspace for their architecture, governance, service directories and implementation. It is not a monolithic runtime and is not required by an installed service at runtime.

## 2. Existing implementation repository: Metadusk Identity

Repository: https://github.com/Iamgetty/metadusk-identity

This repository contains implementation work for two MIVC domains:

- **Digital Identity Infrastructure (DII):** identity authority, account and identity lifecycle, and identity integration capabilities.
- **Metadusk Trust Services (MTS):** verification capabilities, including the work tracked in the verification capability registry.

Keep the current DII and MTS runtime source locations intact while these domains are completed and qualified. Do not move the existing runtime source trees as part of this directory consolidation.

Review its implementation against two distinct operating contexts:

1. **Metadusk-operated authority:** central first-party identity services may use durable infrastructure where required for account, session, recovery, revocation, and protocol state.
2. **Customer/client-installed mode:** installation and operation must not impose a database, Redis, or local persistence requirement. It must not silently retain customer identities, credentials, sessions, MFA secrets, or tokens. If a requested capability requires durable state, it must use a customer-selected or remote authoritative service, or be explicitly unavailable in stateless mode.

These contexts must not be conflated in configuration, documentation, tests, or release claims.

## 3. Five service workspaces in this repository

The following five additional planned service workspaces live under `services/` in this repository, alongside `services/digital-identity-infrastructure/` and `services/metadusk-trust-services/`:

- `services/digital-credential-services/` — Digital Credential Services
- `services/digital-signature-and-trust-transactions/` — Digital Signature and Trust Transactions
- `services/identity-governance-and-administration/` — Identity Governance and Administration
- `services/privacy-and-consent-services/` — Privacy and Consent Services
- `services/identity-intelligence-services/` — Identity Intelligence Services

Each directory is a service workspace, not a nested Git repository or submodule. When development begins, keep its implementation, tests, versioned API contracts, documentation, and release evidence within its own directory. The MIVC parent repository remains the Git and governance boundary.

The workspaces are currently structural placeholders. Their creation does not mean development has started or that their services are implemented.

## 4. Cross-service contracts

Before services integrate, define and version explicit contracts for:

- identity and subject identifiers;
- authentication and assurance context;
- credential formats and lifecycle;
- verification outcomes and evidence references;
- consent and privacy decisions;
- signing requests and verification results;
- audit event shape and correlation identifiers;
- error semantics, version compatibility, and deprecation.

Do not share private keys, password material, session secrets, or other sensitive state through shared packages or cross-service contracts.

## 5. Security, installation, and state rules

- Keep every service headless and API-first; no mandatory dashboard or frontend.
- Keep provider integrations replaceable and provider-neutral.
- Customer-installed deployments must be database-free and stateless.
- Do not introduce mandatory PostgreSQL, MySQL, SQLite, Redis, local files, or another persistence layer for customer-installed mode.
- Do not silently persist customer identities, credentials, passwords, MFA secrets, sessions, or tokens.
- Where durable state is necessary, use an explicitly selected customer-controlled or remote authoritative service; otherwise make the stateful capability unavailable in stateless mode.
- Keep Metadusk-operated infrastructure separate from customer-installed deployment assumptions.
- Use least-privilege service identities and scoped credentials.
- Validate inputs at trust boundaries.
- Keep secrets out of source control, logs, and client bundles.
- Treat security-critical dependency failures as unavailable; do not silently downgrade.
- Define data ownership, retention, deletion, and revocation semantics for every stateful capability.

## 6. Delivery rules

- Develop each of the five planned services inside its corresponding `services/<service-name>/` workspace in this repository.
- Keep the existing DII and MTS runtime sources under `apps/identity-core` and `apps/verification` respectively until a separate source-tree migration is explicitly approved.
- Use feature branches and pull requests for subsequent changes.
- Run relevant unit, integration, security, and compatibility tests before merge.
- Do not merge or deploy without explicit approval.
- Mark planned, partial, disabled, staging-only, and production-ready capabilities accurately.
