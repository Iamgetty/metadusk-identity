# MIVC architecture and service boundaries

## 1. Platform model

Metadusk Identity & Verification Center (MIVC) is the parent platform and engineering domain for seven specialist services. This repository is the canonical MIVC workspace and owns shared architecture, governance, service boundaries, contracts and release alignment. It is not a monolithic runtime.

**All seven services are peers and must be located directly under `services/`.** DII and MTS are two of those seven services; they are not parent folders for the other services.

## 2. Directory structure

```text
services/
├── digital-identity-infrastructure/
├── metadusk-trust-services/
├── identity-governance-and-administration/
├── identity-intelligence-services/
├── digital-credential-services/
├── privacy-and-consent-services/
└── digital-signature-and-trust-transactions/
```

Each service directory is an ordinary directory in this repository, not a nested Git repository or submodule.

## 3. The seven MIVC services

1. **Digital Identity Infrastructure (DII / Metadusk Identity):** identity authority, account and identity lifecycle, authentication, sessions, MFA/account security, organisations, authorization, applications, OAuth/OIDC and federation. Service boundary: `services/digital-identity-infrastructure`. Existing runtime remains at `apps/identity-core`.
2. **Metadusk Trust Services (MTS):** verification catalogue and orchestration, provider adapters, document/evidence workflows, biometrics, screening and transaction trust. Service boundary: `services/metadusk-trust-services`. Existing runtime remains at `apps/verification`.
3. **Identity Governance and Administration:** provisioning, deprovisioning, access reviews, roles, entitlements and lifecycle governance. Workspace: `services/identity-governance-and-administration`. Planned.
4. **Identity Intelligence Services:** duplicate/synthetic identity signals, anomaly detection and relationship intelligence. Workspace: `services/identity-intelligence-services`. Planned.
5. **Digital Credential Services:** credential issuance, presentation, validation, exchange, status and revocation. Workspace: `services/digital-credential-services`. Planned.
6. **Privacy and Consent Services:** privacy preferences, consent lifecycle and data-sharing permissions. Workspace: `services/privacy-and-consent-services`. Planned.
7. **Digital Signature and Trust Transactions:** digital signatures, digital seals, timestamps, signing workflows, signature validation and trust-transaction evidence. Workspace: `services/digital-signature-and-trust-transactions`. Planned.

The five planned workspaces are structural placeholders. Their presence does not mean implementation has started or that they are operational or production-ready.

## 4. Runtime and operating-context boundaries

Keep the existing DII and MTS runtime source locations intact during this service-directory correction. Do not move runtime source trees, migrations, tests, Docker contexts, deployment definitions or CI paths as part of this change.

Review implementation against two distinct operating contexts:

1. **Metadusk-operated authority:** first-party identity services may use approved durable infrastructure where required for account, session, recovery, revocation and protocol state.
2. **Customer/client-installed mode:** installation must not impose a database, Redis or local persistence requirement. It must not silently retain customer identities, credentials, sessions, MFA secrets, evidence, screening results, transaction payloads or tokens. Capabilities requiring durable state must use an explicitly selected customer-controlled or remote authoritative service, or remain unavailable in stateless mode.

These contexts must not be conflated in configuration, documentation, tests or release claims.

## 5. Cross-service contracts

Before services integrate, define and version explicit contracts for identity and subject identifiers; authentication and assurance context; credential formats and lifecycle; verification outcomes and evidence references; consent and privacy decisions; signing requests and verification results; audit event shape and correlation identifiers; and error semantics, compatibility and deprecation.

Do not share private keys, password material, session secrets or other sensitive state through shared packages or cross-service contracts.

## 6. Security and delivery rules

- Keep every service headless and API-first; no mandatory dashboard or frontend.
- Keep provider integrations replaceable and provider-neutral.
- Customer-installed deployments remain database-free and stateless.
- Do not introduce mandatory persistence for customer-installed mode.
- Use least-privilege service identities and scoped credentials.
- Validate inputs at trust boundaries and keep secrets out of source control, logs and client bundles.
- Treat security-critical dependency failures as unavailable; do not silently downgrade.
- Define data ownership, retention, deletion and revocation semantics for every stateful capability.
- Keep each service's code, tests, API contracts, documentation and release evidence within its own direct child directory under `services/`.
- Use feature branches and pull requests. Run relevant tests before merge.
- Do not merge or deploy without explicit approval.
- Mark planned, partial, disabled, staging-only and production-ready capabilities accurately.
