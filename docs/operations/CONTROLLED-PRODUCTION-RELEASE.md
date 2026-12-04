# Controlled production release and rollout

**Status: owner-authorized, technically gated release procedure. Production deployment, route activation, provider credential use and production tests have not occurred; execute only after all technical entry criteria are satisfied.**

## Release authority

A production release requires a separate explicit written authorization from the authorized product owner and the designated security, privacy/legal, operations and customer/controller owners. Completion of the 12-batch roadmap, CI, an independent assessment recommendation or a draft PR does not itself authorize production deployment.

The current Identity Core production startup guard and MTS no-persistence verification route gate must remain in place until every approval is recorded for the exact release SHA, artifact digest, configuration revision, customer, provider, jurisdiction and intended processing purpose.

## Entry gates

Do not schedule or begin a production deployment unless all are true:
- [ ] Batches 01–10 accepted and merged into a single reviewed main-branch candidate.
- [ ] Exact main SHA, immutable build artifact, SBOM and provenance recorded.
- [ ] Exact-head CI and required security checks green; ruleset and independent approval current.
- [ ] Batch 11 independent assessment signed with no unresolved Critical/High findings; Moderate residual risks accepted by authorized owners.
- [ ] Customer identity, metadata, signing-key and rate-limiter providers qualified in isolated synthetic tenants.
- [ ] Production KMS/HSM custody, IAM, rotation, backup, revocation and compromise response approved.
- [ ] Privacy/legal jurisdiction record, DPIA/TIA where required, DPA/subprocessor and data-flow/retention register signed.
- [ ] Deployed no-persistence evidence covers cloud, host, edge, proxy, logs, traces, crash dumps, swap, backups and provider systems.
- [ ] Dedicated infrastructure, origin restrictions, WAF/DDoS, egress, secrets, monitoring and alerting independently qualified.
- [ ] Customer RTO/RPO, backup/restore, revocation recovery and incident-response exercises accepted.
- [ ] On-call owners, paging contacts, escalation, SLOs and rollback authority assigned.
- [ ] Release plan, maintenance window, canary scope, stop conditions and rollback plan signed.
- [ ] Separate explicit production deployment and route-activation authorization recorded.

## Phase 0 — change freeze and release candidate

1. Freeze code/configuration and identify the exact main SHA and artifact digest.
2. Confirm no unreviewed changes, unpinned dependencies, secret-scanner findings or stale approvals.
3. Generate and archive the SBOM, provenance, build logs and test evidence.
4. Record exact provider/adapter versions, country/product routes, issuer/audience, KMS key IDs, cloud region and config revision.
5. Confirm production remains disabled before deployment. Do not weaken the production startup guard as part of generic release preparation.

## Phase 1 — isolated pre-production qualification

1. Deploy the immutable artifact to a dedicated isolated environment that mirrors approved production topology.
2. Verify host, container, systemd, reverse proxy, Cloudflare/AWS edge, firewall, IAM, secrets and egress configuration.
3. Run health/readiness checks and synthetic identity/provider/signing conformance only.
4. Verify route-disabled behavior and HTTP 503 release-block response before any route activation.
5. Exercise key rotation overlap, revocation, recovery, rollback and graceful shutdown.
6. Inspect actual logs, traces, metrics, crash dumps, swap and backups for prohibited content.
7. Obtain written acceptance of the exact artifact/configuration before considering production.

## Phase 2 — production deployment (requires separate authorization)

1. Confirm all entry-gate approvals remain current and no source/configuration drift occurred.
2. Deploy the immutable artifact to the approved production environment through the approved change system.
3. Keep the verification route disabled and do not enable provider credentials or country/product routes until the separate activation authorization is verified.
4. Verify service health, dependency readiness, disabled route behavior, WAF/origin restrictions, alert delivery and telemetry allowlist.
5. Complete the approved identity-core smoke tests using synthetic test identities only.
6. Record deployed SHA, artifact digest, config revision, operators, approvals, timestamps and results.

## Phase 3 — separately approved route activation

Route activation is a separate change, not an automatic consequence of deployment:
- [ ] Exact provider, country, product and evidence type approved.
- [ ] Consent and lawful basis approved for the exact purpose.
- [ ] Provider DPA, retention/deletion, subprocessor and transfer controls accepted.
- [ ] Provider route and egress allowlist reviewed.
- [ ] Production credentials provisioned by authorized owner through approved secrets manager.
- [ ] Production no-persistence and telemetry controls independently verified.
- [ ] Activation decision signed by product, customer/controller, privacy/legal, security and operations owners.
- [ ] Explicit activation authorization recorded against exact artifact/configuration.

If any item is missing, keep the route disabled.

## Canary and rollout controls

Use an approved canary cohort only after activation authorization. Define the cohort and traffic percentage in the change record; do not infer an appropriate percentage without service capacity and risk analysis. Increase traffic in reviewed steps only after each observation window meets approved SLO/error/latency/security thresholds. Never use real identity documents as synthetic smoke-test material.

## Stop conditions

Immediately stop rollout and disable the affected route if:
- Sensitive evidence or credentials appear in logs, traces, crash reports, caches, backups or unauthorized storage.
- A provider, issuer, KMS/HSM, rate limiter or revocation authority is unavailable or unhealthy.
- Authorization, tenant isolation, signature validation, consent or revocation behavior differs from the approved contract.
- Error/latency/security thresholds breach the approved change plan.
- A country/product/provider route is active without its exact approval.
- The deployed artifact/configuration differs from the approved SHA/digest/revision.
- Incident commander, security or privacy/legal owner invokes a stop.

## Rollback

Rollback the application artifact/configuration to the last approved immutable release only if doing so does not roll back security state. Never restore an older identity/metadata snapshot over newer account status, session revocations, consent revocations, redeemed authorization codes, application/service-identity revocations or token-revocation tombstones. Never restore a compromised signing key or re-use a revoked key ID. If state consistency is uncertain, keep authentication/token issuance and verification routes disabled until reconciliation is complete.

## Evidence and closure

Retain the change record, approvals, exact SHA/artifact/SBOM, config revision, deployment logs, smoke results, monitoring snapshots, incident/rollback decisions and post-release review. Do not retain identity evidence, credentials, raw provider responses or prohibited personal data in the release evidence pack.

**Current disposition: production release authorization granted by project owner on 2026-12-04; execution remains blocked pending technical entry criteria and exact-artifact/configuration qualification.**

## Project-owner authorization update — 2026-12-04

The project owner has explicitly granted production release authorization and confirmed the retention, independent-review and provider-approval decisions. The owner-approval decision is therefore granted; the release procedure remains controlled by the technical entry criteria in this document. Authorization does not certify that the current PR head is the final approved production artifact, nor does it waive independent evidence attachment, exact-SHA review, infrastructure qualification, security controls, rollback/recovery tests, privacy/data-flow scope, or separate route/customer/provider configuration checks.

Do not interpret the retention approval as permission to add MTS-owned persistence: the approved MTS boundary remains stateless and no-persistence. Do not activate production provider credentials or country/product routes until the exact processing scope and technical activation controls are verified. The current release state is **owner-authorized, technically gated**; it is not evidence that deployment or activation has occurred.

