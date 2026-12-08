# Launch acceleration — 100+ item implementation workstream

**Purpose:** close the standalone Metadusk Identity / Metadusk Trust Services launch path without pulling future MIVC products or TradeMate integration into the critical path.

**Current baseline (2026-12-07):** PR #141 is the active unified DII/MTS consolidation candidate at head `9bcb4c8205309ea4dbc20f9d198636486292bed4` (base `3ad564d4e7ce71e34fd4963863606c2dca9fbd8a`), open, non-draft and unmerged. Exact-head Verification Platform CI push run `47842724766` and pull-request run `47842736644` both passed all 12 jobs, including the production-release-gate job. Exact-head Identity GitHub-hosted staging runtime smoke run `47842736486` passed both jobs: synthetic provider/HTTP acceptance and first-party PostgreSQL account-security integration. The Cloudflare `metadusk-identity` Worker has been refreshed to version `fb0c5f9d-df7a-446e-958e-0ca484381e52` with both existing VPC bindings preserved. Independent review is still requested from `deukleinz`; no valid approval has been submitted. These checks do not prove public workers.dev reachability, live provider/country qualification, production infrastructure readiness, independent security sign-off, privacy/legal acceptance or final release authorization. Production startup and live MTS verification routes remain deliberately gated.

**Tracking rule:** each numbered line is a distinct acceptance or implementation item. An item is complete only when its evidence is attached to the release record. Unverified items are not represented as complete.

## Release candidate and source integrity

1. [ ] Freeze the candidate source tree and record its exact commit SHA.
2. [ ] Record the PR base SHA and merge-base relationship.
3. [ ] Confirm the candidate contains no unreviewed generated files.
4. [ ] Confirm every included commit has a reviewed purpose and author.
5. [ ] Resolve stacked-PR dependencies into one reviewable release candidate.
6. [ ] Confirm no duplicate migrations exist across carried-forward branches.
7. [ ] Verify migration numbering is unique and sequential.
8. [ ] Verify every migration has a rollback or forward-recovery rationale.
9. [ ] Run clean-database migrations from an empty PostgreSQL instance.
10. [ ] Run migration replay against an already-migrated database.
11. [ ] Verify migration checksums reject modified applied SQL.
12. [ ] Verify database schema drift detection against the expected migration set.
13. [ ] Pin runtime and build tool versions in release metadata.
14. [ ] Pin all production dependencies and verify lockfile consistency.
15. [ ] Generate an SBOM for the exact release artifact.
16. [ ] Generate build provenance tied to the exact source SHA.
17. [ ] Scan the artifact and repository for secrets.
18. [ ] Scan dependencies and container base images for known vulnerabilities.
19. [ ] Record all CI workflow run IDs for the exact candidate SHA.
20. [ ] Require independent review and branch-protection checks before merge.

## DII identity authority and account lifecycle

21. [ ] Select the DII operating mode for the non-production integration: delegated customer provider, optional customer-owned database adapter, or explicitly isolated development/test mode.
22. [ ] If a customer-owned database adapter is selected, verify its runtime role is not a superuser.
23. [ ] If migrations are required by that customer adapter, separate migration ownership from runtime application ownership.
24. [ ] If a customer-owned database adapter is selected, verify runtime grants are least-privilege and table-specific.
25. [ ] If tenant-owned tables are used, verify row-level security policies cover every applicable table.
26. [ ] Verify tenant context cannot be supplied or overridden by an untrusted caller in every configured DII mode.
27. [ ] Exercise registration with valid and invalid input.
28. [ ] Exercise email verification issuance and single-use redemption.
29. [ ] Exercise email delivery failure without leaking provider details.
30. [ ] Exercise password-reset issuance with uniform public responses.
31. [ ] Exercise password-reset expiry and single-use redemption.
32. [ ] Exercise password changes with current-password verification.
33. [ ] Exercise password reuse rejection.
34. [ ] Verify password changes revoke active sessions.
35. [ ] Verify password changes revoke refresh-token families and access tokens.
36. [ ] Verify suspension revokes sessions and OAuth credentials.
37. [ ] Verify reactivation does not revive revoked credentials.
38. [ ] Verify account deletion enters the documented cancellation window.
39. [ ] Verify deletion cancellation is allowed only during the permitted window.
40. [ ] Verify completed deletion removes or irreversibly anonymizes required account data.

## Authentication, federation and application security

