# Security incident response — Metadusk Identity and MCS Security

**Status:** operational template for review and adoption. It does not establish an on-call rota, contractual SLA, regulatory notification deadline or production authority.

## Scope and safety principles

Use this runbook for suspected or confirmed compromise, unauthorized access, provider/KMS/HSM failure, token or credential exposure, unexpected persistence of identity evidence, signing-key compromise, revocation-state loss, supply-chain compromise or security-control bypass.

1. Protect people and affected customers first; keep verification disabled if the incident could affect evidence confidentiality, authenticity or authorization.
2. Preserve the strict no-persistence boundary. Do not copy identity evidence, biometrics, national identifiers, bearer tokens, passwords, recovery codes or provider secrets into tickets, chat, email, screenshots or incident logs.
3. Record only the minimum security metadata needed for investigation: timestamps, affected service/version, request IDs where safe, control-plane changes, key identifiers, provider status and decision records.
4. Do not run destructive, intrusive or production tests without explicit written authorization.
5. Security, privacy/legal and the affected customer/system owner decide notification, evidence preservation and service restoration.

## Roles to assign before production

- Incident commander: owns severity, coordination, decisions and timeline.
- Security lead: coordinates containment, investigation, credential/key response and remediation.
- Identity/platform owner: controls service configuration, identity lifecycle, sessions, OAuth/OIDC and metadata-store integrations.
- Privacy/legal owner: assesses data categories, jurisdictions, contractual duties and notification requirements.
- Customer/provider owner: coordinates customer identity systems, KMS/HSM, metadata stores, rate limiters and external integrations.
- Communications owner: approves internal, customer, provider, regulator and public statements.

Names, deputies, escalation channels, provider contacts and contractual response targets must be approved and maintained outside this repository before production.

## Severity classification

| Severity | Example | Initial posture |
|---|---|---|
| SEV-1 Critical | Confirmed sensitive evidence exposure/persistence, signing-key compromise, broad unauthorized identity access, production verification enabled outside approval | Disable affected routes; isolate systems; invoke executive/security/privacy escalation |
| SEV-2 High | Suspected credential compromise, material revocation-state loss, provider breach affecting customers, bypass of a core authorization control | Restrict affected integration; suspend risky operations; investigate urgently |
| SEV-3 Moderate | Isolated service compromise without evidence exposure, repeated security-control failures, limited availability/security degradation | Apply scoped containment and tracked remediation |
| SEV-4 Low | Non-exploitable finding, policy drift or low-impact weakness | Track, prioritize and remediate through change control |

Severity may be raised as facts emerge. Contractual and statutory notification timelines are determined by the approved incident plan and legal review, not by this template.

## Response procedure

### 1. Detect, declare and scope

- Record when and how the issue was detected, the affected environment, service version/commit, suspected time window and reporter.
- Identify affected identity provider, metadata store, tenant, application, signing authority, region, adapter and route without copying sensitive payloads.
- Assign an incident commander and severity. Open a restricted incident record with access limited to responders.
- Establish whether the issue is in source code, dependency/supply chain, runtime, host, network, provider, KMS/HSM, customer system or operational process.

### 2. Contain

- Keep the verification route disabled. If it was enabled, disable it through the approved control plane and confirm HTTP 503 before further investigation.
- Stop affected workers/listeners or isolate the affected host/container; block unnecessary egress and preserve approved health/management access.
- Disable the affected provider adapter or route; do not redirect evidence to an unapproved provider.
- For suspected account/session compromise, suspend affected identities and revoke their sessions through the customer identity authority.
- For application/service-identity compromise, revoke credentials and active grants through the authoritative customer metadata store.
- For signing-key compromise, stop issuance, revoke/withdraw the affected key through the KMS/HSM and issuer control plane, publish replacement public-key metadata and account for verifier/JWKS cache lifetimes.
- For lost or rolled-back revocation state, keep authentication/token acceptance disabled until state is reconciled or affected sessions/tokens are invalidated under an approved recovery plan.
- Do not rotate unrelated keys or delete customer data without the responsible owner and incident commander approving the action.

### 3. Preserve investigation evidence safely

- Preserve relevant immutable security events, source commit IDs, deployment manifests, dependency/SBOM artifacts, access-control changes, KMS/HSM audit metadata and system timestamps.
- Do not export identity evidence, biometrics, raw provider responses, access tokens, secrets or full request/response bodies.
- If prohibited sensitive content may have been persisted in logs, traces, crash reports, caches or temporary storage, stop further collection, restrict access, identify all copies and involve privacy/legal before purge or preservation decisions.
- Record chain of custody for any approved forensic artifact. Encrypt it, restrict access and set an approved deletion date.

### 4. Investigate and eradicate

- Determine initial access, affected identities/tenants, persistence paths, privilege escalation, data categories, provider/subprocessor exposure and whether revocation or key material was affected.
- Review Gitleaks/SBOM/dependency changes, CI provenance, GitHub permissions/ruleset changes, deployment artifacts, host/runtime configuration and provider access logs.
- Remove malicious code/configuration, rotate exposed credentials, rebuild from a reviewed commit and verified dependencies, and re-qualify the runtime.
- Verify no unauthorized database, object-store, filesystem, cache, queue, log, trace, analytics or backup persistence occurred.
- Do not claim data deletion or containment until the relevant system owner/provider supplies verifiable evidence.

### 5. Notify and coordinate

- Privacy/legal determines whether customer, provider, data-subject, regulator or law-enforcement notification is required and by when.
- The communications owner approves all messages. State confirmed facts, affected scope, actions taken, customer actions and next update time.
- Notify providers through their verified security channels and request incident scope, affected systems, retention/deletion status, containment and written findings.
- Do not disclose exploit details, personal data, secrets or unsupported impact estimates in public channels.

### 6. Recover safely

- Restore only from reviewed artifacts and customer-approved recovery points.
- Reconcile identity status, session revocations, application/service-identity status, OAuth consent, authorization-code redemption, issued-token records and revocation tombstones.
- Confirm KMS/HSM key identity, custody, policy, audit trail and public-key publication; never recreate a key under an old identifier.
- Re-run customer provider conformance, signing-key conformance, readiness checks, negative authorization tests and no-persistence checks using synthetic identities and non-production keys where possible.
- Obtain explicit security, privacy/legal, operations and customer-owner approval before restoring any affected route. Production verification remains disabled until a separately approved release change.

### 7. Close and learn

- Produce a timeline, impact assessment, root cause, affected systems/tenants, containment evidence, notification decisions and recovery approval.
- Track corrective actions with owners, due dates, tests and independent verification.
- Review whether the incident exposed gaps in threat models, provider contracts, key rotation, revocation recovery, telemetry, CI governance, training or operational access.
- Update this runbook and exercise the revised process.

## Required exercises before production

- Tabletop: compromised customer identity provider credentials.
- Tabletop: signing-key compromise and JWKS cache/overlap handling.
- Tabletop: backup restore that predates a consent or token revocation.
- Exercise: provider outage and fail-closed route behavior.
- Exercise: accidental evidence persistence in logs/traces and safe containment.
- Exercise: supply-chain compromise of a dependency or CI action.

Record participants, decisions, elapsed times, notification decisions, gaps and retest evidence. Use synthetic data and non-production keys.

## Production readiness boundary

This runbook is not evidence that an incident response team, on-call rota, notification process, provider contact list or recovery capability is operational. Those must be assigned, approved and exercised before production release.