# Production assurance — independent assessor brief

**Status:** procurement and scoping brief; no assessor appointed and no production approval granted.  
**Applies to:** Metadusk Identity (DII) and Metadusk Trust Services (MTS).  
**Assessment environment:** the existing production `metadusk-identity` Cloudflare Worker and its existing DII/MTS bindings/secrets are the deployed operating context. No staging environment is to be created or used. All assessment activity against production is read-only and non-invasive unless a separate, explicit authorization is issued.  
**Commercial status:** request capability, availability and a proposal only. No purchase order, paid engagement, vendor account, production access or infrastructure change is authorized.

## 1. Engagement objective

Obtain an independent, technically deep assessment of the exact DII/MTS release candidates and their deployment boundaries. The engagement must produce evidence suitable for a formal production-risk decision, not merely a generic vulnerability scan or compliance certificate.

The assessor must be independent of the implementation team and disclose conflicts, prior consulting work, subcontractors and any financial or commercial relationships that could impair independence.

## 2. System boundary to assess

### DII
- Authentication and delegated customer identity/account-security providers.
- Session verification, expiry, revocation, MFA, recovery and account lifecycle.
- OAuth 2.0/OIDC authorization, state, PKCE, nonce, code replay and token revocation.
- Tenant isolation, application/organisation/service identity and federation trust/allow-lists.
- Authorization boundaries, abuse controls, rate limiting and fail-closed dependency behavior.
- Ed25519 signing-provider interface, public-key/JWKS publication, rotation and revocation; private keys remain in customer-selected KMS/HSM/remote signer.
- Provider adapters, customer-owned metadata/OAuth state, database access controls and no-fallback behavior.

### MTS
- API/orchestration and authorization boundaries.
- Country/provider routing and eligibility gates.
- Parser/decoder process isolation, input validation, resource exhaustion and unsafe file handling.
- Shared backend isolation from DII routes and service identities.
- No-persistence guarantees: no identity records, credentials, sessions, MFA secrets, evidence or verification results retained.
- Production verification remains disabled (HTTP 503) unless separately authorized; test that disabled state cannot be bypassed.

### Shared infrastructure and delivery chain
- AWS IAM, network boundaries, secrets handling, host/container hardening, image provenance and patching.
- Cloudflare routing, origin protection, WAF/DDoS controls and access policy.
- CI/CD permissions, third-party actions, dependency and secret scanning, SBOM and artifact provenance.
- Logs, traces, metrics, crash dumps, support access, backup/restore and incident-response procedures.

## 2A. Repository implementation inventory — source-level only

The following implementation assets are present on the current main branch (`33bcd72bed099d3b283d216f241a3b548ad14b08`). Their presence is not proof that a live provider is configured, healthy, contractually approved or qualified.

| Boundary | Repository evidence | Assurance status |
|---|---|---|
| TradeMate customer authentication | `apps/identity-core/adapters/trademate-customer-database-auth.mjs` | Adapter exists; actual deployed connection, role grants, migration state and owner approval are not established by source inspection. |
| Customer metadata/OAuth state | `trademate-postgres-metadata-store.mjs` and TradeMate adapter/configuration references | PostgreSQL implementation exists; live authority and tenant/replay guarantees require evidence from the configured deployment. |
| Distributed account-security rate limit | `trademate-postgres-rate-limiter.mjs` and conformance runner | PostgreSQL adapter and test runner exist; do not assume it is the currently configured production authority. |
| Ed25519 signing | `aws-kms-signing-provider.mjs`, `cloudflare-remote-signing-provider.mjs`, and remote-signing qualification script | AWS KMS and remote signer integrations exist in code. The active production signer, key identifier, algorithm, custody and IAM trust must be verified from redacted read-only evidence. |
| Email/security delivery | `cloudflare-email-delivery-provider.mjs` and production email provider interface | Provider implementation exists; configured account, sender identity and delivery controls remain to be evidenced. |
| MTS verification | `apps/verification/src` provider runtime, Smile ID adapter and country-coverage registry | Provider adapters/catalogue exist; production verification remains deliberately disabled under the no-persistence policy (HTTP 503). No live verification is authorized. |
| Shared Cloudflare edge | `apps/identity-core/src/cloudflare-worker.mjs` | Source routes DII and `/mts` through separate service bindings, strips browser cookies from MTS requests and applies no-store/security headers. This is source evidence, not live Worker configuration proof. |

