# Metadusk Identity — complete platform launch scope

**Decision (reconciled 2026-12-12):** Metadusk Identity remains a standalone, provider-neutral platform. TradeMate is the selected first DII customer for customer-specific integration and qualification under issue #182; this does not authorize production deployment, provider activation, MTS verification, or a general platform launch. DII and MTS retain separate release gates. Other products integrate only under their own approved customer and release scope.

This document is the release scope and evidence matrix. It deliberately distinguishes a product catalogue entry, an implemented code path, a qualified capability and a generally available service. Those are not interchangeable.

## 1. Product architecture

Metadusk Identity is the umbrella platform and developer-facing identity/security infrastructure. Its services are grouped into two independently governed product families:

1. **Identity Infrastructure (DII / IAM):** customer and workforce identity, authentication, authorization, organizations, teams, application/service identities, SSO/federation, lifecycle, policy and protocol services.
2. **Metadusk Trust Services (MTS):** identity/business verification and compliance products such as KYC, KYB, AML and screening. These are separate verification services, not authentication methods and not proof of a successful DII login.

Metadusk Authenticator remains a separate product. It is not a dependency that must be bundled into Metadusk Identity.

**MTS deployment and data boundary:** MTS is headless, stateless and database-free. It does not own or persist customer identity records, credentials, sessions, MFA secrets, verification evidence, biometric data, screening results, case histories or transaction payloads. MTS processes approved inputs transiently and returns outcomes through its API/callback contract. The customer’s identity or verification authority retains responsibility for durable records, audit history, case state, retention and deletion.

## 2. Identity Infrastructure — launch service inventory

| Service | Required launch capability | Current evidence / gap |
|---|---|---|
| Tenant and customer management | Tenant provisioning, tenant isolation, customer lifecycle, configuration and entitlements | Provider contracts and tenant context exist; production control-plane provisioning/entitlement enforcement must be completed and qualified. |
| Identity directory | Tenant-scoped identities, status, profile attributes, lifecycle and external subject mapping | Delegated customer-provider contract exists; complete production provider qualification required. |
| Authentication | Secure sign-in, customer-owned credential verification, session issuance/verification/revocation | Delegated and customer-database modes are represented in code/PR stack; real provider conformance and deployment qualification outstanding. |
| Password/account security | Password lifecycle, recovery, email verification, account recovery and secure change operations | Customer-owned account-security boundary exists; complete API coverage, delivery integration and customer conformance required. |
| MFA | TOTP and WebAuthn/passkey flows, challenge lifecycle, replay protection, recovery policy | MFA paths and TradeMate-specific adapter work exist in the draft stack; provider-neutral qualification and supported-factor matrix required. |
| Session management | Issue, inspect, expire, revoke, revoke-all, device/session listing and revocation consistency | Session provider contracts exist; durable customer-side behavior and multi-instance tests required. |
| Authorization / IAM | Roles, permissions, policy evaluation, organization-scoped grants and service-to-service authorization | Permission and federation contracts exist; full API surface, policy lifecycle, tests and admin operations need launch qualification. |
| Organizations and teams | Organizations, memberships, invitations, teams, roles and lifecycle | Metadata registry contract/provider work exists; complete tenant-isolation and invitation/admin workflows required. |
| Application registry | Public/confidential apps, redirect URI validation, credentials, scopes and lifecycle | Metadata store contract and SDK types exist; durable store conformance and customer control-plane UX required. |
| OAuth 2.0 / OIDC | Authorization code + PKCE, token, discovery, JWKS, userinfo, revocation and introspection as supported | Protocol implementation and SDK types exist; durable state, signing custody, issuer configuration and full conformance required. |
| SSO and federation | External IdP connections, trust configuration, token exchange/federated resources and lifecycle | Federation resource contracts exist; supported protocols/IdPs, admin workflows and end-to-end conformance must be defined and completed. |
| Service identities | Machine identities, credentials, rotation/revocation, scopes and resource access | Metadata contracts exist; complete credential lifecycle and authorization enforcement required. |
| Signing and key lifecycle | Durable Ed25519 signing, public JWKS, rotation, overlap, compromise response and recovery | Provider abstraction and remote signer implementation are in draft work; live key custody and rotation exercises remain release blockers. |
| Rate limiting / abuse controls | Distributed rate limits for authentication, MFA, recovery, token and management operations | Adapter work exists in draft stack; actual distributed provider must be qualified under concurrency and outage tests. |
| Audit and security events | Tenant-safe, privacy-minimised security audit events and customer export/access | Operational telemetry policy exists; complete audit event API, retention and customer visibility need qualification. |
| Developer APIs | Versioned REST APIs, OpenAPI, error model, idempotency, pagination and compatibility | API and SDK foundations exist; published versioned reference and compatibility process required. |
| SDKs | Supported server-side SDKs, typed models, secure token handling and examples | TypeScript SDK exists; publish/release, integration tests and support matrix required. |
| CLI | Login/configuration, tenant/app setup, product selection, environment checks and safe lifecycle commands | CLI and local catalogue selection exist; it does not yet provision remote entitlements or install/activate remote services. |
| Developer portal and dashboard | Customer registration, tenant/app management, credentials, members, audit visibility, docs and usage/entitlements | Not shipped in the current headless foundation. Must be designed and delivered or explicitly excluded from the first GA launch. |
| Operations and reliability | Readiness, monitoring, SLOs, alerting, incident response, backup/recovery, rollback and support ownership | Templates exist; named owners, tested exercises, thresholds and live deployment evidence are outstanding. |

