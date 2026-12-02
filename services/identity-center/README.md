# Identity Center

Identity Center owns the identity authority and identity-centric capabilities within MIVC.

## Service domains

- [DII — Digital Identity Infrastructure](dii/README.md) — identity authority, authentication, sessions, account security, organisations, authorization, applications and federation. Runtime remains at `apps/identity-core`.
- [Digital Credential Services](digital-credential-services/README.md) — issuance, presentation, validation, exchange, status and revocation. **Planned.**
- [Identity Governance and Administration](identity-governance-and-administration/README.md) — provisioning, deprovisioning, access reviews, roles and entitlements. **Planned.**
- [Identity Intelligence Services](identity-intelligence-services/README.md) — identity risk signals, anomaly detection and relationship intelligence. **Planned.**
- [Privacy and Consent Services](privacy-and-consent-services/README.md) — privacy preferences, consent lifecycle and data-sharing permissions. **Planned.**

The five planned workspaces are structural placeholders, not implemented or production-ready services. DII's existing runtime, migrations, tests and deployment paths remain under `apps/identity-core`; this directory is its service boundary.