The production inventory must record only non-secret identifiers and states: Worker name/version, route/binding names, backend service identifiers, AWS account/region, IAM role ARN, KMS key ARN/algorithm/state, provider names, adapter contract versions, deployment commit/image digests and relevant control settings. Never retrieve or record secret values.
## 2B. Read-only production control-plane inventory — 9 December 2026

These observations were collected through read-only Cloudflare and AWS APIs. No secret values, customer records, signing operations, health probes, configuration changes or deployments were performed.

### Cloudflare

| Resource | Observed state | Assurance implication |
|---|---|---|
| Account security | Account-level `enforce_twofactor` is `false`. | MFA enforcement is not required at the Cloudflare account setting level. Record as a control gap; an authorized account owner should decide and apply the appropriate MFA policy. No setting was changed. |
| `metadusk-identity` | Version 18 is deployed at 100%. It has `DII_BACKEND` and `MTS_BACKEND` VPC service bindings. Its own secret-binding list is empty. Workers.dev is enabled; no custom Worker domain was returned by the domains API. | The edge gateway is deployed, but it deliberately routes to non-production origins: both VPC services use the `metadusk-identity-vpc` tunnel on the AWS `metadusk-mts-nonprod` EC2 host tagged `Environment=non-production`. Repository deployment docs identify the DII Compose runtime as `NODE_ENV=staging` and the MTS qualification runtime as using Smile ID sandbox. This is a production-readiness blocker, not evidence of a healthy production backend. |
| `metadusk-dii-signer` | Version 2 is deployed at 100%. Secret-text bindings exist for `IDENTITY_SIGNING_PUBLIC_KEYS_JSON`, `MDI_SIGNER_SHARED_SECRET` and `MDI_SIGNING_KEYS_JSON`. | The Worker source imports an Ed25519 private JWK from `MDI_SIGNING_KEYS_JSON` into WebCrypto for signing. This is Cloudflare Worker-secret custody, not AWS KMS/HSM custody. Review this explicit trust boundary and recovery/rotation controls independently. Secret values were not read. |
| `metadusk-dii-email-relay` | Version 15 is the latest deployment at 100%; version 16 is uploaded but not deployed. Secret-text bindings exist for Cloudflare Access client credentials and `RESEND_API_KEY`. | Confirm whether version 16 is intentionally pending and whether the deployed relay version matches the approved release. No deployment was performed. Secret values were not read. |

The gateway's deployed source annotation references commit `df2bce48355608dcc2023cf1ef8d82f3e492a4fd`. Main is two commits ahead; the GitHub comparison shows those two commits do not modify `apps/identity-core/src/cloudflare-worker.mjs`. This establishes source-file continuity, not live backend correctness.

The two VPC services were resolved through the Cloudflare Connectivity Directory API:
- `DII_BACKEND` → `metadusk-dii-identity-api`, HTTP port 8788, private target `172.22.0.10`.
- `MTS_BACKEND` → `metadusk-mts-verification-api`, HTTP port 8080, private target `172.21.0.5`.
- Both use tunnel `metadusk-identity-vpc`. Its only listed connector has an origin IP matching the public IP of AWS EC2 instance `metadusk-mts-nonprod` (`Environment=non-production`). The tunnel is reported healthy with four Cloudflare connections.

This maps both gateway backends to the non-production tunnel host. The service target IPs are private addresses behind that connector; no production DII or MTS backend host was found in the AWS EC2/SSM inventory. The repository's `apps/identity-core/deploy/docker-compose.metadusk.yml` sets the DII runtime to `NODE_ENV=staging`; `apps/verification/deploy/docker-compose.parser-sidecar.yml` configures the MTS qualification API with `SMILE_ID_ENVIRONMENT=sandbox`; and `apps/identity-core/deploy/CLOUDFLARE-EDGE-GATEWAY.md` explicitly describes the connector as running on the Metadusk non-production host. Therefore, this is the documented current qualification topology, not proof of an accidental routing change. It still cannot satisfy production acceptance. Do not infer production readiness from the gateway's 100% deployment or the tunnel's healthy status.

### AWS — `eu-north-1`