41. [ ] Verify TOTP enrollment uses encrypted secret storage.
42. [ ] Verify TOTP enrollment challenges are single-active per identity.
43. [ ] Verify TOTP replay and adjacent-window handling.
44. [ ] Verify MFA disablement revokes affected sessions and tokens.
45. [ ] Verify recovery codes are single-use and stored as hashes.
46. [ ] Verify session identifiers are high-entropy and cookie attributes are secure.
47. [ ] Verify session rotation occurs after authentication and privilege changes.
48. [ ] Verify idle and absolute session expiry are enforced.
49. [ ] Verify OAuth authorization requires PKCE S256 for public clients.
50. [ ] Verify redirect URI matching is exact and rejects open redirects.
51. [ ] Verify OAuth state and OIDC nonce are bound to the authorization request.
52. [ ] Verify auth_time and max_age are enforced when requested.
53. [ ] Verify authorization codes are single-use and expire.
54. [ ] Verify refresh tokens rotate atomically and detect replay.
55. [ ] Verify refresh-token replay revokes the entire token family.
56. [ ] Verify client-secret rotation invalidates previously issued client credentials.
57. [ ] Verify consent revocation invalidates dependent grants and tokens.
58. [ ] Verify changed application scopes require fresh consent.
59. [ ] Verify JWKS publishes all configured signing keys without kid ambiguity.
60. [ ] Verify signing-key rotation, overlap, revocation and recovery.

## MTS verification engine and provider qualification

61. [ ] Verify the product capability registry is authoritative and versioned.
62. [ ] Verify unavailable products fail closed rather than falling back silently.
63. [ ] Verify every operation requires explicit authorization scopes.
64. [ ] Verify subject type and evidence type combinations are validated.
65. [ ] Verify consent purpose is bound to each verification request.
66. [ ] Verify provider routing is deterministic for the same qualified inputs.
67. [ ] Verify routing rejects countries not enabled for the selected adapter.
68. [ ] Verify routing rejects unsupported verification methods.
69. [ ] Verify request idempotency prevents duplicate provider jobs.
70. [ ] Verify execution deadlines and provider response sizes are bounded.
71. [ ] Verify normalized results omit provider-specific personal identity fields.
72. [ ] Verify provider errors map to stable non-sensitive error codes.
73. [ ] Verify Smile ID credentials are sandbox-only for qualification.
74. [ ] Obtain partner-side country enablement evidence for Nigeria.
75. [ ] Obtain partner-side country enablement evidence for Kenya.
76. [ ] Obtain partner-side country enablement evidence for South Africa.
77. [ ] Obtain partner-side country enablement evidence for Ghana.
78. [ ] Obtain partner-side country enablement evidence for Egypt.
79. [ ] Obtain partner-side country enablement evidence for Uganda.
80. [ ] Obtain partner-side country enablement evidence for Rwanda.
81. [ ] Obtain partner-side country enablement evidence for Senegal.

## Document, NFC and biometric qualification

82. [ ] Qualify JPEG decoding against malformed and oversized inputs.
83. [ ] Qualify PNG decoding against malformed and oversized inputs.
84. [ ] Qualify PDF parsing in a bounded isolated worker.
85. [ ] Fuzz document parsers with malformed and adversarial files.
86. [ ] Verify parser CPU, memory, file-count and wall-clock limits.
87. [ ] Verify temporary document buffers are cleared on all exit paths.
88. [ ] Verify OCR and MRZ extraction are independently tested against ground truth.
89. [ ] Verify document authenticity decisions fail closed on missing evidence.
90. [ ] Verify passport LDS Security Object signatures and data-group hashes.
91. [ ] Verify DG1 and MRZ comparison rejects inconsistent identity fields.
92. [ ] Qualify CSCA trust anchors from an authoritative controlled source.
93. [ ] Verify trust-store releases are signed and sequence-protected against rollback.
94. [ ] Verify CRL and OCSP validation fails closed when required status is unavailable.
95. [ ] Add independent cryptographic test vectors for passport-chip verification.
96. [ ] Implement and qualify Android NFC capture with BAC/PACE client-side.
97. [ ] Implement and qualify iOS NFC capture with BAC/PACE client-side.
98. [ ] Verify NFC capture returns only the documented bounded chip-data contract.
99. [ ] Qualify face-match thresholds against approved independent datasets.
100. [ ] Qualify liveness checks against presentation and injection attack tests.
101. [ ] Verify biometric consent, minimization and retention controls end to end.

## Customer integration, privacy and legal