## 3. Metadusk Trust Services (MTS) — complete product catalogue

The current CLI catalogue lists the following 13 products. All must remain visible in the product catalogue, but none may be described as generally available merely because it has a catalogue entry.

| Product | Required service capability | Current status in repository |
|---|---|---|
| KYC | Individual identity verification, document authenticity, identity matching and review | Catalogue entry; verification runtime release disabled; genuine engines/provider and jurisdiction qualification outstanding. |
| KYB | Legal entity and registration checks, representative authority, directors and beneficial owners | Catalogue entry; no qualified live registry/ownership coverage established. |
| AML | Risk and AML screening | Catalogue entry; rules/data sources, policies and operational qualification outstanding. |
| Sanctions Screening | Applicable sanctions-list screening and match review | Catalogue entry; list licensing/data source, matching and adjudication qualification outstanding. |
| PEP Screening | Politically exposed person screening and risk review | Catalogue entry; data source, matching, refresh and adjudication qualification outstanding. |
| Age Verification | Age threshold and age assurance | Catalogue entry; supported methods, country/legal rules and assurance qualification outstanding. |
| Address Verification | Residential/business address checks | Catalogue entry; data source and jurisdiction coverage outstanding. |
| Biometric Verification | Face match and liveness | Catalogue entry; genuine engine, presentation-attack testing and biometric privacy qualification outstanding. |
| Fraud Risk | Identity/application fraud signals | Catalogue entry; signal sources, model validation and decision governance outstanding. |
| Transaction Monitoring | Transaction risk monitoring and alert workflows | Catalogue entry; event ingestion, rules/models, alert operations and data governance outstanding. |
| Travel Rule | Regulated virtual-asset transfer compliance workflows | Catalogue entry; protocol interoperability, jurisdiction scope, counterparties and secure data exchange outstanding. |
| Phone Verification | Phone ownership and risk checks | Catalogue entry; carrier/data source and country coverage outstanding. |
| Email Verification | Email ownership and risk checks | Catalogue entry; delivery, ownership and abuse-control qualification outstanding. |

The repository currently describes these as selectable catalogue releases, not live provider coverage or hosted entitlements. The current verification service has a headless API/SDK foundation and a deliberately disabled production route. It does not yet prove that all 13 products are implemented. The launch programme must qualify every product before calling the full catalogue generally available.

## 4. Product/API delivery requirements

- Maintain one umbrella Metadusk Identity platform with separately versioned product/service APIs and capability entitlements.
- Keep IAM and verification case workflows separate. An authenticated subject is not automatically a verified person or business.
- Keep product contracts provider-neutral. A third-party provider may be used only after an explicit product decision, contract, privacy/legal review, security assessment, country coverage review and operational qualification.
- Do not publish unsupported countries, assurance levels, data sources, certifications, uptime commitments or live product capabilities.
- Keep evidence, biometrics, national identifiers, credentials, tokens and raw provider payloads out of logs and telemetry.
- Keep MTS stateless and database-free. For products requiring durable case state, evidence retention, audit history or transaction monitoring, define the customer-owned callback/API contract so the customer's authority persists the permitted records. Do not add MTS persistence; any change to this boundary requires an explicit privacy/security/product decision.
- Product selection in the CLI is local configuration only. Remote tenant entitlement, API authorization and product activation must be enforced server-side.