| Resource | Observed state | Assurance implication |
|---|---|---|
| EC2 | The running instances returned are `trademate-staging-backend` and `metadusk-mts-nonprod`. No DII production EC2 instance appeared in the EC2 inventory. | The inventory does not establish a production DII compute host. The Worker VPC service targets must be identified before claiming the backends are production-qualified. |
| RDS | `trademate-db` is available PostgreSQL 18.1, private and encrypted, with deletion protection enabled, one-day backup retention and Multi-AZ disabled. | Its repository and AWS metadata identify it as TradeMate staging, not a production DII database. It must not be represented as a production-qualified provider. |
| KMS | Two enabled Ed25519 `SIGN_VERIFY` keys are described as TradeMate non-production signing keys. A separate DII non-production Ed25519 key is pending deletion. The remaining keys are symmetric encryption keys. | No production DII Ed25519 KMS key was identified. Do not describe the non-production keys as production custody. Confirm pending-deletion ownership and retention policy through the authorized key owner; no key action was taken. |
| Secrets Manager | A production Smile ID secret name is present, alongside sandbox and staging secret names. Only metadata was listed; no secret values were retrieved. | Existence of a production secret does not mean the MTS route is enabled or that the provider is qualified. MTS production verification remains disabled (HTTP 503). |
| IAM | The DII TradeMate signer and customer-secret-reader roles returned are explicitly described as non-production/staging roles. | No production DII KMS workload role was established by this inventory. Review role trust and least-privilege policies before any production acceptance decision. |
| Production VPC foundation | `metadusk-mts-production-vpc` exists in `eu-north-1` with two private subnets across `eu-north-1a` and `eu-north-1b`, no public IPv4 mapping, an egress-only IPv6 gateway and a deny-by-default security group allowing only Cloudflare Tunnel IPv6 egress on TCP/UDP 7844. No EC2 compute, NAT gateway or VPC endpoints were found in that VPC. | This is a network-only, zero-hourly-cost foundation, not a running production backend. The approved SSM/image/secret egress path and compute budget remain unresolved. |

### Current blockers from this inventory

1. **P0 — production backend gap:** the deployed gateway currently fronts a DII staging runtime and an MTS qualification runtime using sandbox provider configuration on the non-production host. Define and approve the intended production backend topology, provider custody and operating model before any production assurance can pass. The existing MTS production VPC foundation has no compute; no new staging environment should be created. Do not repoint the live Worker as part of this assessment.
2. Confirm whether the deployed DII signing model intentionally uses an Ed25519 private JWK in a Cloudflare Worker secret or whether a production KMS/HSM-backed signer is the required target. Current AWS KMS inventory shows only non-production Ed25519 keys.
3. Resolve the account-level Cloudflare MFA enforcement gap through the authorized account owner.
4. Reconcile the email relay's deployed version 15 with uploaded version 16 and the approved source revision; do not deploy it as part of this review.
5. The existing production VPC is network-only: no compute, NAT or VPC endpoints. Define a production host/compute and controlled SSM/image/secret access path, with explicit cost approval, before deployment. Do not create a staging environment or reuse the non-production host for production.

These findings do not authorize any production changes, secret access, key rotation/deletion, active testing, deployment, provider activation, paid procurement or staging creation.
## 3. Required methods and deliverables

The assessor proposal must explicitly include:
1. Architecture and threat-model review, including trust boundaries and attacker-controlled inputs.
2. Manual source-code review of security-critical paths and provider adapters.
3. Authenticated and unauthenticated API testing, business-logic testing and tenant-isolation attacks.
4. OAuth/OIDC protocol abuse, session/recovery/MFA attacks, replay and confused-deputy testing.
5. Cryptographic implementation and key-management boundary review by a qualified cryptography specialist.
6. MTS parser fuzzing, malformed-input testing, resource-exhaustion testing and sandbox-escape review where applicable.
7. AWS and Cloudflare configuration review with read-only, least-privilege access; do not retrieve, display or export secret values.
8. CI/CD and software-supply-chain review, including dependency provenance and build reproducibility.
9. No active DAST, exploitation, load testing or state-changing probes against the production Worker. The assessor may perform manual source review and read-only control-plane/configuration review. Any active test requires a separately named and explicitly authorized target and test window; no staging target is assumed or created.
10. Severity-rated findings with reproducible evidence, impact, exploitability, affected component, remediation and retest status.
11. Executive report and technical report, evidence register, risk-ranked remediation roadmap and live readout.
12. Independent retest of all Critical/High findings and written closure or residual-risk statement.

