# MIVC service and capability register

This register tracks all seven MIVC services. Every service is a peer directly under `services/`. A workspace or capability marked planned is not an implementation or availability claim.

| Service | Current disposition | Workspace |
|---|---|---|
| Digital Identity Infrastructure (DII / Metadusk Identity) | Existing implementation work; verify each capability against its PR and release gates | [services/digital-identity-infrastructure](../services/digital-identity-infrastructure/README.md) |
| Metadusk Trust Services (MTS) | Verification implementation work exists; KYC/KYB/biometric remain partial and other capabilities require implementation/qualification | [services/metadusk-trust-services](../services/metadusk-trust-services/README.md) |
| Identity Governance and Administration | Workspace created; development not started | [services/identity-governance-and-administration](../services/identity-governance-and-administration/README.md) |
| Identity Intelligence Services | Workspace created; development not started | [services/identity-intelligence-services](../services/identity-intelligence-services/README.md) |
| Digital Credential Services | Workspace created; development not started | [services/digital-credential-services](../services/digital-credential-services/README.md) |
| Privacy and Consent Services | Workspace created; development not started | [services/privacy-and-consent-services](../services/privacy-and-consent-services/README.md) |
| Digital Signature and Trust Transactions | Workspace created; development not started | [services/digital-signature-and-trust-transactions](../services/digital-signature-and-trust-transactions/README.md) |

## Repository and development boundaries

- This repository is the canonical MIVC parent workspace. Its four primary human-facing sections are `README.md`, `architecture/`, `governance/` and `services/`. Supporting directories such as `.github/`, `apps/`, `docs/` and `packages/` remain at the root where required by GitHub automation, runtime source, implementation documentation and package tooling.
- All seven service directories are direct children of `services/`; there are no Identity Center or Trust Services parent folders in the service tree.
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
