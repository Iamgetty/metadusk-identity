# Metadusk Identity — Repository Governance

## Role in the Metadusk group
This repository contains the existing Metadusk Identity implementation associated with MIVC's **Identity Center** and **Trust Services** work. It remains a separate implementation repository while the longer-term MIVC consolidation decision is deferred. Do not move, split, rename or duplicate its implementation as part of repository-foundation work.

## Source of truth
The [Metadusk-Inc group structure](https://github.com/Iamgetty/Metadusk-Inc/blob/main/docs/group-structure.md), [MIVC charter](https://github.com/Iamgetty/Metadusk-Inc/blob/main/divisions/identity-and-verification-center.md) and [product portfolio](https://github.com/Iamgetty/Metadusk-Inc/blob/main/docs/product-portfolio.md) define corporate ownership and division boundaries. The code, tests, migrations, workflows and release gates in this repository define actual implementation status.

## Architecture constraints
Customer-installed/delegated MIVC Identity must remain headless, stateless and database-free: no mandatory local database, Redis or other persistence; no local storage of customer identities, credentials, MFA secrets, recovery secrets or customer session records. Customer-owned identity and metadata providers own durable customer state. Optional persistence used by a separately operated first-party authority must not become a hidden customer-installation dependency. Any exception requires explicit architecture approval and tests proving the modes remain separated.

## Scope boundaries
- Identity Center: identity infrastructure, identity lifecycle interfaces, identity metadata and federation capabilities implemented by this repository.
- Trust Services: verification capabilities implemented here, including provider boundaries and capability status.
- Authentication mechanisms remain owned by MAS; identity and authentication are related but distinct.
- Group-wide security operations remain owned by MSOC.

## Change control
Preserve existing CI, security scanning, release gates and PR history. Do not weaken checks to make a build green. Keep changes on feature branches and use PRs. Never merge, deploy, provision paid infrastructure or activate external providers without explicit approval.

## Testing expectations
Retain the existing code-level test suites. Add unit, integration, provider contract/conformance, protocol, security, tenant-isolation, stateless/delegated-mode and release-gate tests with each implementation change. Tests must use synthetic data and isolated non-production providers. Passing repository tests alone is not production qualification.

## Repository setup status
This document establishes governance only. It does not add product functionality, activate providers or certify launch readiness.