Reports must identify exact Git commit SHAs, image digests, SBOM identifiers, deployment/configuration revisions, test dates, scope exclusions and assessor personnel. Findings must not include real personal data or secrets.

## 4. Candidate assessor shortlist — initial desk research

This is a shortlist for requesting proposals, not an endorsement or a claim that any firm is already contracted, available, conflict-free or qualified for this exact scope. Validate the proposed named team, references, independence and current accreditations before selection.

| Candidate | Evidence observed in public sources | Potential fit | Questions to resolve |
|---|---|---|---|
| NCC Group | Publishes application penetration testing, source-code/SDL review, cloud security assessment, cryptographic services and blockchain testing capabilities. NCSC lists NCC Group as an assured CHECK penetration-testing provider in the UK. | Strongest apparent single-prime candidate for broad DII/MTS + AWS/cloud + protocol assessment. | Can it staff OAuth/OIDC, identity lifecycle, tenant-isolation and Ed25519/KMS specialists for a source-led, read-only production-control review? Confirm legal entity, named personnel, independence, regions, scope, subcontractors and fees. |
| Trail of Bits | Publishes application/software assurance and specialist cryptographic design/code assessments; describes cryptanalysis, implementation review, fuzzing and actionable engineering deliverables. | Strong specialist option for DII protocol/cryptography/code review; may be paired with a cloud-focused assessor if necessary. | Confirm full-stack IAM/OIDC and AWS/Cloudflare coverage, read-only production-control review capability, staffing and whether it can own the complete engagement. |
| Bishop Fox | Publishes application penetration testing and cloud penetration testing; its cloud methodology includes IAM review, privilege-escalation paths and attack-path testing. | Strong option for adversarial application and AWS/cloud attack-path testing. | Confirm specialist cryptographic protocol/custody depth, OIDC/federation and MTS parser expertise; use a separate specialist if gaps remain. |
| KPMG Nigeria / PwC Nigeria / Accenture Nigeria | CREST's Nigeria penetration-testing provider directory lists these firms as in-country CREST providers. | Potential locally accessible procurement and governance option; may support local legal/procurement coordination. | Verify the exact contracting entity and current CREST scope directly; request named hands-on technical team and detailed evidence of identity protocol, cryptography and cloud exploitation experience. Do not assume a general audit team is suitable. |

### Initial recommendation

Request written proposals from **NCC Group**, **Trail of Bits**, and **Bishop Fox** in parallel. Ask each to price the same scope and identify any specialist subcontracting. Include one locally accessible CREST-listed provider (KPMG Nigeria or PwC Nigeria) as a comparison if local contracting, regulatory familiarity or procurement support is valuable.

Do not choose solely by brand, certification, lowest price or a generic ISO/SOC report. For this product, the named assessment team must demonstrate hands-on experience in identity protocols, multi-tenant authorization, cryptography/key custody, cloud attack paths and secure parser testing.

## 5. Independence and qualification checks

Before selection, obtain and verify:
- Legal entity, beneficial ownership where relevant, jurisdiction and contracting entity.
- Written independence/conflict declaration covering Metadusk, TradeMate, code authors, implementation vendors and relevant cloud/provider vendors.
- Current company accreditation and exact service scope; validate in the issuing body's directory.
- Named lead assessor and specialists, employment/contract status, relevant certifications and verifiable project references.
- At least two comparable references for identity/IAM, OAuth/OIDC, multi-tenant SaaS or cryptographic systems.
- Professional indemnity and cyber liability coverage, confidentiality and data-processing terms.
- Subprocessor/subcontractor list, data residency, retention, secure deletion and breach notification.
- Rules of engagement, test source IPs, rate limits, stop conditions, emergency contacts and written authorization.
- Deliverable samples (redacted), severity methodology, retest terms and report ownership/publication restrictions.
- Fixed scope, assumptions, exclusions, timeline, fees, expenses, taxes and change-control process.

Accreditation is supporting evidence, not proof that the assigned individuals are competent for this specific scope. Verify the actual named team.

## 6. Provider qualification — evidence required from the actual vendors

No production provider is deemed qualified merely because an adapter or conformance runner exists. Before testing, name the actual provider and accountable owner for each boundary.