102. [ ] Verify MTS customer-installed mode has no identity database dependency.
103. [ ] Verify MTS does not persist customer identity or credential material.
104. [ ] Verify MTS does not persist raw evidence or provider response payloads.
105. [ ] Verify MTS logs exclude PII, credentials, evidence and transaction payloads.
106. [ ] Verify callback receiver remains customer-owned and documented.
107. [ ] Verify callback signatures use raw request bytes and constant-time comparison.
108. [ ] Verify callback replay and duplicate delivery are handled idempotently by the customer contract.
109. [ ] Verify callback state transitions are atomic in the customer-owned system.
110. [ ] Verify callback retries have bounded backoff and a terminal state.
111. [ ] Complete the data-flow and retention register for every launch operation.
112. [ ] Complete DPIA and cross-border transfer assessments where required.
113. [ ] Obtain controller/processor agreements and subprocessor approvals.
114. [x] Record project-owner confirmation on 2026-12-04 that MTS/Smile ID approval has been granted. [ ] Attach the approval artifact and verify its exact country/product scope; retain separate jurisdiction-specific data-flow and launch-market evidence.
115. [ ] Verify deletion requests propagate to each applicable provider under contract.
116. [ ] Verify incident response, breach notification and escalation owners are assigned.

## Infrastructure, operations and recovery

117. [ ] Qualify AWS production account boundaries and least-privilege IAM.
118. [ ] Qualify Cloudflare DNS, WAF, rate limits and DDoS controls.
119. [ ] Restrict origin access so protected services cannot bypass Cloudflare policy.
120. [ ] Qualify TLS certificates, renewal and minimum protocol configuration.
121. [ ] Qualify private networking and outbound egress allowlists.
122. [ ] Qualify KMS/HSM custody, rotation and break-glass controls.
123. [ ] Verify secrets are injected from an approved secret manager.
124. [ ] Verify no secret is present in repository, image, logs or deployment metadata.
125. [ ] Qualify health and readiness probes for every mandatory dependency.
126. [ ] Configure privacy-safe logs, metrics, alerts and paging.
127. [ ] For each customer-owned durable authority selected for the launch, verify the customer-owned backup and point-in-time recovery process; do not create a mandatory Metadusk DII database.
128. [ ] Exercise restore without rolling back revocation or security state for each selected durable authority.
129. [ ] Approve RTO and RPO with the owner of each selected durable authority; document database-free/delegated mode limitations where applicable.
130. [ ] Exercise identity-provider, metadata-provider, optional customer-database and signing-key outages; do not assume every mode has a database.
131. [ ] Exercise rollback to an immutable artifact without rolling back security state.

## Acceptance, launch controls and post-launch

132. [ ] Run end-to-end registration, email verification, login and MFA acceptance.
133. [ ] Run end-to-end organization, membership, role and service-identity acceptance.
134. [ ] Run end-to-end OAuth/OIDC consent, authorization, refresh and revocation acceptance.
135. [ ] Run end-to-end verification request and normalized-result acceptance using synthetic fixtures.
136. [ ] Run callback conformance tests without introducing MTS-side persistence.
137. [ ] Run tenant-isolation and cross-tenant authorization tests.
138. [ ] Run load, soak and dependency-failure tests against approved capacity targets.
139. [ ] Complete independent application security and penetration testing.
140. [ ] Resolve all Critical and High findings before launch consideration.
141. [ ] Record residual Moderate findings and obtain explicit risk-owner acceptance.

## Completion policy

- Do not merge to `main` or deploy production from this tracker.
- Do not submit real provider jobs, enable production credentials or activate a country/product route without separate explicit authorization.
- The proposed initial market set remains Nigeria, Kenya, South Africa, Ghana, Egypt, Uganda, Rwanda and Senegal; each market must be individually qualified and enabled before use.
- The customer-installed MTS runtime remains headless, stateless and database-free. DII may use an explicitly selected customer-owned database adapter; database-free/delegated operation remains supported and no Metadusk-owned database is a default prerequisite.
- The standalone platform launch is the target. TradeMate production integration and future MIVC domains are not launch blockers.


## Implementation evidence update — 2026-12-06

The following repository implementation blocks now have code and synthetic validation evidence, but their numbered acceptance items remain unchecked until the selected customer provider and release owners supply the required real-world evidence:

