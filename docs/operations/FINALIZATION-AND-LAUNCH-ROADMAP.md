# Finalization and launch roadmap

**Status: active close-out plan — production is not yet approved.**  
**Scope:** finish and launch the existing Metadusk Identity product. This roadmap replaces feature expansion as the immediate development priority; it does not authorize a merge, deployment, provider activation or production route activation.

## Product and architecture baseline

Metadusk Identity remains a provider-neutral, headless Digital Identity Infrastructure (DII) service.

- Customers retain ownership of credentials, password hashes, MFA/recovery factors, sessions and account lifecycle. They may either delegate authentication to their own server or let Metadusk Identity verify credentials through a narrowly scoped adapter to their own database.
- Customer-owned metadata stores own tenant metadata and durable OAuth/OIDC state.
- Customer-selected KMS/HSM or remote signing systems own private Ed25519 signing keys; private keys must not enter the Identity process.
- A shared/distributed rate limiter or approved edge control is required for production.
- PostgreSQL remains optional for development and is not a production prerequisite.
- Do not introduce a Metadusk-owned customer credential database or repurpose TradeMate hosting/compute as Metadusk Identity infrastructure. A customer's own database (including TradeMate's database when TradeMate is the customer) may be connected only through the reviewed adapter contract and separate customer authorization; MAS remains a separate future managed service with its own database.
- The Cloudflare Worker is an edge gateway, not the Identity backend. Keep it fail-closed until a real, approved backend is qualified and connected.
- The MCS verification route is a separate activation decision. Launching Identity Core does not automatically authorize document/biometric verification or external evidence processing.

## What is already present in the release candidate

The repository already contains the Identity Core and protocol implementation, TypeScript SDK, CLI, provider contracts and validators, provider-conformance runners, self-hosted systemd/container deployment references, health/readiness checks, CI/security/SBOM workflows, and controlled-release, operations, privacy and smoke-test procedures.

These are implementation assets, not proof that real customer integrations, deployed infrastructure, independent assessment or legal approvals have passed.

## Remaining launch gates

Only the following work should receive roadmap priority until launch.

### Gate 1 — Freeze and accept the release candidate

- [ ] Reconcile the release PR stack and confirm every required change is represented in one reviewed candidate.
- [ ] Confirm the candidate is based on the intended main history and has no conflicting first-party database/authentication changes.
- [ ] Review the complete diff, licensing, security boundaries and documentation.
- [ ] Obtain a fresh independent approval against the exact current head; resolve all review threads.
- [ ] Run all required CI, security, dependency, secret-scanning, container and SBOM/provenance checks against that exact head.
- [ ] Record the final main SHA, immutable artifact digest, SBOM and workflow evidence.

**Exit evidence:** reviewed, integrated candidate; current independent approval; all required exact-head checks green; no unresolved merge conflicts or release-blocking findings.

### Gate 2 — Qualify the four real production integrations

Use one isolated, synthetic first-customer tenant. Do not use production customer data or credentials for qualification.

- [ ] Customer authentication integration: qualify the selected mode (delegated customer server or Identity-managed authentication against customer-owned database), including credential verification, session verification/expiry/revocation, account-security boundaries, tenant isolation, failure behavior and provider/database health.
- [ ] Customer metadata store: application/organisation/service-identity/federation registries, OAuth/OIDC state, atomic single-use operations, consent cascade, token revocation, restart durability and cross-instance concurrency.
- [ ] Signing provider: Ed25519 signing and verification, non-exportable key custody, key rotation/overlap, emergency revocation, least privilege, outage behavior and recovery.
- [ ] Distributed rate limiter: atomic limits across instances, abuse/recovery coverage, outage behavior and fail-closed semantics.
- [ ] Run the repository's real-provider conformance commands against the supplied non-production implementations; retain redacted reports and independent review.
- [ ] Verify all four integrations use the same tenant boundary where required and no credential, token, recovery secret or private key is persisted by Metadusk Identity.

**Exit evidence:** named providers and owners; versioned configurations; successful isolated conformance reports; restart/multi-instance tests; failure-mode evidence; approved key custody and rate-limit design.

### Gate 3 — Qualify the actual deployment

- [ ] Select and document the launch topology and accountable infrastructure owner. Do not assume existing TradeMate AWS resources are available or appropriate.
- [ ] Prepare a dedicated isolated backend with approved host/container, IAM, secrets, network ingress/egress, TLS, origin restrictions and patching controls.
- [ ] Connect the Cloudflare gateway only to that qualified backend using the documented service binding. Do not use a public backend URL, synthetic fixture or unrelated service.
- [ ] Verify Cloudflare WAF/DDoS/rate controls and origin protection for the actual zone and plan.
- [ ] Verify liveness and readiness separately; readiness must fail if any required provider is unhealthy.
- [ ] Inspect actual logs, traces, metrics, crash handling, swap, backups and support tooling for prohibited credentials, tokens, identity claims or customer evidence.
- [ ] Complete load, restart, graceful shutdown, dependency outage and rollback tests in isolated staging.

