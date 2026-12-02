# MIVC architecture and service boundaries

## 1. Platform model

Metadusk Identity & Verification Center (MIVC) is the parent platform and engineering domain for seven specialist service domains. This repository is the canonical MIVC workspace and owns shared architecture, governance, service boundaries, contracts and release alignment. It is not a monolithic runtime.

The repository is intentionally organized around two top-level service divisions:

- **Identity Center** — identity authority and identity-centric capabilities.
- **Trust Services** — verification, screening, transaction trust and digital-signature capabilities.

## 2. Directory structure

```text
metadusk-identity/
├── README.md
├── architecture/
├── governance/
└── services/
    ├── identity-center/
    │   ├── README.md
    │   ├── dii/
    │   ├── digital-credential-services/
    │   ├── identity-governance-and-administration/
    │   ├── identity-intelligence-services/
    │   └── privacy-and-consent-services/
    └── trust-services/
        ├── README.md
        ├── mts/
        └── digital-signature-and-trust-transactions/
```

Each service directory is an ordinary directory in this repository, not a nested Git repository or submodule. The division README files provide service indexes.

## 3. Identity Center

- **DII — Digital Identity Infrastructure:** identity authority, account and identity lifecycle, authentication, sessions, MFA/account security, organisations, authorization, applications, OAuth/OIDC and federation. Service boundary: `services/identity-center/dii`. Existing runtime remains at `apps/identity-core`.
- **Digital Credential Services:** credential issuance, presentation, validation, exchange, status and revocation. Workspace: `services/identity-center/digital-credential-services`. Planned.
- **Identity Governance and Administration:** provisioning, deprovisioning, access reviews, roles, entitlements and lifecycle governance. Workspace: `services/identity-center/identity-governance-and-administration`. Planned.
- **Identity Intelligence Services:** duplicate/synthetic identity signals, anomaly detection and relationship intelligence. Workspace: `services/identity-center/identity-intelligence-services`. Planned.
- **Privacy and Consent Services:** privacy preferences, consent lifecycle and data-sharing permissions. Workspace: `services/identity-center/privacy-and-consent-services`. Planned.

## 4. Trust Services

- **MTS — Metadusk Trust Services:** verification catalogue and orchestration, provider adapters, document/evidence workflows, biometrics, screening and transaction trust. Service boundary: `services/trust-services/mts`. Existing runtime remains at `apps/verification`.
- **Digital Signature and Trust Transactions:** digital signatures, digital seals, timestamps, signing workflows, signature validation and trust-transaction evidence. Workspace: `services/trust-services/digital-signature-and-trust-transactions`. Planned.

The five planned workspaces are structural placeholders. Their presence does not mean implementation has started or that they are operational or production-ready.

## 5. Runtime and operating-context boundaries

Keep the existing DII and MTS runtime source locations intact during this directory organization. Do not move runtime source trees, migrations, tests, Docker contexts, deployment definitions or CI paths as part of this change.

Review implementation against two distinct operating contexts:

1. **Metadusk-operated authority:** first-party identity services may use approved durable infrastructure where required for account, session, recovery, revocation and protocol state.
2. **Customer/client-installed mode:** installation must not impose a database, Redis or local persistence requirement. It must not silently retain customer identities, credentials, sessions, MFA secrets, evidence, screening results, transaction payloads or tokens. Capabilities requiring durable state must use an explicitly selected customer-controlled or remote authoritative service, or remain unavailable in stateless mode.

These contexts must not be conflated in configuration, documentation, tests or release claims.

## 6. Cross-service contracts

Before services integrate, define and version explicit contracts for identity and subject identifiers; authentication and assurance context; credential formats and lifecycle; verification outcomes and evidence references; consent and privacy decisions; signing requests and verification results; audit event shape and correlation identifiers; and error semantics, compatibility and deprecation.

Do not share private keys, password material, session secrets or other sensitive state through shared packages or cross-service contracts.

## 7. Security and delivery rules

- Keep every service headless and API-first; no mandatory dashboard or frontend.
- Keep provider integrations replaceable and provider-neutral.
- Customer-installed deployments remain database-free and stateless.
- Do not introduce mandatory persistence for customer-installed mode.
- Use least-privilege service identities and scoped credentials.
- Validate inputs at trust boundaries and keep secrets out of source control, logs and client bundles.
- Treat security-critical dependency failures as unavailable; do not silently downgrade.
- Define data ownership, retention, deletion and revocation semantics for every stateful capability.
- Develop each service inside its division directory and keep its implementation, tests, API contracts, documentation and release evidence within its service boundary.
- Use feature branches and pull requests. Run relevant tests before merge.
- Do not merge or deploy without explicit approval.
- Mark planned, partial, disabled, staging-only and production-ready capabilities accurately.
