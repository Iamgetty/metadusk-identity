# Batch 15 — Production hardening, reliability and release readiness

**Status:** In progress  
**Parent:** Batch 14 — self-hosted installation and infrastructure operations  
**Purpose:** qualify the delegated, customer-owned identity architecture for controlled production adoption. This batch does not authorize production activation, customer-data migration, vendor account creation, infrastructure provisioning, or deployment.

> **Roadmap priority update:** use the [Finalization and launch roadmap](../operations/FINALIZATION-AND-LAUNCH-ROADMAP.md) as the authoritative order of work. Batch 15's 100-task list is a supporting qualification/evidence register, not permission to expand product scope or start unrelated feature development. Execute only the items that close a launch gate; mark externally dependent items blocked until real evidence and owner approval exist.

## Non-negotiable architecture boundaries

- Customer-owned identity systems remain authoritative for credentials, password hashes, MFA/recovery secrets, customer sessions and account lifecycle.
- Customer-owned metadata and OAuth/OIDC state stores remain authoritative for their delegated records.
- Metadusk Identity must not become a customer credential vault or require a Metadusk-owned identity database.
- PostgreSQL remains optional; provider-specific storage is selected and operated by the customer.
- KMS/HSM integrations are customer-selected. Private signing keys must never be exported into Metadusk Identity.
- All qualification uses synthetic identities and isolated test tenants. Production testing requires separate written authorization.
- Passing CI is necessary but not sufficient for production release.

## Workstream A — External customer-provider conformance (Tasks 1–20)

1. Freeze and publish the customer identity-provider contract version and compatibility policy.
2. Freeze and publish the customer metadata-store contract version and compatibility policy.
3. Freeze and publish the OAuth/OIDC state-store and revocation contract version and compatibility policy.
4. Publish a single provider capability matrix distinguishing required, optional and unsupported operations.
5. Add conformance fixtures for a synthetic customer identity provider with no production data.
6. Verify authentication success and failure semantics against the frozen contract.
7. Verify tenant-scoped subject uniqueness and cross-tenant isolation.
8. Verify session verification, expiry, revocation and replay rejection.
9. Verify password-reset and email-verification delegation without local token persistence.
10. Verify MFA enrollment and login enforcement remain customer-provider responsibilities.
11. Verify WebAuthn challenge, origin, RP ID, user binding and user-verification enforcement in provider-owned tests.
12. Verify customer metadata CRUD, rotation and revocation operations are tenant-scoped.
13. Verify OAuth authorization-code state is single-use and expiry-bound.
14. Verify PKCE challenge binding and authorization-code replay rejection.
15. Verify OIDC nonce/state binding and protocol error handling.
16. Verify token revocation persistence and introspection consistency across provider restarts.
17. Verify provider timeout, unavailable, malformed-response and exception paths fail closed.
18. Verify readiness reports each required provider independently without leaking provider error details.
19. Produce a redacted machine-readable conformance report with contract version, test IDs and pass/fail outcomes only.
20. Document customer onboarding, test-tenant setup, evidence retention and provider requalification triggers.

## Workstream B — Production KMS/HSM qualification (Tasks 21–40)

21. Define a signing-provider qualification profile for supported Ed25519 signing operations.
22. Define mandatory key custody, access-control, audit and separation-of-duties evidence.
23. Require private-key non-exportability or document an explicitly approved equivalent hardware boundary.
24. Verify active-key metadata and public JWK correctness against provider contract.
25. Verify signing output against independent Ed25519 test vectors.
26. Verify local JWT verification against published public keys.
27. Verify unknown key IDs, malformed signatures and wrong-algorithm tokens are rejected.
28. Verify key rotation publishes the new public key before tokens are signed with it.
29. Verify previous public keys remain available through maximum token lifetime plus clock-skew allowance.
30. Verify retired keys cannot sign new tokens.
31. Verify key revocation and emergency-compromise procedures, including cache/JWKS propagation.
32. Verify provider outage behavior for signing, verification and readiness separately.
33. Verify signing latency and bounded concurrency under representative synthetic load.
34. Verify provider authentication uses workload identity or an equivalent short-lived mechanism where supported.
35. Prohibit long-lived plaintext KMS credentials in application environment files and container images.
36. Define auditable least-privilege permissions for sign, describe, rotate and public-key retrieval operations.
37. Define customer-controlled key backup/recovery and loss scenarios without exporting private keys.
38. Document supported KMS/HSM integration evidence and explicitly unsupported configurations.
39. Add automated qualification tests that run against a customer-supplied non-production KMS/HSM endpoint.
40. Require independent approval of key custody, rotation, compromise response and recovery evidence before production signing is enabled.

## Workstream C — Disaster recovery and data durability (Tasks 41–60)

