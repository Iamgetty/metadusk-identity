# Production operations and monitoring requirements

**Status:** qualification checklist, not a production operations approval. No SLO, on-call rota, alert threshold or provider SLA is established by this template.

## Ownership and service boundaries

Before production, name the accountable owner and deputy for:

- Metadusk Identity control plane and release approval.
- Metadusk Trust Services (MTS) verification runtime and route activation.
- Customer identity provider and credential/session authority.
- Customer metadata/OAuth state store and revocation authority.
- Customer KMS/HSM and signing-key lifecycle.
- Customer distributed rate limiter or approved edge/gateway policy.
- Evidence parser and verification engines.
- Network/host/container operations, monitoring, incident response and privacy/legal escalation.

Metadusk Identity does not operate or back up customer identity/metadata systems. Metadusk Trust Services (MTS) owns its verification API contract, policy and execution boundary, but no external provider or production route is approved by this document.

## Health semantics

- `GET /health/live`: process and HTTP listener are responding; this is not proof that dependencies or verification are ready.
- `GET /health/ready`: configured dependencies/catalogue are responding according to the service's readiness contract.
- `GET /health/verification-ready`: whether an approved verification runtime/route is ready. It must remain unavailable under the production no-persistence gate.
- A health check returning HTTP 200 must never be interpreted as approval to accept verification traffic.

Health endpoints must not expose provider exception text, database hosts, tenant identifiers, key IDs, credentials, tokens or evidence.

## Approved operational telemetry

Only collect the minimum operational signals needed to protect availability and security:

- Request counts and status-code classes, without URL paths, query strings, request bodies or identity claims.
- Latency distributions, timeout counts, process restarts and resource saturation.
- Readiness state by dependency class, without provider payloads or exception messages.
- Aggregate rate-limit and concurrency-limit rejections, without tenant identifiers.
- Signing operation success/failure counts and key-lifecycle event codes, without key material, tokens or private-key references.
- Deployment version/commit, dependency/SBOM artifact identifiers and configuration revision identifiers.
- Security-control events such as disabled-route attempts and failed release-gate checks, without request content.

Never collect identity evidence, biometric data, national identifiers, consent text, credentials, authorization headers, session tokens, recovery codes, raw provider responses, full URLs, IP addresses or unbounded exception strings in logs, traces, metrics, analytics, crash dumps or support tooling unless a separately approved legal/privacy decision explicitly changes the policy. The current product policy does not authorize such collection.

## Alerts and response ownership

Before production, define service-specific SLOs and alert thresholds with the responsible customer and operations owners. At minimum, define alerting and escalation for:

- Process unavailable or restart loops.
- Readiness failure or dependency timeout.
- Provider/KMS/HSM health failure and signing error spikes.
- Token validation, revocation or metadata-store errors.
- Rate-limit/concurrency saturation and abnormal rejection rates.
- HTTP 5xx/502/503 rates and latency degradation.
- Backup age, replication lag, restore failure and revocation-ledger lag for customer-owned systems.
- Unexpected production verification route activation or violation of the no-persistence policy.
- Secret-scanner, dependency-audit, SBOM, build-provenance or required-CI failure.

Thresholds, paging hours, on-call contacts, escalation deadlines and customer notification targets must be approved and tested; do not infer them from CI defaults.

## Change and release operations

- Deploy only reviewed immutable source/release artifacts with verified lockfiles, SBOM and provenance.
- Require the active repository ruleset, current independent approval and all required aggregate CI checks.
- Keep provider credentials and signing-key access in an approved secrets manager/KMS/HSM with least privilege and audit logging.
- Require a documented change record and explicit approval for issuer, provider, country, product, key, network-egress or route configuration changes.
- Verify the production-disabled response and no-persistence controls before and after every release.
- Maintain a rollback plan that does not roll back revocation state, identity lifecycle or key compromise decisions.
- Do not perform live customer-provider or production tests without separate written authorization.

## Recovery and incident handling

Use [Customer-owned identity disaster recovery](../identity/CUSTOMER-DISASTER-RECOVERY.md) for customer database, revocation and KMS/HSM recovery. Use [Security incident response](../security/INCIDENT-RESPONSE.md) for compromise, evidence persistence, provider incidents and key/token response.

Recovery must remain fail-closed if revocation state may be stale. A successful process restart, database restore or readiness check does not prove that revoked identities, sessions, consent, applications or tokens remain invalid.

## Production acceptance evidence

Before release, retain approved evidence for ownership/on-call, SLOs/alerts, no-sensitive-telemetry review, customer/provider health and recovery exercises, signing-key operations, network isolation, backup/restore, incident response, independent security testing and explicit release approval. Until then, production verification remains disabled.