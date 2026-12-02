# MIVC service and capability register

This register tracks the seven MIVC specialist service domains under the two canonical divisions. A workspace or capability marked planned is not an implementation or availability claim.

## Identity Center

| Domain | Current disposition | Workspace |
|---|---|---|
| DII — Digital Identity Infrastructure (Metadusk Identity) | Existing implementation work; verify each capability against its PR and release gates | [services/identity-center/dii](../services/identity-center/dii/README.md) |
| Digital Credential Services | Workspace created; development not started | [services/identity-center/digital-credential-services](../services/identity-center/digital-credential-services/README.md) |
| Identity Governance and Administration | Workspace created; development not started | [services/identity-center/identity-governance-and-administration](../services/identity-center/identity-governance-and-administration/README.md) |
| Identity Intelligence Services | Workspace created; development not started | [services/identity-center/identity-intelligence-services](../services/identity-center/identity-intelligence-services/README.md) |
| Privacy and Consent Services | Workspace created; development not started | [services/identity-center/privacy-and-consent-services](../services/identity-center/privacy-and-consent-services/README.md) |

## Trust Services

| Domain | Current disposition | Workspace |
|---|---|---|
| MTS — Metadusk Trust Services | Verification implementation work exists; KYC/KYB/biometric remain partial and other capabilities require implementation/qualification | [services/trust-services/mts](../services/trust-services/mts/README.md) |
| Digital Signature and Trust Transactions | Workspace created; development not started | [services/trust-services/digital-signature-and-trust-transactions](../services/trust-services/digital-signature-and-trust-transactions/README.md) |

## Repository and development boundaries

- This repository is the canonical MIVC parent workspace. Its four primary human-facing sections are `README.md`, `architecture/`, `governance/` and `services/`. Supporting directories such as `.github/`, `apps/`, `docs/` and `packages/` remain at the root where required by GitHub automation, runtime source, implementation documentation and package tooling.
- Service domains are grouped under `services/identity-center/` and `services/trust-services/`.
- All service directories are ordinary directories in this Git repository, not nested Git repositories or submodules.
- Keep each service's code, tests, API contracts, documentation and release evidence in its own workspace as development begins.
- DII runtime sources remain under `apps/identity-core`; MTS runtime sources remain under `apps/verification` until a separately reviewed migration.
- Customer-installed deployments must remain headless, database-free and stateless. No hidden persistence of customer identity, credential, MFA, session, evidence, screening or transaction data is permitted.
- Do not merge or deploy without explicit approval.

## Status vocabulary

- **Planned:** agreed future capability; implementation may not have started.
- **In development:** code exists on a working branch or pull request.
- **Implemented:** code and relevant tests exist; this does not imply operational readiness.
- **Staging verified:** exercised in a controlled staging environment with recorded evidence.
- **Operationally enabled:** required dependencies, controls, monitoring and release gates are satisfied.
- **Production ready:** release approval and production-readiness evidence are complete.
- **Disabled:** deliberately unavailable; do not present as an active service.

Update this register only from verifiable repository and release evidence.