41. Publish a responsibility matrix for backup, restore and retention across customer identity, metadata, OAuth/OIDC state and signing providers.
42. Define customer-approved recovery point objective (RPO) and recovery time objective (RTO) inputs; do not invent universal targets.
43. Define backup coverage for each customer-owned durable store and configuration source.
44. Verify provider backup encryption and access controls.
45. Verify backup integrity using checksums or provider-native integrity evidence.
46. Document key-provider recovery dependencies and the consequences of losing signing-key access.
47. Define recovery ordering for identity, metadata, protocol state, signing keys and dependent services.
48. Add a non-production restore rehearsal procedure using synthetic tenant data.
49. Verify restored tenant boundaries and record counts against pre-backup synthetic baselines.
50. Verify restored revocation state cannot silently re-enable revoked tokens.
51. Verify restored authorization codes and one-time state cannot become replayable.
52. Verify restored session state follows customer policy and does not resurrect revoked sessions.
53. Test partial-provider recovery and fail-closed behavior while dependencies are unavailable.
54. Test interrupted restore, retry and idempotency behavior.
55. Document rollback criteria and safe return to the previous known-good provider state.
56. Define backup retention, expiry and secure deletion evidence for customer-owned stores.
57. Define recovery access logging and post-restore audit reconciliation.
58. Create a disaster-recovery exercise report template with evidence, timings, gaps and owner sign-off.
59. Run at least one authorized isolated end-to-end restore exercise before production qualification.
60. Block production readiness when recovery evidence, RPO/RTO approval or ownership is missing.

## Workstream D — Monitoring, alerting and operational reliability (Tasks 61–80)

61. Define a privacy-safe operational event and metric catalogue for the identity service.
62. Define service-level indicators for availability, request latency, authentication outcomes and dependency readiness.
63. Define customer-provider health and latency metrics without recording credentials, tokens or identity claims.
64. Define metadata-store and OAuth/OIDC state-store health metrics independently.
65. Define signing-provider latency, error rate, key ID and readiness metrics without key material.
66. Define rate-limiter availability, denial and fail-closed metrics without request secrets.
67. Add bounded-cardinality labels and prohibit subject IDs, email addresses, tokens and raw URLs as metric labels.
68. Verify logs exclude passwords, reset tokens, MFA proofs, cookies, authorization headers and request bodies.
69. Verify traces redact identity claims, query strings and sensitive headers.
70. Define alert thresholds as customer/operator-configurable values with documented rationale.
71. Add alerts for required dependency unavailability and readiness degradation.
72. Add alerts for elevated authentication failures and suspicious recovery/MFA activity without exposing PII.
73. Add alerts for signing failures, unexpected key changes and JWKS publication failures.
74. Add alerts for protocol-state persistence errors, replay detections and revocation-store failures.
75. Add alerts for rate-limiter outages and fail-closed responses.
76. Document on-call ownership, escalation paths and incident severity definitions.
77. Publish operational runbooks for provider outage, signing outage, key compromise and tenant-isolation incident.
78. Test alert delivery and runbook execution in a non-production environment.
79. Add graceful degradation and recovery verification for dependency brownouts and restart storms.
80. Define retention, access control and secure deletion for operational logs, metrics and traces.

## Workstream E — Independent security testing and release governance (Tasks 81–100)

81. Publish the security assessment scope and explicit out-of-scope systems.
82. Prepare a threat model covering tenants, trust boundaries, provider adapters, tokens, signing and operations.
83. Update abuse cases for account recovery, MFA, session revocation, OAuth/OIDC replay and product federation.
84. Complete a dependency inventory for every shipped runtime and development package.
85. Add repeatable high-severity dependency vulnerability checks for the identity runtime and SDK/CLI packages that actually exist.
86. Add secret scanning on all Batch 15 feature pushes and pull requests, with redacted findings.
87. Generate and retain a machine-readable SBOM for the identity deliverable and record its commit provenance.
88. Verify build artifacts are traceable to source commit, lockfiles and workflow run.
89. Review CI permissions, third-party actions, pinned action SHAs and workflow token scope.
90. Add static analysis rules for unsafe cryptography, secret leakage and insecure randomness in identity-critical paths.
91. Run an authorized dynamic application security test against an isolated staging deployment using synthetic identities.
92. Run an independent penetration test by a qualified assessor under written scope and authorization.
93. Track findings with severity, exploitability, owner, remediation and retest evidence.
94. Require closure or formally approved risk acceptance for critical/high findings before release.
95. Review tenant isolation, authorization and trust allow-list enforcement independently of unit tests.
96. Review privacy, data minimization, retention, deletion and customer responsibility documentation.
97. Review operational readiness evidence: provider conformance, KMS/HSM, recovery, monitoring and incident response.
98. Define a signed release checklist with named approvers and auditable evidence references.
99. Keep production startup and release gates closed until all mandatory approvals are present.
100. Publish a final Batch 15 evidence report listing completed tasks, test runs, unresolved risks, accepted exceptions and explicit release decision.

## Acceptance criteria