- **Items 38–40, account lifecycle:** delegated customer account-deletion adapter is wired into runtime and HTTP routes. It enforces tenant-bound identity references, exact 30-day scheduling metadata, current-MFA step-up, password+MFA cancellation, recent fresh-session claims and revocation of malformed/inactive sessions. First-party PostgreSQL deletion remains separate. Customer-side ownership blockers, old session/refresh-token/grant revocation, retention/finalization, cancellation expiry and concurrent recovery still require provider integration evidence.
- **Items 41–45, MFA/recovery:** first-party TOTP encrypted storage/replay controls remain covered; recovery-code tests now verify SHA-256 verifier storage and atomic one-time consumption. Delegated customer enrollment may return bounded unique recovery codes; provider conformance now checks verifier storage, tenant binding, concurrent one-time consumption and replay. Customer provider qualification is still open.
- **WebAuthn extension to items 41–48:** delegated login, enrollment, disable and account-deletion step-up accept bounded WebAuthn assertions. Provider conformance tests challenge expiry, tenant/subject binding, negative origin/challenge/RP ID/attestation/signature/user-verification/counter vectors, single-use concurrency, replay and session revocation. Actual cryptographic qualification must run against the selected provider and approved relying-party origin.
- **Rate-limiter qualification:** two independent OS worker processes exercise shared subject/IP atomic limits; a worker replacement checks counter survival across process restart. This is not host/region failover, network-partition or backup/restore evidence.
- **MTS source/runtime hardening:** strict Cloudflare Access JWT validation, protected workload signing-key file handling, parser socket readiness trust checks and dynamic-loader rejection in the no-persistence guard have regression coverage.
- **Exact validation:** code head `8e7ba40251d89bbf9f2999052f3eb7605eef19ab` passed Verification platform CI `47644892740` and staging smoke `47644892741`. Documentation/tracker head `c7645a15b7ceaca941fdc34f8931e459e400b624` passed Verification platform CI `47645018755` and staging smoke `47645018774`. Production-release-gate checks passed by confirming production remains blocked.

### Remaining items that are not repository-only coding tasks

- **74–81:** partner-side Smile ID country/product enablement and scope evidence.
- **96–97:** native Android/iOS NFC capture. This repository contains backend identity and verification apps, not Android/iOS application projects; native client implementation needs the target mobile repositories, supported devices and approved UX/security contract.
- **99–101:** independent face-match/liveness threshold qualification and end-to-end biometric consent/retention evidence.
- **111–116:** DPIA, cross-border assessments, controller/processor agreements, subprocessor approval, deletion propagation agreements and named incident/breach owners.
- **117–131:** actual AWS/Cloudflare production configuration, customer-authority backup/restore, RTO/RPO and outage exercises. No infrastructure was changed.
- **139–141:** independent security/penetration assessment, finding remediation and explicit risk-owner acceptance.

No numbered acceptance item is marked complete solely because synthetic code tests pass. No provider route/country is activated, no production deployment or merge is authorized, and no customer identity data is submitted by this workstream.


## Implementation and infrastructure recheck — 2026-12-07

- **Source candidate:** PR #141 remains open and unmerged at exact head `f7c3a3d5a0cd626aa0096f7c76e7c748a7ff24b2`. Exact-head Verification platform CI run `47771260041` passed all 12 jobs; exact-head staging smoke run `47771260024` passed both jobs. This is repository CI/synthetic staging evidence, not evidence that this source head is deployed to the live non-production host.
- **Review:** no current independent approval is recorded. The only listed review is dismissed. The 433-commit/132-file consolidation still requires independent file-by-file and ancestry review before merge.
- **AWS production boundary:** read-only inspection found the production VPC and private subnets but no EC2 compute in that VPC, no verified production service origin, no VPC endpoints and no default IPv4 egress/NAT route. The running MTS EC2 host is in the non-production VPC. No production deployment has been made.
- **Cloudflare edge:** the `metadusk-identity` Worker exists and has DII/MTS service bindings; its worker route list is empty. No Metadusk DNS zone/custom domain was found in the account. The `workers.dev` endpoint's live behavior has not been verified, so it is not represented as a working demo URL. No Cloudflare configuration was changed.
- **MTS release posture:** the production Docker target remains production-forced/fail-closed. The dedicated staging target requires explicit staging approval and sandbox-only credentials. MTS remains database-free/transient; DII remains database-free capable with optional customer-owned database adapters. No provider route or country is enabled by this evidence.
- **Still requiring implementation/evidence:** independently review and accept the exact candidate; verify a controlled non-production origin and its Cloudflare path; qualify actual customer/provider adapters and partner country/product scope; complete parser/document/biometric qualification; implement native Android/iOS NFC in their respective client repositories; complete privacy/legal and operational ownership/recovery evidence; perform independent penetration testing and resolve Critical/High findings; then obtain explicit production release authorization.
- **Change boundary:** this update records evidence only. No PR merge, production deployment, provider activation, AWS mutation, Cloudflare/DNS/tunnel mutation, secret change or database migration was performed.


## Runtime implementation and qualification update — 2026-12-07