## 5. Release phases and acceptance

### Phase A — product and architecture freeze
- Approve the complete service/product inventory in sections 2 and 3.
- Define GA versus preview versus catalogue-only status for each service.
- Define product owners, data controllers/processors, jurisdiction matrix, supported assurance levels, pricing/cost model and customer support responsibility.
- Confirm customer-owned callback/API contracts for verification products requiring durable workflows; do not introduce MTS-owned persistence.

### Phase B — implementation completion
- Complete provider-neutral IAM control plane, tenant/app management, organization/team and role/policy APIs.
- Complete authentication, MFA, recovery, session lifecycle, OAuth/OIDC, federation and service identity paths.
- Complete customer-owned durable metadata/OAuth state, managed signing custody and distributed rate limiting, with conformance evidence for the supported delegated/customer-owned deployment modes.
- Complete developer portal/dashboard, public API documentation, SDK release process and CLI remote-management lifecycle.
- Implement and qualify every verification catalogue product or explicitly keep it unavailable. A catalogue placeholder is not a launchable product.
- Complete service-level audit, support, entitlement, usage and operational controls.

### Phase C — independent qualification
- Full automated tests, API/SDK/CLI integration tests and multi-tenant isolation tests.
- Provider/engine conformance and real sandbox tests using synthetic identities and synthetic businesses.
- Concurrency, replay, idempotency, key rotation, revocation, backup/restore, outage and recovery exercises.
- Independent security assessment, privacy/legal assessment, parser/engine assurance and supply-chain review.
- Country/product capability matrix backed by evidence, not marketing claims.

### Phase D — controlled platform launch
- Publish versioned API contracts, SDK/CLI packages, developer documentation and product availability matrix.
- Deploy only to an approved cost-bounded environment after actual account/plan costs and free allowances are confirmed.
- Keep any product/country route disabled until its own acceptance gates pass.
- Start with synthetic/internal tenants; then enable external customer onboarding only after release approval.
- Treat TradeMate as the selected first DII customer, not as a reason to weaken the platform's generic contracts or release gates. Customer-specific qualification is governed by issue #182 and remains read-only against production; no production integration, route enablement or provider activation is implied by this roadmap. MTS remains separately gated.

## 6. Current blockers and verified constraints

- The production verification route remains disabled until customer-owned callback, correlation, replay, idempotency and durable-result handling are qualified. This does not authorize MTS to persist customer records.
- The release-gates document says the platform is **not approved for production**; independent security, privacy/legal, parser/engine, operational and deployment evidence remains outstanding.
- The headless foundation does not currently ship a customer-facing dashboard, login/onboarding portal or developer portal. This conflicts with a full self-service SaaS launch unless those are delivered or explicitly scoped out.
- The product catalogue has 13 entries but the repository expressly says they are catalogue selections, not implemented/live products.
- The core Identity runtime still requires qualified customer identity, metadata/OAuth, signing and distributed rate-limit providers before production.
- AWS free-tier eligibility and remaining allowance have not been proven for the target account. The existing Cloudflare Identity Worker usage model was reported as Standard, and billing-plan access was unavailable. No infrastructure should be provisioned until zero-cost eligibility is established or a separate cost approval is given.
- CI success is evidence of code checks only; it is not production approval.

## 7. TradeMate first-customer integration boundary

TradeMate is the selected first DII customer. Its customer-specific provider and configuration qualification is tracked under issue #182 and must use the generic, published Metadusk Identity contracts rather than introduce TradeMate-specific assumptions into the platform core. The selection does not itself authorize production deployment, live provider activation, production state changes, or MTS verification. DII and MTS acceptance remain separate. TradeMate's use of MTS KYC/KYB and any Persona retirement remain gated until those products and their provider/country coverage are independently qualified. Do not make TradeMate-specific adapters or database assumptions a prerequisite for the generic Metadusk Identity architecture.

## Launch decision rule

Do not announce the complete Metadusk Identity platform or all 13 verification products as generally available until every advertised capability has implementation evidence, independent qualification, documented country/product coverage, operational ownership and explicit release approval. If the business chooses a phased release, label each service honestly as GA, preview, or catalogue-only and do not imply that unavailable services are live.