| Provider boundary | Required evidence |
|---|---|
| Customer identity and account security | Exact contract version; documented tenant isolation; provider-side authentication/session/recovery/MFA controls; session revocation semantics; health and failure behavior; data ownership and deletion terms. Do not run conformance writes against production identities. |
| Customer metadata and OAuth/OIDC state | Contract/version review; tenant-scoped operations; atomic single-use codes/state; PKCE/nonce binding; replay and expiry semantics; consent cascade; revocation durability; restart and concurrency evidence from existing approved records. Do not create or mutate production state for assessment. |
| Distributed rate limiter | Identify the configured provider and prove atomic limits, fail-closed outage behavior, expiry and absence of process-local production fallback from source/configuration and existing evidence. No production threshold tests or mutation. |
| Ed25519 signing KMS/HSM/remote signer | Identify the configured signer and key reference without retrieving private material; verify non-exportability, public-key/JWK correctness, rotation overlap, retired-key rejection, emergency revocation, least privilege, audit logs and recovery evidence from approved configuration and existing records. No signing-key mutation or secret export. |
| Email/security delivery provider where used | Identify the configured provider and approved delivery boundary; review sender/domain controls, token confidentiality, anti-abuse controls, data location, retention and incident terms. Do not send test messages to real recipients. |
| MTS verification/parser providers | Identify configured providers and their current activation state; review allowed data fields, country/jurisdiction and subprocessor map, purpose limitation, retention/deletion, evidence minimization, assurance and breach terms. Do not submit identity evidence or trigger a live verification. |

For every provider, retain a redacted evidence pack: legal entity and service, contract/SLA/DPA, security assurance reports, subprocessor/data-location disclosures, incident history disclosures, configuration version, conformance report, owner sign-off and requalification triggers. Do not store vendor secrets or customer personal data in the repository.

## 7. Suggested execution sequence

1. Freeze candidate SHAs, image digests, SBOMs, workflow runs and the current production Worker/configuration revision using read-only records.
2. Send identical scope/RFI to shortlisted assessors; obtain conflict declarations and named-team CVs.
3. Select assessor only after technical, independence, legal and commercial review.
4. Agree written rules of engagement limited to source review and read-only production control-plane inspection. Do not grant production credentials or secret-value access.
5. Conduct the authorized source-led assessment and read-only deployment review. No production identities, customer evidence, credential values or private keys may be accessed.
6. Triage findings; remediate; request independent retesting.
7. Reconcile each actual configured provider against its adapter contract, vendor assurance documents and existing operational evidence. Mark any provider that cannot be evidenced without state-changing tests as NOT QUALIFIED; do not manufacture a pass.
8. Assemble production acceptance packet: signed assessment, retests, provider evidence, privacy/legal approvals, operational/recovery evidence and exact release provenance.
9. Keep production disabled until the named approvers sign the exact scoped release and separate activation authorizations.

## 8. Explicit exclusions and stop conditions

- No production deployment, provider activation, live verification or route enablement.
- No production customer data, credentials, keys or live KYC evidence.
- No active production scanning, exploitation, load testing, synthetic login, verification request, secret retrieval or configuration mutation.
- No paid engagement, purchase order, vendor account, new paid infrastructure or contract signature without explicit owner approval.
- No bypass of CI/release gates or startup guards.
- DII production startup remains gated. MTS production verification remains disabled with HTTP 503 under the current no-persistence policy.

## 9. Public references consulted

- NCC Group — [Penetration testing services](https://www.nccgroup.com/penetration-testing-services/) and [application security assessments](https://www.nccgroup.com/technical-assurance/application-security/application-penetration-testing-security-assessments/).
- Trail of Bits — [Services](https://trailofbits.com/services) and [cryptography assessments](https://trailofbits.com/services/cryptography/).
- Bishop Fox — [application penetration testing](https://bishopfox.com/services/penetration-testing-services/application-penetration-testing) and [cloud penetration testing](https://bishopfox.com/services/penetration-testing-services/cloud-penetration-testing).
- CREST — [Nigeria penetration-testing provider directory](https://cmage.crest-approved.org/countries/nigeria/reports/penetration_testing_providers.html) and [accreditation standards](https://www.crest-approved.org/membership/accreditation-standards/).

*Public capability statements and directory entries were reviewed on 9 December 2026. They must be reconfirmed directly with each provider before procurement. This brief intentionally does not authorize staging, active testing of production, production changes or access to secret values.*