- **Parser startup hardening:** `apps/verification/src/evidence-validation-child.ts` now performs JPEG container preflight before dynamically importing the MozJPEG/WASM decoder, and dynamically imports PDF.js only when a PDF is actually being parsed. This reduces work on malformed inputs in the one-shot CPU-bounded parser. Exact code head `c090644e1ecda45eb88ed0e67fe9cd9059d60a10` passed Verification platform CI `47834984449` and staging smoke `47834984518`; push CI `47834976782` also passed. The earlier transient parser timeout was reproduced once, then the failed-job rerun passed; the new exact head passed.
- **Private non-production runtime probes (AWS SSM, read-only commands):** DII `/health/live` and `/health/ready` returned HTTP 200. MTS staging `/health/live`, `/health/ready` and `/health/parser-ready` returned HTTP 200; parser readiness reported `parserSocket: ok`, confirming the shared tmpfs AF_UNIX parser socket is present and trusted. MTS `/health/verification-ready` returned HTTP 503 with `approvedLiveRoutes: 0`, which is the expected fail-closed state while no provider/country route is approved. A separate MTS production-qualification container returned health-ready 200 while reporting `verificationRuntime: disabled`; it is not an active production verification service.
- **Storage boundary observation:** the non-production host also runs a separate Compose service named `identity-db` (PostgreSQL) on the DII-private Docker network, with a persistent data volume. It is not attached to MTS. Its exact ownership/purpose must be reconciled against the customer-owned-database-only operating contract before production; no database data was read, changed, migrated or deleted.
- **Cloudflare edge:** `metadusk-identity` has `workers.dev` enabled and contains the DII/MTS service bindings. The Worker deployment is present, but public endpoint behavior could not be verified from the available network inspection path. Its Worker route list is empty and no Metadusk custom domain is configured. Do not treat a healthy private origin as proof of public edge reachability.
- **Production boundary:** the AWS production VPC remains a network foundation without production compute/service origin. No production deployment, domain attachment, provider activation, secret mutation, database operation, merge or production infrastructure change was performed.


## Cost ceiling and deployment architecture constraint — 2026-12-07

- **Approved planning ceiling:** USD $10/month for AWS infrastructure. Treat this as a hard design ceiling; do not provision new billable production resources unless a conservative monthly estimate (including compute, storage, networking, logs, backups and expected usage) stays within it.
- **Current non-production host:** `i-0ecdbd413082e2c08` is a running Linux `t3.small` in `eu-north-1`. AWS Price List API returned an On-Demand rate of USD $0.0216/hour for `t3.small` in EU (Stockholm). At a 730-hour month this is USD $15.77 for compute alone, USD $5.77 above the entire monthly ceiling before disks, data transfer, logs or any production resources. Do not treat Cost Explorer's current estimated net credits/adjustments as a reliable forward price estimate.
- **Smaller-instance comparison:** AWS Price List API rates at the same region returned `t4g.nano` USD $0.0043/hour (about $3.14 per 730 hours), `t4g.micro` USD $0.0086/hour (about $6.28/month), and `t4g.small` USD $0.0172/hour (about $12.56/month). These are compute-only list-price estimates. `t4g.nano`/`t4g.micro` resource limits have not been load-tested against the combined DII, MTS and isolated parser workload; do not downsize blindly or assume they can host the stack safely.
- **Architecture direction to evaluate:** retain Cloudflare Workers as the edge and evaluate a low-volume serverless AWS origin (separate DII and MTS functions, no always-on EC2, no NAT Gateway, no Metadusk-owned database). The parser must retain a separately enforced, network-disabled and resource-bounded isolation boundary; do not replace it with an in-process parser merely to meet cost. Benchmark cold starts, memory, CPU, timeout, request cost, logs and provider traffic before authorizing any cutover. If that cannot meet the $10 ceiling while preserving the security boundary, keep the service as a private preview or require customer-hosted infrastructure rather than silently exceeding budget.
- **Budget controls:** the account currently has no AWS Budgets configured. AWS Budgets are delayed monitoring/alerts, not a hard spending cap or guaranteed automatic shutdown. No budget, email subscriber, cost action, instance change, or new billable resource was created by this cost review. Configure alerts once a notification destination is supplied; continue to verify spend directly.


## Exact-head CI and release status recheck — 2026-12-07

