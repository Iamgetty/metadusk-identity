# Metadusk Identity — Repository Governance

## Role in the Metadusk group

This repository contains **Metadusk Identity**, including Digital Identity Infrastructure (DII) and Metadusk Trust Services (MTS). It is a product and infrastructure repository under Metadusk Inc. Do not move, split, rename or duplicate its implementation without an approved architecture decision.

## Source of truth

Corporate ownership and product boundaries are defined by the current Metadusk Inc group structure and product portfolio. The code, tests, migrations, workflows and release gates in this repository define actual implementation and qualification status. A roadmap, catalogue entry or documentation statement is not proof that a capability is implemented or generally available.

## Architecture constraints

- Customer-installed MTS remains headless, stateless and database-free. It must not persist customer identities, credentials, sessions, MFA secrets, evidence, verification results or transaction payloads.
- DII identity and authentication authority follows the approved deployment mode. In the delegated/customer-owned mode, customer identity, credential and durable metadata providers own customer state; do not introduce a hidden Metadusk-owned credential database dependency.
- Metadusk Identity and Metadusk Authenticator are distinct products. Do not make the Authenticator a mandatory bundled dependency of DII.
- Any change to persistence, data-controller boundaries, key custody or customer-owned state requires explicit architecture, privacy and security review, with tests proving the supported modes remain separated.

## Product boundaries

- **Digital Identity Infrastructure (DII):** identity lifecycle, authentication, authorization, tenant and organization management, application and service identities, sessions, MFA integration, OAuth/OIDC and federation.
- **Metadusk Trust Services (MTS):** verification and trust capabilities such as KYC, KYB, AML and screening, subject to product-specific provider, country, privacy and operational qualification.
- A successful authentication is not proof that a person or business has been verified. Keep identity/authentication and verification case workflows distinct.

## Change control

Preserve existing CI, security scanning, release gates and PR history. Do not weaken checks to make a build green. Keep changes on feature branches and use PRs. Do not merge around required reviews or checks. Do not deploy, provision paid infrastructure, activate external providers or create production secrets without explicit approval.

## Testing expectations

Retain existing code-level suites. Add unit, integration, provider contract/conformance, protocol, security, tenant-isolation, stateless/delegated-mode and release-gate tests with each implementation change. Tests must use synthetic data and isolated non-production providers. Passing repository tests alone is not production qualification.

## Repository setup status

This document establishes governance only. It does not add product functionality, activate providers, relax release gates or certify launch readiness.