**Exit evidence:** deployed non-production topology, exact configuration revision, restricted origin, successful dependency readiness, no-persistence inspection and operational test report.

### Gate 4 — Independent security and privacy/legal acceptance

- [ ] Engage an independent assessor and sign scope, independence/conflict declaration, rules of engagement and exact candidate SHA/artifact scope.
- [ ] Complete independent application, protocol, tenant-isolation, cryptography, supply-chain, infrastructure and deployment security testing.
- [ ] Complete authorized dynamic testing/penetration testing in isolated staging with synthetic identities.
- [ ] Close all Critical and High findings; formally record authorized acceptance, mitigation and expiry for any residual Moderate findings.
- [ ] Complete the data-flow/retention register and jurisdiction-by-jurisdiction controller/processor, lawful-basis, DPIA/TIA and international-transfer review as applicable.
- [ ] Execute required customer/provider agreements, DPAs and subprocessor approvals; confirm retention, deletion, breach notification and support-access terms.
- [ ] Obtain written security and privacy/legal acceptance for the exact service scope, customer, provider and jurisdiction.

**Exit evidence:** signed independent report and retests; no unresolved Critical/High findings; completed legal/privacy records and executed required agreements. Templates or internal tests do not satisfy this gate.

### Gate 5 — Operational acceptance

- [ ] Name service owner, deputy, infrastructure owner, security contact, privacy/legal contact and customer/provider escalation owners.
- [ ] Approve service SLOs, alert thresholds, paging, escalation and support coverage.
- [ ] Approve customer-specific RTO/RPO and complete backup/restore and revocation-recovery exercises.
- [ ] Exercise incident response for provider compromise/outage, signing-key compromise, token/revocation failure, tenant-isolation failure and sensitive-data leakage.
- [ ] Approve release/change, canary, stop conditions, rollback and customer communications.
- [ ] Confirm monitoring is useful while remaining within the approved privacy/no-persistence policy.

**Exit evidence:** named accountable owners, tested alerts and runbooks, accepted recovery evidence and signed operational readiness.

### Gate 6 — Controlled launch

- [ ] Complete isolated pre-production smoke tests against the exact immutable release artifact and configuration.
- [ ] Obtain explicit written authorization to deploy the Identity Core service to the named production environment.
- [ ] Deploy without weakening the production startup guard or no-persistence controls.
- [ ] Verify health, dependency readiness, origin protection, monitoring and disabled-route behavior.
- [ ] Obtain separate explicit authorization before enabling any customer/provider, country, product or verification route.
- [ ] Start with the specifically approved customer/cohort and rollout limits; monitor agreed SLOs and stop conditions.
- [ ] Record deployed SHA, artifact digest, configuration revision, approvals, operator, timestamps and results.

**Exit evidence:** approved production deployment record and, only where separately authorized, an activation record for each customer/provider/route. A successful deployment is not by itself permission to process live identity evidence.

## Work order and stop rules

1. Close Gate 1 and establish the exact candidate.
2. Complete Gate 2 using the first real non-production customer integrations.
3. Complete Gate 3 against the actual isolated deployment.
4. Complete Gates 4 and 5 with independent and accountable owners.
5. Execute Gate 6 only after the previous gates are evidenced and the required written authorizations exist.

Do not add unrelated product features, broaden the architecture, build a Metadusk credential database, add paid infrastructure, or activate a provider merely to make progress appear faster. Add code only when a demonstrated launch blocker requires it. Keep every gate marked **blocked** until its evidence exists; never infer completion from a template, synthetic fixture, green CI run or documentation update.

## Current verified blockers at roadmap creation

- The release candidate PR is open and unmerged; its current-head independent approval and integration into main remain outstanding.
- The independent production assessment is recorded as **NOT STARTED** in the repository evidence pack.
- Neither the delegated customer identity provider nor the customer-database authentication adapter has been qualified against an actual customer-owned non-production implementation. The customer metadata/OAuth state store, signing provider and distributed rate limiter also remain unqualified.
- The live Cloudflare Identity Worker currently has no service bindings or secrets; it is not connected to a qualified backend.
- The AWS Stockholm inventory checked for this project showed no dedicated Metadusk Identity backend or signing-key integration. Existing TradeMate resources are not to be reused.
- Privacy/legal acceptance, operational ownership, recovery exercises and production authorization are not evidenced as complete.

This is the close-out roadmap. New roadmap items should be admitted only if they directly close one of these launch gates or remediate a release-blocking defect.
