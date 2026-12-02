# MIVC service and capability register

This register tracks the seven MIVC specialist service domains consolidated in this repository. A workspace or capability marked planned is not an implementation or availability claim.

| Domain | Current disposition | Implementation location |
|---|---|---|
| Identity Center (DII) | Existing implementation work; verify each capability against its PR and release gates | [Metadusk Identity](https://github.com/Iamgetty/metadusk-identity) |
| Trust Services (MTS) | Verification implementation work exists; KYC/KYB/biometric remain partial and other capabilities require implementation/qualification | [Metadusk Identity](https://github.com/Iamgetty/metadusk-identity) |
| Digital Credential Services | Workspace created; development not started | [services/digital-credential-services](../services/digital-credential-services/README.md) |
| Digital Signature and Trust Transactions | Workspace created; development not started | [services/digital-signature-and-trust-transactions](../services/digital-signature-and-trust-transactions/README.md) |
| Identity Governance and Administration | Workspace created; development not started | [services/identity-governance-and-administration](../services/identity-governance-and-administration/README.md) |
| Privacy and Consent Services | Workspace created; development not started | [services/privacy-and-consent-services](../services/privacy-and-consent-services/README.md) |
| Identity Intelligence Services | Workspace created; development not started | [services/identity-intelligence-services](../services/identity-intelligence-services/README.md) |

## Repository and development boundaries

- This repository contains the current DII and Trust Services implementation work plus the five additional planned service workspaces under `services/`.
- All service directories are ordinary directories in this Git repository, not nested Git repositories or submodules.
- When development begins, each service's code, tests, API contracts, documentation, and release evidence belong in its corresponding workspace.
- Keep customer-installed deployments database-free, headless, and stateless. No hidden local persistence of customer identity, credential, MFA, session, or token data is permitted.
- Do not merge or deploy without explicit approval.

## Status vocabulary

- **Planned:** agreed future capability; implementation may not have started.
- **In development:** code exists on a working branch or pull request.
- **Implemented:** code and relevant tests exist; this does not imply operational readiness.
- **Staging verified:** exercised in a controlled staging environment with recorded evidence.
- **Operationally enabled:** required dependencies, controls, monitoring, and release gates are satisfied.
- **Production ready:** release approval and production-readiness evidence are complete.
- **Disabled:** deliberately unavailable; do not present as an active service.

Update this register only from verifiable repository and release evidence.
