# Launch acceleration — 100+ item implementation workstream

**Purpose:** close the standalone Metadusk Identity / Metadusk Trust Services launch path without pulling future MIVC products or TradeMate integration into the critical path.

**Current baseline (2026-12-06):** PR #141 is the active unified DII/MTS consolidation candidate; it remains open, draft and unmerged. Candidate head is being updated with the project owner's confirmation that MTS/Smile ID approval has been granted. This confirmation does not by itself prove partner-side country/product enablement, production credentials, DII backend readiness, independent security sign-off, or final release authorization. Production startup remains deliberately blocked; no country or provider route is activated.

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