Batch 15 is complete only when all 100 tasks have an evidence-backed status; all code changes pass latest-head CI; provider conformance, KMS/HSM, disaster recovery, monitoring and independent security evidence are reviewed; critical/high findings are closed or formally risk-accepted; and the release checklist is signed by the designated owners.

A task that requires customer credentials, production data, customer infrastructure, external provider accounts, paid services, or an independent assessor remains **blocked pending customer/owner authorization** until that authorization and evidence exist. Such tasks must not be marked complete based on documentation alone.

## Initial implementation sequence

- First: make security scanning execute on this feature branch and ensure dependency audit commands target real package manifests.
- Then: add deterministic provider-conformance evidence and fail-closed integration tests.
- Next: qualify customer-selected signing providers and recovery/monitoring interfaces.
- Finally: complete independent assessment and release governance. No production activation is part of this batch.


## Current evidence status

The following statuses distinguish implemented code from evidence that requires a real customer-owned non-production integration. A passing local fixture does not close an external qualification task.

| Tasks | Status | Evidence / remaining gate |
|---|---|---|
| 1–4 | **Complete** | Exact identity-provider `1.0.0`, metadata-store `1.1.0`, nested OAuth/OIDC state-store `1.0.0` and signing-provider `1.0.0` versions are enforced; compatibility policy and provider capability matrix are published. |
| 5–6 | **Harness implemented** | Synthetic identity-provider fixtures and redacted conformance runner cover successful and invalid credential outcomes. Execution against a customer-owned provider is still required. |
| 7–8 | **Partially implemented** | Provider-side cross-tenant checks, session verification, invalid-session rejection and revocation are covered by the runner. Expiry and replay qualification against the actual customer provider remains open. |
| 9–11 | **Partially implemented** | Delegated account-security interfaces and WebAuthn responsibilities are documented and unit-tested. Customer-provider password-reset, email-verification, MFA and WebAuthn conformance evidence remains open. |
| 12 | **Harness implemented** | A guarded suite exercises application create/list/authenticate/rotate/revoke, organisation membership and owner protection, service-identity create/authenticate/rotate/revoke, federation create/audience uniqueness/revoke and tenant isolation. Real customer-store execution remains open. |
| 13–15 | **Harness implemented** | The metadata conformance runner exercises single-use/expiry/concurrency, and checks persisted OIDC state, nonce, PKCE challenge, redirect URI and scope bindings. Actual customer-store execution remains open. |
| 16–18 | **Partially implemented** | Revocation, consent cascade, race and readiness behavior have local tests. Provider restart/multi-instance persistence and failure-mode qualification against a real store remain open. |
| 19–20 | **Complete** | Redacted run reports, isolated-tenant execution instructions, evidence handling and requalification guidance are published. |
| 21, 24, 26–28, 30, 38–39 | **Harness implemented** | A guarded signing-provider runner checks Ed25519 public-key metadata, signing/verification, tamper/unknown-key/wrong-algorithm rejection, provider outage, malformed signatures and rotation overlap. A staging/test-only CLI can load a customer-supplied provider module. Actual KMS/HSM endpoint qualification remains open. |
| 22–23, 25, 29, 31–37, 40 | **Open / external evidence required** | Key custody/non-exportability, independent test vectors, overlap duration through maximum token lifetime, emergency revocation, latency/concurrency, workload identity, credential handling, least-privilege permissions, backup/recovery and independent approval require customer KMS/HSM evidence and review. |
| 84–87, 89 | **CI foundation complete** | Security workflow performs secret scanning on feature branches, dependency audits for shipped packages, SPDX SBOM generation/retention, and least-privilege pinned workflow actions. Artifact provenance and independent review remain open. |

The metadata conformance command is intentionally write-gated. It requires an isolated synthetic tenant, a dedicated test identity/client, explicit `IDENTITY_ALLOW_CONFORMANCE_WRITES=true`, and staging/test mode. It cleans consent, pending requests and unused codes, and leaves issued test tokens revoked until their short expiry. See `docs/identity/CUSTOMER-PROVIDER-CONFORMANCE.md`.

No external provider, KMS/HSM endpoint, production data or production infrastructure has been activated for this work.


## Latest code verification

- Verified head at the time of this record: `5fcecc1b4d23e02889006ffac5db7defc9dc2e28`.
- Verification CI: [46596897488](https://github.com/Iamgetty/metadusk-identity/actions/runs/46596897488) — all six jobs passed, including identity-core unit/PostgreSQL integration tests, service typecheck/tests, SDK build/tests, CLI tests, production-release-gate verification, and Docker image build/Compose validation.
- Security scan: [46596897356](https://github.com/Iamgetty/metadusk-identity/actions/runs/46596897356) — secret scan, dependency audit and SPDX SBOM generation/artifact retention passed.
- These runs validate repository code and synthetic fixtures only. No customer provider, production KMS/HSM, production data or production infrastructure was activated.