- **Candidate:** PR #141 is open, non-draft, mergeable and unmerged. Exact branch head: `4166867c8c0edacd0cdc7d899bf57844aa35ecc8`; base: `3ad564d4e7ce71e34fd4963863606c2dca9fbd8a`. Current consolidation size: 437 commits and 133 changed files. The candidate remains subject to full file-by-file and historical ancestry review.
- **Exact-head validation:** Verification platform CI push run `47836433009` completed successfully; Verification platform CI pull-request run `47836438918` completed successfully; Identity GitHub-hosted staging runtime smoke run `47836438749` completed successfully. These are source/CI and synthetic staging checks, not proof that the current source head is deployed to the private AWS host or publicly reachable.
- **Review gate:** the only submitted PR review remains dismissed; no independent approval is recorded. Do not merge until an independent reviewer completes the required review and all repository governance checks pass.
- **Launch gate:** no production origin/compute, verified public edge route, custom Metadusk DNS domain, live approved provider/country routes, privacy/legal acceptance, operational recovery qualification or independent penetration-test sign-off has been established by these CI results. MTS verification remains intentionally fail-closed with zero approved live routes.
- **Cost gate:** the USD $10/month AWS ceiling remains binding. The currently running non-production `t3.small` list-price estimate alone exceeds that ceiling at approximately USD $15.77 per 730-hour month. Do not create production resources or downsize the existing staging host without a security-qualified architecture and explicit operational approval.
- **Change boundary:** this entry records exact-head validation and release status only. No merge, production deployment, provider activation, AWS/Cloudflare/DNS mutation, secret change, database operation or staging shutdown was performed.


## Corrected release and cost checkpoint — 2026-12-07

- **Cost authority correction:** the previously recorded USD $10/month AWS planning ceiling is superseded. The current owner constraint is **USD $0 incremental recurring infrastructure spend**, with the already-running non-production EC2 instance explicitly accepted as the sole existing-cost exception. Do not stop, resize, repurpose or modify that instance under this instruction. Do not create new paid AWS, Cloudflare, database, cache, queue, storage, monitoring, DNS, certificate or third-party infrastructure. Existing free allowances may be used only after account eligibility, limits, security suitability and usage charges are verified. This is a cost constraint, not permission to weaken isolation or release controls.
- **Exact candidate:** PR #141 head is `052f458fc0bdacdb95aaf4f1c8fbe25855ce84e9`, with 440 commits and 134 changed files. Verification run `47839340051` completed all 12 jobs successfully, including Identity Core, service tests/typecheck, CLI/SDK, Compose/container validation, parser seccomp on x86_64/aarch64, MTS isolated production-image qualification, secret/dependency/SBOM checks and the production-release-gate test. These results are exact-head CI evidence, not independent review or live-provider qualification.
- **Review status:** PR #141 remains open and unmerged. The two submitted reviews are dismissed; no current independent approval exists. Request a fresh independent review against this exact head and complete full file-by-file and historical ancestry reconciliation before merge.
- **Public edge status:** the existing Cloudflare Worker has DII and MTS VPC service bindings and workers.dev is enabled at account level, but its latest deployment is dated 2026-12-04. The currently configured worker version is not the latest PR head. Do not expose it as a release for this candidate until its source is reconciled, its origin health is verified and an approved release artifact is deployed.
- **Live service status:** the private staging DII service is healthy. MTS parser readiness is healthy, but MTS verification readiness correctly remains HTTP 503 while `approvedLiveRoutes=0`. No provider/country route may be activated without documented partner-side scope, production credentials, privacy/legal acceptance and explicit release authorization.
- **DII customer cutover:** the customer identity secret remains empty and the customer identity container is not active behind the existing origin. Do not switch the origin until protected customer DB-role/credential/migration workflows, live customer-provider conformance and signer/OIDC checks have succeeded.
- **Execution boundary:** continue resolving repository-owned defects, test gaps, documentation drift and safe staging integration. Do not treat a passing synthetic test as partner approval, legal acceptance, independent penetration-test sign-off or production authorization. No production deployment, public route change, provider activation, secret write, DB migration or existing-EC2 modification is recorded by this checkpoint.
## 2026-12-07 — customer MFA contract correction and Cloudflare edge refresh

- Fixed the customer-database authentication MFA adapter to accept the shared HTTP server's response field as well as its direct code field. The adapter explicitly rejects MFA methods it does not implement rather than interpreting a WebAuthn object as a TOTP code.
- Added regression tests for the HTTP response-field contract and unsupported-method rejection.
- Exact source head 1b53294be4f0c2ff1267f0d16a781a9ac78418fc passed Verification Platform CI run 47840872161: all 12 jobs succeeded, including Identity Core tests, service typecheck/tests, MTS isolated production-image qualification, both parser seccomp architectures, Compose validation, SDK/CLI tests, secret/dependency/SBOM checks and the production-release-gate job.
- Refreshed the Cloudflare metadusk-identity Worker from the reviewed branch's cloudflare-worker.mjs and cloudflare-signing-worker.mjs modules. Deployment version fb0c5f9d-df7a-446e-958e-0ca484381e52 (deployment 22d2b824-1bee-42f9-9d92-15b89f4264c2) is now at 100%.
- Verified after deployment that both existing VPC service bindings remain unchanged: DII_BACKEND and MTS_BACKEND. Confirmed the deployed script contains the MTS cookie boundary, encoded-path rejection and signing-handler integration. No custom-domain route was added; no secret binding exists on this Worker.
- Public workers.dev endpoint responses could not be independently fetched from the current execution environment, so public edge reachability is not claimed. The Worker deployment/control-plane version and bindings are verified.
- The Worker upload did not activate any MTS provider/country route, alter backend services, modify AWS resources, or create new infrastructure spend. MTS verification readiness remains fail-closed until separately approved live coverage exists.
- PR #141 remains unmerged and requires independent review. Passing CI and the Worker refresh do not constitute production launch approval.
## 2026-12-07 — readiness, MFA, contract compatibility and edge deployment

