# Privacy data-flow and retention register

**Template only. No processing purpose, retention period, jurisdiction or transfer is approved by this document.** Complete one record per product, customer, provider and processing purpose.

## Architecture boundary
Metadusk Identity is the identity/access infrastructure. MCS Security is a separate verification service. Customer systems remain the source of truth for credentials, sessions, identity lifecycle, metadata and durable protocol state. Current MCS policy is strict no-persistence for identity evidence, biometrics, national identifiers, credentials and raw verification responses. Such data may be processed transiently in memory only. Any retention requirement is a product-policy change requiring explicit approval before implementation.

## Data-flow inventory

| Data class | Source | Purpose | Boundary | Durable authority / retention | Required evidence |
|---|---|---|---|---|---|
| Passwords, credential verifiers, MFA seeds, recovery codes | User/customer | Authentication/recovery | Customer identity provider only | Customer-controlled; never Metadusk Identity | Provider contract, security and recovery review |
| Session tokens/state | Customer identity provider | Session authentication | Passed transiently; no token logging | Customer identity provider | Session conformance and redaction tests |
| Tenant/product/scope claims | Approved issuer | Stateless authorization | Validated in memory | Issuer owns claims and signing keys | Issuer onboarding, key custody, revocation policy |
| Organisation/app/federation metadata and OAuth/OIDC state | Customer metadata provider | Federation and protocol state | Customer adapter | Customer durable store | Contract conformance, tenant isolation, concurrency evidence |
| Public signing JWKs | Customer KMS/HSM | JWT verification/JWKS | Public material only | Customer key authority; no private key bytes | Rotation overlap and custody evidence |
| Private keys/KMS credentials | Customer KMS/HSM | Token signing | Remain inside approved KMS/HSM/secrets authority | Customer-controlled | IAM, dual control and audit evidence |
| Identity documents, biometrics, national identifiers | User/customer | Approved verification | MCS transient in-memory processing | No MCS retention under current policy; external retention requires separate approval | Legal basis, DPIA, DPA, provider retention proof |
| Normalized verification outcome | First-party engine/approved processor | API response | MCS allowlisted result normalization | No durable result store | API contract and no-persistence evidence |
| Operational request metadata | Edge/runtime | Availability/security | Minimal request-completion events | Approved telemetry system; retention must be defined | Telemetry schema and retention approval |
| Control-plane audit metadata | GitHub/KMS/cloud | Governance and incident response | Respective control plane | Provider-defined retention | Access, retention and incident review |
| Logs/traces/backups/crash dumps/swap/support | Runtime/platform/vendor | Operations | Must not capture prohibited evidence/secrets | Operational metadata only, separately approved | Deployed host/cloud/vendor evidence |

## Telemetry allowlist
Potentially permitted after approval: generated request ID, HTTP method, status code, bounded duration, deployment commit/version, configuration revision, aggregate dependency health/timeout counts, aggregate rate-limit counts and generic security event codes.

Prohibited under current policy: request/response bodies, identity documents, biometrics, national identifiers, consent text, verification evidence, authorization headers, cookies, session tokens, OAuth codes, reset/verification tokens, passwords, recovery codes, TOTP seeds, WebAuthn responses, private keys, full URLs/query strings, raw provider responses, exception text, identity claims, tenant/user IDs, IP addresses and user-agent strings. This applies to APM, traces, analytics, support tooling, crash dumps, temporary files, caches, queues, backups and dead-letter storage.

Do not assume a hash is anonymous; assess linkability and re-identification risk.

## Retention/deletion record
For each system/vendor record exact fields, purpose, lawful basis, controller/processor role, primary storage, replicas, logs, traces, caches, backups, subprocessors, retention trigger, deletion method/propagation time, legal-hold exceptions, data-subject request owner and cross-border access. A stateless API does not prove that a cloud host, proxy, KMS, customer system, external provider or support platform is non-retentive.

## Change control
Any new field, endpoint, vendor, region, subprocessor, data category, telemetry sink, backup, cache, queue, log field, retention period or purpose requires this register to be updated and privacy/legal/security review renewed. No route or credential may be enabled until the exact processing activity is approved.