- Fixed customer-database MFA completion to accept the shared HTTP server's response field and explicitly reject unsupported methods; regression tests cover the TOTP response contract.
- Fixed DII delegated identity and metadata provider readiness so a missing provider healthCheck no longer reports healthy. Missing checks now fail readiness; false results remain not-ready and thrown provider failures propagate to the readiness boundary.
- Preserved the historical customer OAuth/OIDC state contract version at 1.2.0 instead of downgrading it to 1.1.0. Updated the contract tests, conformance expectation, integration documentation and synthetic staging fixture.
- The exact source head 9bcb4c8205309ea4dbc20f9d198636486292bed4 passed Verification Platform CI push run 47842724766 and pull-request run 47842736644. Both include all 12 jobs and the production-release-gate job. Identity GitHub-hosted staging smoke run 47842736486 passed both synthetic provider/HTTP and first-party PostgreSQL integration jobs.
- Cloudflare Worker deployment version fb0c5f9d-df7a-446e-958e-0ca484381e52 (deployment 22d2b824-1bee-42f9-9d92-15b89f4264c2) is deployed at 100%. The DII_BACKEND and MTS_BACKEND VPC service bindings were verified unchanged. The deployed script contains the MTS cookie boundary, encoded-path rejection and signing-handler integration. No custom-domain route or secret binding was added.
- Public workers.dev health responses remain unverified from the current execution environment; no public reachability claim is made. The Worker deployment and control-plane bindings are verified.

## Historical PR #64/#65 source-lineage reconciliation

- PR #64 is closed/merged at 922068f353e59eec6ab082001390eac4cc45af12; PR #65 is closed/merged at 38f5698c862a47683205c414a1337a64ca5dba64. GitHub compare confirms neither historical merge commit is an ancestor of the current unified PR head. The current branch therefore contains selective source ports, not direct merge ancestry.
- The current branch contains the TradeMate PostgreSQL rate-limiter and metadata adapters plus their tests. Reviewed source deltas include explicit PostgreSQL TLS server-name support and metadata readiness checks for all six required tables. The customer-owned metadata/OAuth contract is maintained in the current provider interfaces and versioned tests.
- The old Lambda/SigV4 gateway and long-lived AWS-key approach remain excluded, consistent with the unified PR architecture. The historical source ancestry is identified; full semantic review of every historical file and all excluded paths remains part of independent PR review.
- No provider/country route was activated, no AWS resource or secret was changed, and no production DII customer cutover was performed.
## 2026-12-07 — Cloudflare signer secret audit

- Read-only Cloudflare control-plane inspection confirms the `metadusk-identity` Worker has the `DII_BACKEND` and `MTS_BACKEND` VPC service bindings and the `metadusk` workers.dev subdomain.
- The Worker secret-binding API currently returns an empty list. In particular, `MDI_SIGNING_KEYS_JSON` and `MDI_SIGNER_SHARED_SECRET` are not provisioned. Therefore the newly deployed internal Ed25519 signing handler is present in code but is not operationally configured; `/internal/signing/v1/health` cannot report ready and remote signing must remain unavailable.
- The DII remote-signing client separately requires `IDENTITY_SIGNER_URL`, `IDENTITY_SIGNER_SHARED_SECRET`, and `IDENTITY_SIGNING_PUBLIC_KEYS_JSON` in the DII backend runtime. No production DII runtime exists yet to receive that matching configuration. Do not configure only the Worker side.
- No secret values were created, read, printed, rotated, or changed. No private key was generated or placed in Git. This is an explicit readiness finding, not a production launch claim.


## Exact-head launch checkpoint — 2026-12-07 (fd3dfc2)

- **Candidate source:** `fd3dfc2b76862bf73ace9aa0d4a5cf298e29a8d1` on `integration/dii-mts-unified-pr`, associated with PR #141. This is the source SHA qualified by the runs below; do not transfer the result to a later commit without rerunning checks.
- **Verification Platform CI:** pull-request run #4633 (`47881567623`) completed successfully. All 12 jobs passed: Identity Core/PostgreSQL integration, service typecheck/tests, SDK and CLI builds/tests, Compose validation, MTS isolated production-image qualification, parser seccomp on x86_64 and aarch64, secret/dependency/SBOM checks, and the production-release-gate job.
- **Identity staging runtime smoke:** run #1195 (`47881567377`) completed successfully. Both synthetic provider/HTTP smoke and first-party PostgreSQL account-security integration jobs passed. This is GitHub-hosted synthetic staging evidence, not live customer-provider or production-host evidence.
- **Review gate:** PR #141 remains open and unmerged. Its four recorded reviews are dismissed and there are no inline review threads; no active independent approval is recorded. Full file-by-file review and historical PR #64/#65 semantic reconciliation remain required.
- **DII first-party persistence:** the currently implemented first-party Metadusk account-security service still relies on PostgreSQL transactions/locks. Customer-owned PostgreSQL mode is supported with read-only migration verification and TLS CA configuration, but this does not establish first-party database-free durable account security. Do not switch to process-local ephemeral storage as a substitute.
- **Remote signing:** the Cloudflare Worker has no signing secret bindings, and the DII runtime has not completed a remote signer round trip. Keep the local signer active; remote signing is not launch-qualified.
- **MTS live readiness:** the non-production catalogue-only MTS profile remains intentionally not ready for real verification while no approved live provider routes are configured. Parser isolation CI success is not partner/provider qualification.
- **Customer/provider and governance:** actual TradeMate customer DB role/migration/provider conformance, provider/country scope evidence, privacy/legal acceptance, operational ownership/recovery qualification and independent security assessment remain open.
- **Public edge and production:** the Worker control-plane deployment/bindings are known, but public endpoint reachability and production origin readiness have not been independently established. No production deployment or public live verification route is authorized by these CI results.
- **Cost and change boundary:** no incremental recurring infrastructure spend is authorized. No new paid resources, secret writes, database migrations, production deployment, merge, provider activation or existing-EC2 modification is implied by this checkpoint.
- **Release decision:** source validation is green; production launch remains blocked by the items above. A controlled non-production demonstration is the safe current release target.


## 2026-12-07 — current unified staging checkpoint (632a208)

- **Exact PR head:** `632a208a20739e04c2191820242447a3b5ae2649`. GitHub reports Verification Platform CI run `47770751626` and Identity staging runtime smoke run `47770751613` completed successfully. These checks apply to this exact PR head; they do not replace live customer-provider qualification or independent review.
- **Latest code-bearing source:** `c8e7da6e955527c2a9efc48646e9715bedf2e96e` passed Verification Platform CI run `47770208939` (12 jobs) and staging runtime smoke run `47770209043` (2 jobs). The later `632a208` checkpoint is documentation-only according to the PR record.
- **MTS staging:** catalogue-only API/parser runtime is running on the existing non-production host from source `540e30a22b03117d52eb7607da11754b25066085`. Liveness, readiness and parser readiness return 200; verification readiness remains 503 by design with zero approved live routes. The API has no published host port; parser isolation uses `network=none` and a 16 MiB tmpfs IPC volume. The runtime is not attached to Cloudflare.
- **DII staging:** the existing first-party identity container and origin remain active. The customer-mode image has been built but its container has not been started; the customer secret is still an empty JSON object, so no customer env file was installed. Do not cut over the DII origin until customer DB roles/migrations, live adapter conformance and signer checks pass.
- **TradeMate database path:** private VPC peering, restricted reciprocal routes/security-group access and PostgreSQL TLS 1.3 certificate/hostname verification are recorded as successful. The three protected TradeMate staging workflows (role bootstrap, migrator credential setup, then reviewed DB migration) remain prerequisites; no assumption is made that they have run. Afterward, rerun the secret installer and actual customer authentication, metadata, rate-limiter and KMS-signing conformance.
- **Signing:** dedicated Ed25519 KMS keys and DII-only role are present in staging, but actual remote signing round-trip and customer runtime qualification remain outstanding. Do not attach signing authority to the shared MTS role or switch away from the existing local signer before end-to-end proof.
- **Governance:** PR #141 remains open and unmerged. Recorded reviews are dismissed and there is no independent approval or inline review thread. Full file-by-file review, historical lineage reconciliation, privacy/legal acceptance, operational ownership and explicit production authorization remain required.
- **Cost/change boundary:** USD $0 incremental recurring infrastructure spend remains binding; the existing non-production EC2 instance is the sole accepted existing-cost exception. No new paid infrastructure, secret write, database migration, customer-profile cutover, Cloudflare route change or production deployment is authorized by this checkpoint.
