# Unified DII + MTS Pull Request Consolidation Ledger

Status: Active consolidation record; not a merge approval
Repository: Iamgetty/metadusk-identity
Branch: integration/dii-mts-unified-pr
Base: main at branch creation; verify exact SHA before each integration
Created: 2026-12-06

This is the canonical working record for consolidating the open DII/MTS pull requests into one reviewed integration PR. Update it whenever a PR, review, decision, test, branch head or integration result changes. Do not rely on chat history as the project record.

## 1. Binding architecture decisions

### DII — Digital Identity Infrastructure

- DII must operate without requiring a database.
- A client's own database is an optional integration. The client owns its database, schema, credentials, identity data, sessions, metadata, backups, retention and availability.
- DII must also work in its database-free configuration. The chosen provider/delegation contract determines the authority for identity/session/metadata/protocol state. Never silently fall back to a Metadusk-owned DB or process-local state where durable customer authority is required.
- A PostgreSQL driver/adapter does not prove that DII requires a Metadusk database. Distinguish a driver for an optional client-owned DB, an optional development/test adapter, and a Metadusk-owned database.
- Do not make first-party PostgreSQL authority mandatory through docs, runtime guards, release gates, Docker/Compose, CI, migrations or env templates unless the owner explicitly changes the architecture.
- A TradeMate-specific customer adapter is an optional integration example, not a default DII dependency. Never use TradeMate infrastructure or credentials as Metadusk infrastructure.
- Delegated customer-provider mode and database-free operation must remain supported. Customer-database mode is optional, never universal.
- Any stateful capability must declare its authority and consistency semantics. Do not replace a DB with Redis, KV, D1, DynamoDB, object storage, queues, filesystem state or another hidden persistence service without explicit approval.

### MTS — Metadusk Trust Services

- MTS remains database-free and must not retain customer identities, credentials, sessions, MFA secrets, verification evidence, provider payloads, screening results or transaction payloads.
- MTS processes verification requests transiently. Customers own durable attempts, correlation, retention, deletion, audit, appeals and final business decisions.
- Do not add a DB, cache, queue, evidence/result store or retry ledger to MTS.
- Parser isolation/readiness must fail closed when the required isolated parser boundary is absent or insecure.

### Cross-service rules

- No production activation, provider activation, Cloudflare/AWS mutation, IAM change, paid resource, secret change or deployment is implied by this code/documentation consolidation.
- Green CI is not merge authorization. Preserve branch protection and independent review; do not describe self-approval as independent approval.
- Never use Render for current checks; current Metadusk checks are Cloudflare and AWS. Do not use AppDeploy.
- Do not touch TradeMate infrastructure, credentials, domains or databases.
- Tie factual status claims to exact SHAs and timestamps.

## 2. Live open PR inventory — snapshot 2026-12-06

GitHub search returned the following 21 original PRs as open (22 open PRs including consolidation PR #141). Re-fetch state and exact head before integration.

| PR | Title | Head branch | Head SHA | Base | Commits / files | Disposition |
|---|---|---|---|---|---|---|
| [#140](https://github.com/Iamgetty/metadusk-identity/pull/140) | MTS isolated parser readiness | security/mts-parser-socket-readiness | e4946ae32bbbb812a185b5d268269b762b14ecce | main | 3 / 3 | Candidate; readiness endpoint and private AF_UNIX socket checks; inspect full source and tests. |
| [#139](https://github.com/Iamgetty/metadusk-identity/pull/139) | DII production migration verification | security/dii-production-migration-verification | 47644cebe1e33837e82226fdc987a457af41a1a0 | main | 8 / 3 | Read-only migration checksum verifier may apply to optional client-DB adapter only. Mandatory first-party PostgreSQL production gate conflicts with DII optional-DB architecture; redesign. |
| [#138](https://github.com/Iamgetty/metadusk-identity/pull/138) | DII Cloudflare Access JWT signatures | security/verify-cloudflare-access-jwt-signature | 4b15107767156af674c57aca5f27d5b42e7225a9 | main | 14 / 5 | Candidate security fix: RS256 signature verification, JWKS caching/rotation, claims, fail-closed outage handling. Re-review exact head. |
| [#137](https://github.com/Iamgetty/metadusk-identity/pull/137) | MTS database-free runtime guard | security/mts-database-free-runtime-guard | 6f9fdf7c1044d29e122886c6520a2ea10af6d797 | main | 4 / 2 | Candidate; checks MTS manifest, lockfile and imports for DB clients/drivers/ORMs. Review guard coverage. |
| [#135](https://github.com/Iamgetty/metadusk-identity/pull/135) | DII first-party/delegated profile docs | docs/dii-first-party-authority-profile | 61b1061a87f16489f17f95df5dc47fee6052d337 | main | 1 / 1 | Do not merge as-is. Rewrite to state client DB is optional and DII works without one; remove any mandatory first-party PostgreSQL premise unless explicitly approved. |
| [#134](https://github.com/Iamgetty/metadusk-identity/pull/134) | Dec 6 launch evidence | docs/current-launch-evidence-2026-12-06 | 8f5990137a3d2217df3c92fc803319feb995bfa8 | main | 9 / 1 | Reconcile dated evidence. Remove absence of DII-owned DB as blocker. Revalidate all time-sensitive Cloudflare/AWS/MTS/Smile ID claims. |
| [#123](https://github.com/Iamgetty/metadusk-identity/pull/123) | MTS customer-owned source resolver boundary | docs/mts-customer-source-resolution-boundary | f26485a58fe5da6094617993896c7f21ed35a2c4 | main | 4 / 1 | Proposed signed tenant-bound resolver. Design only; privacy/security review; no persistence or raw ID fields in public request. |
| [#119](https://github.com/Iamgetty/metadusk-identity/pull/119) | MTS read-only production host qualification | release/mts-production-host-qualification | 577d6a2642173d247f61bd49c3b501e4f89dbceb | main | 7 / 2 | Candidate evidence docs/scripts only after current infrastructure and authorization revalidation. |
| [#120](https://github.com/Iamgetty/metadusk-identity/pull/120) | MTS production topology proposal | release/mts-production-deployment-proposal | 61c6f5affba189586776c889a72d42caa9763bb8 | main | 10 / 1 | Design proposal only; egress/operator access/cost gates unresolved; no infrastructure changes. |
| [#132](https://github.com/Iamgetty/metadusk-identity/pull/132) | MTS restricted non-production operator | security/mts-restricted-operator-proposal | 74b53092bc837341374cd5f06a74b47e564607ad | main | 5 / 1 | Proposal only. SSM command-output wildcard permission is a material shared-account risk; do not deploy as-is. |
| [#136](https://github.com/Iamgetty/metadusk-identity/pull/136) | Shared-host Access assertion forwarding test | test/shared-host-access-assertion-forwarding | 844af209a71996fa7006465c472dd962b219c083 | main | 2 / 1 | Candidate test: Worker preserves Cf-Access-Jwt-Assertion to DII token endpoint. |
| [#45](https://github.com/Iamgetty/metadusk-identity/pull/45) | Parser/document assurance | assurance/run1-batch04-parser-document-assurance | 814e60f6e0ef235900c0218101d82fd467e40802 | main | 2 / 2 | Stale branch. Comment says workflow filter change already superseded on main. Do not merge wholesale; reconcile only still-valid report delta. |
| [#62](https://github.com/Iamgetty/metadusk-identity/pull/62) | Customer-owned DB authentication mode | feature/customer-database-authentication-mode | 584cac0ec42f3986a1f328db112af62ad69f7844 | release/run3-batch12-controlled-rollout | 74 / 21 | Optional customer-owned PostgreSQL adapter, not Metadusk DB. Verify test seam fix, TLS/tenant/role/function security and full database-free DII profile. Stacked on stale release base. |
| [#63](https://github.com/Iamgetty/metadusk-identity/pull/63) | Zero-cost Lambda sandbox gateway | sandbox/zero-cost-lambda-runtime | 922068f353e59eec6ab082001390eac4cc45af12 | feature/customer-database-authentication-mode | 60 / 32 | Stacked on #62. Blocked: long-lived AWS access/secret keys in Worker secrets; Function URL network reachable. Require short-lived/federated auth, least privilege and end-to-end qualification. #64/#65 are integrated into this branch but do not clear blocker. |
| [#66](https://github.com/Iamgetty/metadusk-identity/pull/66) | Cloudflare remote Ed25519 signer | feature/cloudflare-remote-ed25519-signer | 4fc258b198c3d8825293160ed41453f1f522b794 | feature/trademate-customer-metadata-store | 50 / 23 | Stacked remote signer. Review finding: returned signature was not locally verified against active public JWK and exact signing input. Verify latest fix; never trust signature length alone. |
| [#61](https://github.com/Iamgetty/metadusk-identity/pull/61) | First-party identity and account security | batch1/metadusk-first-party-authority | 779d74d1d813590c2ce85bbdb8283ba4d782531b | release/run3-batch12-controlled-rollout | 119 / 57 | Large historical branch, stale/diverged. Do not merge wholesale. Extract only features approved under current DII boundaries; reconcile MAS ownership and no-required-DB model. |
| [#52](https://github.com/Iamgetty/metadusk-identity/pull/52) | Independent production assessment protocol | assessment/run3-batch11-independent-production-assessment | bdffc16e59f8ddead38cf76d84a9ce5cebb7a170 | main | 1 / 1 | Process/evidence document, not an actual independent assessment. |
| [#49](https://github.com/Iamgetty/metadusk-identity/pull/49) | Customer provider integration assurance | integration/run2-batch08-customer-provider-assurance | 63b9da639dda94a9fcf9bf2f6d24bb6cc0e94f6c | main | 1 / 1 | Assurance report; provider conformance, privacy/legal and recovery evidence remain distinct gates. |
| [#56](https://github.com/Iamgetty/metadusk-identity/pull/56) | Cloudflare Worker HTTP bridge preflight | cloudflare/worker-http-bridge-preflight | 2451e5414647b98078178aabd147bf39397b4bd1 | release/run3-batch12-controlled-rollout | 4 / 3 | Compatibility preflight only; Worker intentionally fail-closed/not-ready, not live DII runtime. Stale release base; selective review. |
| [#33](https://github.com/Iamgetty/metadusk-identity/pull/33) | No-persistence qualification gaps | audit/post-merge-no-persistence-qualification | 1ce2eb7a1900a5510405bc147e8479ad0a033b22 | main | 1 / 1 | MTS static review report only; does not prove live privacy/runtime behavior. |
| [#25](https://github.com/Iamgetty/metadusk-identity/pull/25) | Release gate reconciliation | docs/post-merge-release-gate-status | b39852c2eb8e720b972e66e9f66b8c0136e89fea | main | 1 / 1 | Historical release-gate correction; recheck current rulesets and branch protection. |

## 3. Review findings and comments to preserve

- PR #45: a top-level comment says workflow-trigger changes are superseded on current main; branch stale; do not merge wholesale.
- PR #62: review found test seam mismatch. Factory ignored injected readFileImpl/poolFactory, risking real filesystem read and real pg pool in tests. Author said readFileImpl injection was added and PoolClass retained. Verify latest head.
- PR #63: review found long-lived AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY in Worker secrets and publicly reachable Function URL. Author explicitly held PR in draft until short-lived/federated invocation and least privilege replace static keys. #64/#65 do not clear this.
- PR #66: review found remote signer checked kid and base64url length only, not Ed25519 signature locally against active public JWK and exact signing input. Verify fix and add invalid-signature regression test.
- PR #120/#132: operator access proposals retain unresolved account isolation, wildcard SSM output-read permission, egress and audit/retention concerns. #132 records IAM simulation and says not to deploy human operator role with wildcard in shared account.
- PR #134: dated evidence incorrectly lists missing DII production PostgreSQL as a blocker under the earlier first-party profile interpretation. Under current owner instruction, absence of a DII-owned DB is not a blocker. Revalidate every time-sensitive infrastructure observation.

## 4. Branch topology warnings

GitHub compare against main at inventory time:
- #61 branch: diverged, 18 ahead / 81 behind.
- #62 branch: diverged, 81 ahead / 182 behind.
- #63 branch: diverged, 128 ahead / 182 behind.
- #66 branch: diverged, 184 ahead / 182 behind.
- release/run3-batch12-controlled-rollout: diverged, 8 ahead / 40 behind.

These are compare metadata, not a statement that all commits are unique or should be merged. Do not merge stale branches wholesale. Re-fetch all refs before use.

## 5. Consolidation process

1. Re-fetch main SHA, every PR state/head/base, commits, changed-file patches, comments, reviews, inline threads and exact-head workflow results.
2. For every changed file classify: carry forward, rewrite, superseded, blocked, or historical evidence only.
3. Integrate by reviewed capability, not by merging stale branches.
4. Preserve provenance: original PR, exact source head SHA, source commits, review findings and integrated commit.
5. Rewrite DII documentation to accurately distinguish optional customer-owned DB integration from database-free DII operation. A client DB is optional; DII must work without one.
6. Ensure optional client DB mode is not a required package/config/deployment gate. Test database-free mode end-to-end without DB driver, DB URL, migrations or DB service. Separately test optional client DB mode with synthetic fixtures.
7. Keep MTS database-free and transient; retain dependency/runtime guards.
8. Correct release docs: absence of DII-owned DB is not a blocker. Keep MTS, provider, security, legal and operational blockers separate.
9. Review #63 static credential blocker and #66 signature-verification finding before considering those capabilities.
10. Reconcile #119/#120/#123/#132 proposals and accurately mark design-only/non-deployed status.
11. Run full tests, typecheck, security/SBOM/secret scans, lockfile checks, container/Compose qualification and exact-head GitHub Actions.
12. Open one consolidated draft PR from this branch to main, linking every source PR. Do not close original PRs until consolidated PR is accepted and merged.
13. No merge/deployment without owner approval and required independent review.

## 6. What is saved

This ledger is the canonical index. GitHub retains immutable PR/commit/patch/comment/review/workflow history. This file must keep exact source heads and link to that history. Append dated corrections; never silently overwrite earlier decisions. Update it at every work session.

## 7. Outstanding checklist

- [ ] Re-fetch current main and all 21 original PR heads/statuses.
- [ ] Inspect full changed-file patches in per-file slices; earlier large patch output was truncated and is not a complete line-by-line review.
- [ ] Capture missing comments/reviews/threads for #61, #52, #49, #56, #33 and #25.
- [ ] Trace ancestry and commits of #61/#62/#63/#64/#65/#66.
- [x] Verify #62 test seam injection and customer DB adapter isolation through source review and synthetic tests; independent security review remains required.
- [ ] Verify/fix #66 local cryptographic signature validation.
- [ ] Redesign or exclude #63 until federated/short-lived gateway auth is qualified.
- [ ] Rewrite #135 and reconcile #134 with optional-client-DB/database-free DII.
- [x] Inspect #139 and exclude mandatory first-party PostgreSQL production migration gate; optional adapter-only verifier is not yet required.
- [x] Integrate #136/#137/#138/#140 selectively and validate with exact-head CI.
- [x] Reconcile #119/#120/#123/#132 as read-only artifact/proposals; no deployment or IAM/host mutation.
- [x] Reconcile #25/#33/#49/#52 historical evidence; #45 workflow change is superseded and not merged.
- [x] Add endpoint-by-endpoint DII database-free and optional customer DB state-authority matrix.
- [x] Add unified DII/MTS architecture contract, repository AGENTS.md continuity rules and dated consolidation ledger.
- [ ] Run full exact-head CI and independent review.
- [ ] Open one consolidated draft PR; keep originals open until accepted/merged.

## 8. Session log

### 2026-12-06 — initial consolidation inventory

- GitHub search returned 20 open PRs listed above.
- Metadata fetched for all 21: titles, state, base/head branches, head SHAs, commit counts and changed-file counts.
- Patches fetched for all 21; major patches reviewed at summary level. Some large patch output was truncated and must be fetched in file-specific slices before claiming line-by-line review complete.
- Reviews, inline threads and top-level comments fetched for #140, #139, #138, #137, #135, #134, #123, #119, #120, #132, #136, #45, #62, #63 and #66. Remaining #61, #52, #49, #56, #33 and #25 still need capture.
- #62 test seam issue and author follow-up captured. #63 static AWS key blocker captured. #66 local signature-verification finding captured.
- No PR merged or closed. No production infrastructure changed.
- Created integration branch from main. This ledger is the first durable record on that branch.


### 2026-12-06 — durable architecture correction and documentation pass

- Created owner-directed architecture contract: docs/architecture/DII-MTS-DATABASE-OWNERSHIP-AND-OPERATING-MODES.md.
- Updated README.md, architecture/mivc-architecture-and-service-boundaries.md, services/digital-identity-infrastructure/README.md and docs/operations/FINALIZATION-AND-LAUNCH-ROADMAP.md to state that DII operates without a database and customer-owned DB integration is optional.
- Updated apps/identity-core/deploy/SELF-HOSTED.md to mark the Metadusk first-party PostgreSQL profile and its separate Compose profile as legacy/non-default pending explicit review. No runtime code or environment templates were deleted or activated.
- Consolidation branch current head after these documentation commits: f4f4dbfa9d2f224ca023f3dfdc749663aacc1069.
- Additional PR review data captured: #61 has a historical scope-blocker review saying its first-party PostgreSQL authority must not merge into the delegated release without explicit owner scope approval. #45 has a stale-branch comment. #62 has a test-injection finding and author follow-up. #63 has the long-lived AWS key blocker. #66 has the local Ed25519 signature verification finding.
- PR #66 latest source still returns the remote signature after checking only kid and base64url length; local cryptographic verification is not present in the fetched head. Keep blocked until fixed and tested.
- PR #63 latest Worker gateway source still requires AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY as environment values and signs Lambda Function URL requests with them. Keep blocked; do not integrate as-is.
- No PR merged or closed. No production infrastructure changed. Documentation updates are on the integration branch only.


### 2026-12-06 — consolidation PR opened and selective feature integration

- Opened draft consolidation PR #141: https://github.com/Iamgetty/metadusk-identity/pull/141
- Current consolidation branch: integration/dii-mts-unified-pr. Latest verified branch/PR head at this note: 2d0855d11e887403c1ec2383d40dd765518ad884. Re-fetch before relying on this SHA.
- PR #141 is draft, open, unmerged, and targets main. Original PRs remain open.
- PR #62 optional customer-database authentication mode was ported selectively: customer auth provider contract, TradeMate reference adapter, tests, password-hash compatibility, self-hosted preflight, Docker adapter packaging and graceful provider lifecycle. The current main entrypoint was restored as the integration base and the optional customer DB mode was added without removing the existing first-party account-security or AWS workload OIDC code. DII's own persistence remains memory in customer modes.
- The DII MFA route now supports both the existing /v1/sessions/mfa path and the documented /v1/sessions/mfa/verify path. AuthenticationService accepts the object-based and legacy argument forms so existing account-security behaviour remains compatible.
- The optional TradeMate customer-owned metadata and rate-limiter adapters from the #63/#66 feature lineage were ported selectively with their synthetic tests. The #63 Lambda gateway and static AWS key design were not ported.
- PR #66 remote Ed25519 signer and signing Worker modules/tests/runbook were ported selectively. The provider now checks canonical 64-byte Ed25519 signature encoding and verifies the signature locally against the configured active public JWK and exact signing input. A forged-signature regression test was added. The signing route was added to the existing shared DII/MTS Cloudflare Worker without replacing its service routing with the PR #63 Lambda gateway.
- PR #66 graceful shutdown was improved to attempt all cleanup functions even when one provider cleanup fails; DII now closes customer auth, metadata, rate-limiter and signing provider integrations where supported.
- Added explicit DII database-free runtime integration test: with no database URLs and no customer DB module configured, the process starts, becomes ready and successfully registers a synthetic identity.
- First complete CI run for PR #141 exact head de06151597ac88346983ae71f2fda4b95388eef7 (run 47633244798) completed successfully: Identity Core tests, service typecheck/tests, MTS production-image isolated runtime qualification, container/Compose validation, SDK/CLI tests, DII/MTS SDK typechecks, x86_64 and aarch64 parser seccomp checks, secret/dependency/SBOM checks, and aggregate production-release gate all passed.
- The later env-example-only commit 2d0855d11e887403c1ec2383d40dd765518ad884 occurred after that successful run; exact-head checks for this later commit must be re-confirmed.
- The PR currently contains 57 changed files and 72 commits at the last metadata read. It remains a draft and must not merge until exact-head CI, complete review, independent approval and the remaining architecture/PR reconciliation are complete.
- No original PR was closed or merged. No production infrastructure, secrets, IAM, Cloudflare configuration, provider activation or deployment was changed.


### 2026-12-06 — continuity instructions and exact-head validation note

- Added root AGENTS.md. It instructs future contributors/agents to read this ledger and the DII/MTS architecture contract before any work, and records the non-negotiable DII optional-client-DB/database-free and MTS zero-database rules.
- Added comments to apps/identity-core/deploy/identity.env.example showing the optional TradeMate metadata and distributed rate-limit adapter module paths; this is documentation/configuration guidance only.
- Current PR #141 head after these commits must be re-fetched before further changes. PR remains draft/open/unmerged.
- Full CI run 47633244798 passed at code head de06151597ac88346983ae71f2fda4b95388eef7. It included Identity Core tests (including the new database-free runtime registration test and customer DB MFA tests), service typecheck/tests, MTS production image isolated qualification, Compose/container validation, SDK/CLI, parser seccomp on both architectures, secret/dependency/SBOM and aggregate release gate.
- A later run at b9ab803cbebdc766346fd97c1a16b3964d89f94c passed the Identity Core, SDK/CLI, container, parser x86_64, secret/dependency/SBOM, synthetic-provider runtime smoke and first-party account-security integration checks. Service typecheck and MTS image qualification were cancelled by workflow concurrency; the aggregate release gate consequently failed on cancelled dependencies. The documentation-only AGENTS/env-example/ledger updates after the earlier full green run do not alter runtime source, but exact-head green checks remain a pre-merge requirement.
- No original PRs were closed or merged. No infrastructure, secrets, IAM, Cloudflare configuration, provider activation or deployments changed.


## 9. Exact changed-file inventory from original PR patches

The following paths were read from each original PR's patch metadata. GitHub remains the immutable source for the complete patch text and commit history; this index preserves the changed-file scope so a future review does not need to rediscover it.

### PR #140
- apps/verification/scripts/qualify-container-runtime.mjs
- apps/verification/src/server.ts
- apps/verification/test/server.test.mjs

### PR #139
- apps/identity-core/src/index.mjs
- apps/identity-core/src/migrations.mjs
- apps/identity-core/test/migrations.test.mjs

### PR #138
- apps/identity-core/docs/RESEND-EMAIL-RELAY.md
- apps/identity-core/src/aws-workload-oidc.mjs
- apps/identity-core/src/http-server.mjs
- apps/identity-core/test/aws-workload-oidc-http.test.mjs
- apps/identity-core/test/aws-workload-oidc.test.mjs

### PR #137
- apps/verification/package.json
- apps/verification/scripts/verify-no-persistence-dependencies.mjs

### PR #135
- docs/operations/FINALIZATION-AND-LAUNCH-ROADMAP.md

### PR #134
- docs/release/CURRENT-LAUNCH-EVIDENCE-2026-12-06.md

### PR #123
- apps/verification/CUSTOMER-SOURCE-RESOLUTION-BOUNDARY.md

### PR #119
- apps/verification/deploy/ssm/MTS-Production-Host-Qualification-Document.json
- apps/verification/src/production-host-qualification-document.test.ts

### PR #120
- apps/verification/deploy/MTS-PRODUCTION-DEPLOYMENT-PROPOSAL.md

### PR #132
- apps/verification/docs/MTS-RESTRICTED-OPERATOR-ACCESS-PROPOSAL.md

### PR #136
- apps/identity-core/test/cloudflare-worker.test.mjs

### PR #45
- .github/workflows/verification-platform.yml
- docs/audits/RUN-1-BATCH-04-PARSER-DOCUMENT-ASSURANCE.md

### PR #62
- .gitleaksignore
- README.md
- apps/identity-core/Dockerfile
- apps/identity-core/adapters/trademate-customer-database-auth.mjs
- apps/identity-core/deploy/CUSTOMER-DATABASE-AUTHENTICATION.md
- apps/identity-core/deploy/CUSTOMER-PROVIDER-INTEGRATION.md
- apps/identity-core/deploy/SELF-HOSTED.md
- apps/identity-core/deploy/identity.env.example
- apps/identity-core/scripts/self-hosted-preflight.mjs
- apps/identity-core/src/customer-database-authentication.mjs
- apps/identity-core/src/http-server.mjs
- apps/identity-core/src/index.mjs
- apps/identity-core/src/passwords.mjs
- apps/identity-core/src/runtime-lifecycle.mjs
- apps/identity-core/test/customer-database-authentication.test.mjs
- apps/identity-core/test/http-observability.test.mjs
- apps/identity-core/test/runtime-lifecycle.test.mjs
- apps/identity-core/test/self-hosted-operations.test.mjs
- apps/identity-core/test/self-hosted-preflight.test.mjs
- apps/identity-core/test/trademate-customer-database-auth.test.mjs
- docs/operations/FINALIZATION-AND-LAUNCH-ROADMAP.md

### PR #63
- .github/workflows/identity-staging-runtime.yml
- .gitleaksignore
- apps/identity-core/Dockerfile
- apps/identity-core/certs/README.md
- apps/identity-core/deploy/.env.sandbox.example
- apps/identity-core/deploy/CLOUDFLARE-EDGE-GATEWAY.md
- apps/identity-core/deploy/CUSTOMER-PROVIDER-INTEGRATION.md
- apps/identity-core/deploy/LAMBDA-EVENT-FUNCTION.md
- apps/identity-core/deploy/SELF-HOSTED.md
- apps/identity-core/deploy/TRADEMATE_SANDBOX_GATE.md
- apps/identity-core/deploy/ZERO-COST-SANDBOX-DEPLOYMENT.md
- apps/identity-core/deploy/build-lambda-zip.sh
- apps/identity-core/scripts/self-hosted-preflight.mjs
- apps/identity-core/src/aws-sigv4.mjs
- apps/identity-core/src/cloudflare-worker.mjs
- apps/identity-core/src/customer-metadata-store-conformance.mjs
- apps/identity-core/src/customer-metadata-store.mjs
- apps/identity-core/src/http-server.mjs
- apps/identity-core/src/index.mjs
- apps/identity-core/src/runtime-lifecycle.mjs
- apps/identity-core/src/trademate-postgres-metadata-store.mjs
- apps/identity-core/src/trademate-postgres-rate-limiter.mjs
- apps/identity-core/test/aws-sigv4.test.mjs
- apps/identity-core/test/cloudflare-worker.test.mjs
- apps/identity-core/test/customer-metadata-registry-conformance.test.mjs
- apps/identity-core/test/customer-metadata-store-conformance.test.mjs
- apps/identity-core/test/customer-metadata-store.test.mjs
- apps/identity-core/test/fixtures/github-staging-providers.mjs
- apps/identity-core/test/runtime-lifecycle.test.mjs
- apps/identity-core/test/self-hosted-preflight.test.mjs
- apps/identity-core/test/trademate-postgres-metadata-store.test.mjs
- apps/identity-core/test/trademate-postgres-rate-limiter.test.mjs

### PR #66
- .github/workflows/identity-lambda-package.yml
- apps/identity-core/adapters/trademate-customer-database-auth.mjs
- apps/identity-core/deploy/.env.sandbox.example
- apps/identity-core/deploy/CUSTOMER-DATABASE-AUTHENTICATION.md
- apps/identity-core/deploy/TRADEMATE_SANDBOX_GATE.md
- apps/identity-core/deploy/build-lambda-zip.sh
- apps/identity-core/src/cloudflare-remote-signing-provider.mjs
- apps/identity-core/src/cloudflare-signing-worker.mjs
- apps/identity-core/src/cloudflare-worker.mjs
- apps/identity-core/src/customer-identity-provider.mjs
- apps/identity-core/src/index.mjs
- apps/identity-core/src/managed-signing-key-store.mjs
- apps/identity-core/src/runtime-lifecycle.mjs
- apps/identity-core/src/trademate-postgres-metadata-store.mjs
- apps/identity-core/test/cloudflare-remote-signing-provider.test.mjs
- apps/identity-core/test/cloudflare-signing-worker.test.mjs
- apps/identity-core/test/customer-identity-provider.test.mjs
- apps/identity-core/test/fixtures/github-staging-providers.mjs
- apps/identity-core/test/runtime-lifecycle.test.mjs
- apps/identity-core/test/signing-key-provider-conformance.test.mjs
- apps/identity-core/test/trademate-customer-database-auth.test.mjs
- apps/identity-core/test/trademate-postgres-metadata-store.test.mjs
- docs/security/ed25519-key-rotation-runbook.md

### PR #61
- .github/workflows/identity-staging-runtime.yml
- .gitleaksignore
- README.md
- apps/identity-core/README.md
- apps/identity-core/deploy/SELF-HOSTED.md
- apps/identity-core/deploy/identity-metadusk.env.example
- apps/identity-core/deploy/identity.metadusk.env.example
- apps/identity-core/migrations/0008_first_party_account_security.sql
- apps/identity-core/migrations/0009_account_security_rate_limits.sql
- apps/identity-core/migrations/0010_mfa_totp_replay_protection.sql
- apps/identity-core/scripts/self-hosted-preflight.mjs
- apps/identity-core/src/authentication-service.mjs
- apps/identity-core/src/first-party-account-security.mjs
- apps/identity-core/src/http-server.mjs
- apps/identity-core/src/identity-service.mjs
- apps/identity-core/src/index.mjs
- apps/identity-core/src/permissions.mjs
- apps/identity-core/src/postgres-account-security-rate-limiter.mjs
- apps/identity-core/src/postgres-persistence.mjs
- apps/identity-core/src/runtime-lifecycle.mjs
- apps/identity-core/test/first-party-account-security.postgres.test.mjs
- apps/identity-core/test/first-party-account-security.test.mjs
- apps/identity-core/test/identity-platform.test.mjs
- apps/identity-core/test/organisation-security.test.mjs
- apps/identity-core/test/postgres-account-security-rate-limiter.test.mjs
- apps/identity-core/test/postgres-integration.test.mjs
- apps/identity-core/test/postgres-persistence.test.mjs
- apps/identity-core/test/runtime-lifecycle.test.mjs
- apps/identity-core/test/self-hosted-preflight.test.mjs
- apps/verification/README.md
- apps/verification/src/contracts.ts
- apps/verification/src/country-coverage.ts
- apps/verification/src/provider-execution.ts
- apps/verification/src/request-validation.ts
- apps/verification/src/scope-catalogue.ts
- apps/verification/src/server.ts
- apps/verification/src/stateless-verification.ts
- apps/verification/test/country-coverage.test.mjs
- apps/verification/test/provider-execution.test.mjs
- apps/verification/test/request-validation.test.mjs
- apps/verification/test/stateless-authorization.test.mjs
- apps/verification/test/stateless-verification.test.mjs
- architecture/mivc-architecture-and-service-boundaries.md
- governance/service-capability-register.md
- packages/verification-sdk/src/index.ts
- packages/verification-sdk/test/client.test.mjs
- services/digital-credential-services/README.md
- services/digital-identity-infrastructure/README.md
- services/digital-identity-infrastructure/package.json
- services/digital-identity-infrastructure/service.json
- services/digital-signature-and-trust-transactions/README.md
- services/identity-governance-and-administration/README.md
- services/identity-intelligence-services/README.md
- services/metadusk-trust-services/README.md
- services/metadusk-trust-services/package.json
- services/metadusk-trust-services/service.json
- services/privacy-and-consent-services/README.md

### PR #52
- docs/audits/RUN-3-BATCH-11-INDEPENDENT-PRODUCTION-ASSESSMENT-STATUS.md

### PR #49
- docs/audits/RUN-2-BATCH-08-CUSTOMER-PROVIDER-ASSURANCE.md

### PR #56
- .github/workflows/identity-cloudflare-worker-preflight.yml
- apps/identity-core/cloudflare/worker.mjs
- apps/identity-core/wrangler.toml

### PR #33
- docs/audits/POST-MERGE-NO-PERSISTENCE-QUALIFICATION-2026-12-01.md

### PR #25
- docs/verification-platform/RELEASE-GATES.md


### 2026-12-06 — exact-head validation completed

- PR #141 exact head: 78b1e4dedf7fa3578df361902865b77e2c38bca2.
- Verification platform CI run 47633696981 completed with every job successful: Identity Core tests, service typecheck/tests, MTS production-image isolated runtime qualification, self-hosted container/Compose validation, SDK and CLI tests, DII/MTS SDK typechecks, x86_64 and aarch64 parser seccomp, secret/dependency/SBOM checks, and the aggregate production-release gate.
- Identity GitHub-hosted staging runtime smoke run 47633699744 completed successfully: synthetic provider runtime/HTTP smoke and first-party PostgreSQL account-security integration.
- GitHub reported 14 check runs on exact head 78b1e4dedf7fa3578df361902865b77e2c38bca2; all 14 conclusions were success.
- Current branch head at this validation point is 78b1e4dedf7fa3578df361902865b77e2c38bca2. Any subsequent commit invalidates the exact-head claim and must be rechecked.
- Remaining open items are complete per-file/line-by-line review of the largest historical patches, full #64/#65 ancestry reconstruction, endpoint-by-endpoint capability matrix, independent review, final approval, and then merge/close-out of original PRs.


### 2026-12-06 — endpoint state-authority matrix

- Added docs/architecture/DII-ENDPOINT-STATE-AUTHORITY-MATRIX.md. It maps current DII route families to customer identity/session authorities, optional customer DB adapters, metadata/OAuth state providers, signing providers and rate-limit providers, and separately documents MTS transient processing.
- Updated root AGENTS.md to require future contributors to read the endpoint matrix before changing API or provider behavior.


### 2026-12-06 — exact-head CI and read-only launch infrastructure recheck

- Re-fetched PR #141: open, draft, unmerged; branch `integration/dii-mts-unified-pr`; exact head `21ddf94980cd4968983b1c769e6770fb217aeb90`. The 21 original PRs remain open. PR #141 has no submitted reviews and no inline review threads at this check.
- Exact-head Verification platform CI run **47634045069** completed successfully. Jobs included Identity Core tests, service typecheck/tests, MTS production-image isolated runtime qualification, container/Compose validation, SDK/CLI builds/tests, DII/MTS SDK typechecks, parser seccomp x86_64/aarch64, secret/dependency/SBOM, and aggregate release-gate validation.
- Exact-head Identity staging smoke run **47634045104** completed successfully: synthetic provider runtime/HTTP smoke and first-party PostgreSQL account-security integration. This is synthetic CI evidence, not real customer-provider qualification.
- Reviewed the current DII entrypoint, optional customer DB authentication adapter, remote Ed25519 signing provider, Worker router, MTS server readiness, and MTS no-persistence dependency guard. This was a targeted high-risk review, not a complete line-by-line review of every changed file or historical PR patch.
- Cloudflare read-only inventory (Metadusk Inc account): Worker `metadusk-identity` exists with VPC service bindings `DII_BACKEND` and `MTS_BACKEND`, matching the directory services `metadusk-dii-identity-api` (port 8788) and `metadusk-mts-verification-api` (port 8080). The Worker code still multiplexes MTS under the `/mts` path on the same Worker hostname. The account workers.dev subdomain is `metadusk`; both Worker scripts have workers.dev enabled. There are no Metadusk custom zones in the Cloudflare account inventory; the only zone returned is `trademate.cfd`. No Metadusk DII/MTS custom hostname/domain attachment was found.
- Cloudflare tunnel `metadusk-identity-vpc` reports healthy with four connections. Its current ingress configuration includes `dii-aws-oidc.trademate.cfd` and `dii-aws-oidc-token.trademate.cfd`, targeting `http://metadusk-dii-identity:8788`. This is a material cross-project/domain-boundary conflict with the explicit rule not to use TradeMate domains or infrastructure for Metadusk. No tunnel, DNS, Worker, route or configuration was changed. This must be corrected using an owner-approved Metadusk-owned domain and isolated routing before public launch.
- AWS read-only inventory in eu-north-1 (account 661406600284): one Metadusk-tagged running EC2 instance `metadusk-mts-nonprod` (t3.small, 10.80.1.64) in the non-production MTS VPC; a separate MTS production VPC (10.81.0.0/16) and two private subnets exist but no production compute was returned. No ECS clusters, Lambda functions, EKS clusters, load balancers or CloudFormation stacks were returned. The only other running EC2 instance and RDS database are TradeMate-tagged/named and must not be reused. No DII-specific compute/backend was identified by this inventory. Smile ID sandbox and production secret *names* exist in Secrets Manager; values were not read and their presence does not prove provider activation or qualification.
- The DII production startup guard in `apps/identity-core/src/index.mjs` still rejects `NODE_ENV=production` pending approved providers and release controls. MTS production verification POST remains deliberately disabled with HTTP 503 under the no-persistence release policy. Neither service is production-launchable from current evidence.
- User-directed topology requirement: DII and MTS must have separate subdomains. Current shared Worker host plus `/mts` path does not satisfy this. The exact Metadusk-owned parent domain and intended DII/MTS hostnames are not yet established in the inspected Cloudflare account. Do not invent hostnames or point either service at a TradeMate domain.
- Remaining Gate 1 items: complete all-file and historical patch review (including #61/#62/#63/#66 and #64/#65 ancestry), independent review/approval, and current-main/base reconciliation. No merge or original-PR closure.
- Remaining launch blockers: Metadusk-owned domain/hostnames and separate DII/MTS subdomains; remove TradeMate-domain tunnel ingress; qualify DII backend and MTS production runtime independently; qualify all four real customer providers (identity, metadata/OAuth state, signer/KMS/HSM, distributed limiter); complete independent security assessment (still NOT STARTED); privacy/legal agreements and approvals; operational ownership/recovery; explicit production deployment and route activation approvals.
- No AWS or Cloudflare resource, secret value, IAM policy, tunnel, DNS record, Worker binding, public route, provider or production deployment was mutated in this review.


## 9. Owner-directed topology correction and active implementation session — 2026-12-06

The earlier topology interpretation in this ledger and in the PR description is superseded by the owner's explicit clarification:

- DII and MTS share the same current non-production subdomain and backend environment.
- They are not to be split into separate backend deployments or separate subdomains as a launch prerequisite.
- DII and MTS retain distinct logical service responsibilities, route authorization and readiness checks inside the shared non-production environment.
- The current `/mts` path routing is part of the shared-host arrangement and must be verified for isolation; it is not itself a defect.
- A Metadusk-owned custom domain has not yet been purchased. Attaching one is deferred and is not a blocker for source consolidation or non-production implementation/testing.
- Historical tunnel ingress names under `trademate.cfd` remain cross-project configuration debt to resolve before exposing external OIDC flows. No DNS, tunnel, Worker or AWS changes are authorized by this clarification.

### Active implementation work

- Updated `AGENTS.md` to record the shared non-production backend model and prohibit assumptions about separate hosts/subdomains.
- Updated `docs/operations/FINALIZATION-AND-LAUNCH-ROADMAP.md` to remove separate-subdomain requirements and align the deployment gate to shared non-production backend verification.
- Updated `docs/operations/LAUNCH-ACCELERATION-100-ITEM-WORKSTREAM.md` to remove mandatory first-party DII PostgreSQL assumptions and make database backup/recovery requirements conditional on an explicitly selected customer-owned authority.
- Commits created in sequence: `5eadde8e54c23550fece99fefc44cf7531469d90`, `2d4a6e598f138169d3f46889b600384d0450fe11`, `934b49229b11f055152f40454ce242bc330fee48`.
- Current PR head at the last recheck: `934b49229b11f055152f40454ce242bc330fee48`. No workflow runs were returned for this exact head at the time of this entry; do not infer green CI from earlier commits.
- The earlier 2026-12-06 inventory statements about separate subdomains and missing Metadusk custom-domain attachment are historical observations, not current launch blockers under the owner's clarification.
- Remaining code work must prioritize non-production DII/MTS integration, route/authentication isolation, real provider conformance, parser qualification, and end-to-end synthetic tests. Production-only external approvals and deployment remain separate gates.


## 10. Shared-backend implementation and exact-head verification — 2026-12-06

Owner-confirmed non-production model: DII and MTS share the same current subdomain and backend environment. The implementation retains internal DII/MTS service routing and authorization boundaries; it does not create separate hosts or require separate subdomains.

### Code changes
- Worker rejects percent-encoded slash, backslash and NUL paths before dispatch to prevent ambiguous path parsing at the shared edge. Regression coverage asserts 400 and verifies neither backend receives the request.
- Worker removes the host-scoped DII browser cookie from MTS requests while preserving bearer authorization. Regression coverage asserts MTS receives no DII cookie and DII is not called.
- Extracted reviewed MTS provider/runtime composition into `loadConfiguredVerificationRuntime(env)` so the production and staging entrypoints use the same configuration logic.
- Added `apps/verification/src/staging-server.ts`, guarded by exact `NODE_ENV=staging`, explicit `METADUSK_VERIFICATION_STAGING_APPROVED=true`, and sandbox-only Smile ID environment. It requires explicit OIDC issuer and country-coverage configuration before listening.
- Added `npm run start:staging`, a separate Docker `staging` target defaulting its approval flag to false, and retained the final/default Docker target as production-forced `dist/server.js`.
- Added staging policy tests and CI that builds and inspects the staging image to prove the approval flag defaults false and the staging entrypoint is selected only for the explicit target.
- Updated MTS README and non-production deployment record. No non-production host deployment or configuration change has occurred.

### Validation
- Code head: `4e6b8574a0ac7e49e6cc13ab8b653fe0b184914c`.
- Verification platform CI: run `47636098088` — completed successfully. Service typecheck/tests, Identity Core tests, SDK/CLI, parser seccomp x86_64/aarch64, production MTS image isolation, staging image build/inspection, secret/dependency/SBOM, Compose and aggregate release-gate checks passed.
- Identity GitHub-hosted staging runtime smoke: run `47636098061` — completed successfully.
- An earlier intermediate CI run on `01e5861f35a269547b2838e672f74a953b15948d` failed due to a duplicate `enforceProductionLaunchPolicy` declaration introduced during extraction. The duplicate was removed in `9fcf4cbdefcd3e39398eb39f67329bbb38aa6f25`; the later exact code-head CI above passed.
- Current PR #141 remains open and draft. No independent review or merge authorization has been recorded.
- Next safe step: review the new code diff and run the staging image against approved sandbox-only configuration in the existing shared non-production environment after separate rollout authorization. Production startup, live verification, provider/country activation and production deployment remain gated.


## 11. Final shared-host route-isolation regression verification — 2026-12-06

Follow-up hardening after section 10:
- MTS responses now have `Set-Cookie` removed at the shared edge; MTS is bearer/API-only and cannot create host-scoped browser sessions that could collide with DII.
- Added a regression test proving an internal MTS redirect is rewritten to the public shared hostname while preserving the `/mts` prefix and query string, and proving MTS `Set-Cookie` is not forwarded.
- The encoded separator/NUL, request-cookie stripping, response-cookie stripping and MTS redirect tests all passed in service typecheck/test job on code head `64743b0321d4efbf6f9594003f8c6243e21371ca`.
- Verification platform CI run `47636349927` completed successfully, including all service, Identity Core, SDK/CLI, parser seccomp, isolated MTS image, staging-image, SBOM and aggregate release-gate jobs.
- Identity GitHub-hosted staging smoke run `47636349702` completed successfully.
- No live Worker configuration or shared non-production backend deployment was changed. The source changes are ready for the separately authorized non-production rollout step; production remains gated.


## 12. Distributed account-security rate-limiter qualification implementation — 2026-12-06

### Implemented
- Added `apps/identity-core/src/account-security-rate-limiter-conformance.mjs`, an isolated provider conformance runner for the existing asynchronous account-security rate-limiter contract.
- The runner requires explicit synthetic-write authorization, a reserved `mdi-conformance-*` tenant and a synthetic subject. It checks provider health, concurrent atomic enforcement for login and password-reset subject/IP policies, and rejection of unknown actions.
- Reports contain only random run IDs and check IDs/outcomes. They do not include tenant IDs, subject identifiers, IP addresses or provider error details. Test addresses use the reserved TEST-NET range. Rate-limit bucket records remain in the selected customer-owned test authority only until the provider's normal policy expiry.
- Added `npm run conformance:rate-limiter` with a staging/test-only CLI, explicit write-authorization flag, provider-module loading and redacted failure output.
- Added unit coverage for exact threshold/concurrency behavior, health failures, synthetic-tenant validation, CLI production refusal, explicit authorization and redacted output.
- Added operator instructions to `docs/identity/CUSTOMER-PROVIDER-CONFORMANCE.md`, including the distinction between in-memory harness tests and actual multi-process provider qualification.

### Validation and correction
- Implementation commits: `d8ed69a4bb748757380a601f09f21e8d350c629b`, `c52fdb7aa4899e1f294aaab70de6a021c9d76192`, `8e05a721e2a3fe09ae868af5d6d6aaa9d93a6aa8`, `845d45b8ab0bcfa5ee3a4d880e9bc7aad2c22e4d`, `8af4374d1f48a32db1f3ebbf4ffa5b45f6f81f08`, `f28737a33e5d04d974fc32673d06e57d348ce9ad`, and `b216a01f1c4e35fd00132bdf930140d30dc51ee5`.
- An initial CI run exposed a test assertion that expected a detailed CLI error, while the CLI intentionally emits a redacted generic failure. The assertion was corrected; no provider failure detail is printed.
- Exact code head `b216a01f1c4e35fd00132bdf930140d30dc51ee5`: Verification platform CI run `47637639661` passed; Identity GitHub-hosted staging smoke run `47637639517` passed.
- This qualifies the harness and repository tests only. No actual customer-owned rate-limiter provider has been run through it, and no production/distributed provider is thereby approved.
- No staging backend, database, secrets, Cloudflare, AWS or production configuration was changed.


## 13. Customer identity and account-security conformance execution blocks — 2026-12-06

### Implemented
- Added `npm run conformance:identity-provider` to execute the existing customer identity provider conformance runner against a trusted customer provider module. It requires staging/test mode, explicit write authorization, a reserved synthetic tenant and subject, and a protected absolute credential fixture file (owner-only mode 0400/0600, no symlink, bounded size). Valid and invalid synthetic credential objects are cleared after use; provider `close()` is invoked when available.
- Added `npm run conformance:account-security` to execute the account-security lifecycle conformance runner through a trusted fixture module. It requires staging/test mode, explicit write authorization, a reserved synthetic tenant matching the fixture, synthetic mail/recovery/MFA fixtures and the required post-reset/post-MFA session-observation callbacks. Fixture secrets are cleared and optional cleanup is invoked.
- Added a bounded best-effort `clearSensitiveValues()` utility for mutable synthetic fixture objects.
- Added CLI safety tests for production refusal, missing write authorization and rejection of non-synthetic tenants before provider/fixture module loading.
- Documented both execution contracts in `docs/identity/CUSTOMER-PROVIDER-CONFORMANCE.md`.

### Validation
- Implementation commits: `c9fa52090d38ebac25938e6024d751c09a877488`, `02c0c87daa49b21c2da7fe0bfd4ea1dfdd9f3562`, `a4911c7160d95bf9217b76928dd98c25d40eca42`, `8f5330be49b11ab4f44008a7b4424b32b96fb9cf`, `c13a22a9a0d7405957e3593b50b4da5ff0f8264e`, `d9556a12807f6c3f430a84e416c054559f0831c0`, `ccf050d61efd1f5daa81aa6fa1314ea5b8e41a85`, `67f735257b382bb525adc9f76f4f84d5a3647166`, `d61bc4d0f9258519510faa85082114fd7adccdb7`, `c0971adbde0a5ab81951791cc2f51fb034ecdc7f`, `7e4168fad2f5a9f62c82e6a49e45d85bd0ef6435`, `ecf41bdd6ee5d6bf34502e78a8b61f8ccd8ed091`, `944aa3727b325bafd9679a3aaadd9979a3e2049c`, and `72c1848e41f9c512736dbb6905888507dba24617`.
- One intermediate CI run found the CLI importing a sensitive-memory utility that exists only in the MTS package, not Identity Core. Replaced it with the new Identity Core utility and reran the full suite.
- Exact code head `72c1848e41f9c512736dbb6905888507dba24617`: Verification platform CI run `47638193870` passed; Identity GitHub-hosted staging runtime smoke run `47638198453` passed.
- These commands make real-provider qualification executable; no actual customer identity/account-security provider has yet been run through them. Gate 2 remains open pending real isolated-provider reports, cross-instance/restart evidence and outage/recovery review.
- No backend deployment, provider activation, database, secrets, AWS or Cloudflare configuration was changed.


## 2026-12-06 — metadata/OAuth and signing provider CLI hardening

Branch: `integration/dii-mts-unified-pr`; PR #141 remains open/draft/unmerged. Implementation commits:
- `3e6070b9eb664ec704b4be77aa1f78e8e3168f5d` — metadata CLI pre-import safety gates, tenant-bound synthetic identity/client validation and optional provider cleanup.
- `8b5eecf9c8e09e140ef75de8d0cf61368e0f91d5` — signing CLI pre-import safety gates and explicit tenant/key namespace.
- `3f65fbe9a99224362e852eba0730af1d8cdcd0b4`, `3a88867ef67fa281c3fc9035bbd46b9eeb971c89`, `92f59472ab3b35a46924839781512d2e7590bfcf`, `997a3b63387a3a5db763f573bfe7b9ee28b5a975`, `591568120b9d7c2ef1ccd0a9ee0d5ab6fbeec2dc`, `8d58986efdb9f1784ba48e53158bfda4c1d7ed83` — signing namespace binding, CLI isolation tests, metadata CLI regression alignment and test fixes.
- `4ddd7bb81da7c01318a39c55ca1ae78764044634` — signing CLI output line-ending correction.
- `ef9af293a7656eb8ce5dfc3b21849cb79d3ed2c4`, `422ea798287ce366b46f0d128fdbad12c6e52347` — provider conformance and roadmap documentation.

Metadata CLI now requires staging/test, explicit write authorization, an absolute trusted provider module path, reserved `mdi-conformance-*` tenant, tenant-bound encoded synthetic identity and dedicated `mdi_app_conformance_*` client before provider import. Signing CLI requires staging/test, explicit synthetic signing and rotation authorization, absolute provider module path, reserved tenant and exact tenant/key-namespace match before provider import. Both support optional provider cleanup. Tests assert invalid gates do not load provider modules.

Latest implementation-head Verification platform CI run `47640411699` was pending when recorded (push event); no passing result is claimed for this head yet. Earlier exact head `7b1ae3772381848967abb28bcf08ac4f7005de37` passed Verification platform CI `47638330332` and staging smoke `47638330330`. The latest CLI changes are source-only; no provider was activated and no deployment/infrastructure was changed.

Remaining Gate 2 work: run metadata and signing commands against actual customer-selected isolated providers; prove metadata durability/restart and cross-instance concurrency; verify non-exportable KMS/HSM custody, rotation overlap, revocation, outage and recovery. A synthetic fixture or green CI is not provider qualification.

## 2026-12-06 — Cloudflare Access assertion and MTS parser readiness hardening

### Implemented
- Hardened DII AWS workload OIDC Access assertion validation: canonical base64url JWT segments, strict UTF-8 decoding, exact RS256/JWT header allow-list, exact Cloudflare Access issuer and application audience, required subject and issued-at, expiry/not-before checks, RSA signature length matching the selected key and cryptographic signature verification. Missing subject/issued-at and malformed signatures are rejected.
- Hardened the workload signing-key file boundary: open without following symlinks, require a regular bounded file (maximum 16 KiB), owner UID and exact owner-only mode 0400/0600, and clear the read buffer even when key parsing fails.
- Exported the MTS trusted AF_UNIX parser-socket validator and reused it in readiness. Readiness now verifies socket ownership/mode and the real, non-writable parent directory exactly as the parser execution path does; an unsafe directory reports unavailable rather than ready.
- Added regression tests for missing Access JWT claims and unsafe parser socket directories.
- Updated OIDC relay documentation and customer signing-provider CLI environment documentation.

### Commits
- 8af757005de1dbfeb6f8e68d193988a77567fa76 — strict Access assertion validation and protected signing-key file handling.
- c366fb58f071af36c5eaa8d0faea6562fe497428 — Access JWT missing-claim regression tests.
- 618a278fe485367ac95e692441fb62331a3c5103 — explicit NUL path validation.
- 63d2a6675189b3b72b865c02d35ca939e2a09e23 — shared parser socket trust validator export.
- 6d69889b12d27969afdac347fa4a86b3c90eedb4 — parser readiness uses runtime trust validator.
- 1d138adc98f6ba4550af7ba936424ff98348cb60 — obsolete readiness import cleanup.
- 3277585152b43b39fe05bce6f60b1d26254085fc — unsafe parser directory regression test.
- 51429388625d205dd2567b4f9b047b2e02e58293 — corrected a duplicate test identifier found by CI.
- 04a60169c9460b8164ef4b75077dadf482d81f58 — signing provider namespace documentation.

### Validation
- Intermediate Verification platform CI run 47640716967 exposed a test-module syntax error caused by a duplicate local variable name in the new Access JWT tests; the issue was isolated to the test fixture, corrected in 51429388625d205dd2567b4f9b047b2e02e58293, and re-run.
- Exact code head 51429388625d205dd2567b4f9b047b2e02e58293 passed Verification platform CI run 47640816197 and Identity GitHub-hosted staging smoke run 47640816193.
- CI passed Identity Core tests, service typecheck/tests, MTS production-image isolated runtime qualification, container/Compose validation, SDK/CLI, DII/MTS SDK typechecks, parser seccomp x86_64/aarch64, secret/dependency/SBOM checks and the production-release-gate check. Staging smoke passed synthetic provider HTTP/runtime checks and first-party PostgreSQL account-security integration.
- A later documentation-only commit 04a60169c9460b8164ef4b75077dadf482d81f58 records the required signing namespace; exact-head checks for this docs-only head have not yet been run.
- These are code and synthetic test results only. No live Cloudflare Access application, AWS workload OIDC configuration, KMS/HSM provider, MTS host, Worker, tunnel, DNS, secret or deployment was changed. Real provider and live-host qualification remain open.

## 2026-12-06 — distributed limiter independent-client test and MTS dynamic-loader guard

### Implemented
- Rate-limiter conformance now requires two distinct client instances created by the same customer provider factory and connected to the same backing authority. Concurrent login and password-reset requests alternate between clients; both clients must report healthy and the shared subject/IP thresholds must remain atomic.
- Added regression coverage proving that a missing second client fails and two clients backed by separate in-memory stores fail the shared-atomicity check.
- Hardened the rate-limiter CLI to require an absolute trusted provider module path and validate the reserved synthetic tenant/subject before importing provider code. It initializes and closes both clients when supported.
- MTS no-persistence guard now rejects non-literal dynamic import/require expressions and createRequire calls, in addition to static imports and lockfile/package dependency checks.
- Updated provider-conformance documentation to distinguish independent-client checks from the still-required separate-process/restart/failover qualification.

### Commits
- 606eb6d6282628b50572c14e7b7b06691d4976d0 — require independent rate-limiter clients in the runner.
- 9ebe5ed1fbd8243b9b54770428261c7ca303719f — instantiate two clients and harden CLI pre-import checks.
- 1110a5aa2f9d43a517fe4452c02ce8b8606c1a3b — update independent-client unit fixtures.
- f14d809ec896a18b4731a87c4121265643a03e5d — CLI tenant pre-import isolation tests.
- c87f83cad334d06975f85ef1fed67fd98ae9db6b — missing-client and independent-store regression tests.
- 3edbaa798c617f46d0c9b406c4600338482a57cb, 38cc3552b22d8eb8be27912c79bc11df57f78a51 — dynamic module-loader detection in the MTS no-persistence guard.
- 21dc7154290790b44ebc0c12fd51f12bea57f552 — conformance documentation update.

### Validation
- The intermediate CI attempt on code head 38cc3552b22d8eb8be27912c79bc11df57f78a51 was cancelled by workflow concurrency after a newer branch update. The exact current branch head 21dc7154290790b44ebc0c12fd51f12bea57f552 then passed Verification platform CI run 47641353738 and staging smoke run 47641357575.
- CI passed Identity Core, service typecheck/tests (including the no-persistence guard), MTS production-image isolated qualification, container/Compose, SDK/CLI, both SDK typechecks, parser seccomp on x86_64/aarch64, secret/dependency/SBOM and the production-release-gate checks. Staging smoke passed synthetic provider runtime/HTTP and first-party PostgreSQL account-security integration.
- This does not establish true cross-process durability, provider restart/failover or a real customer rate-limiter pass. No customer provider, AWS/Cloudflare resource, database, secret, IAM policy, host or deployment was activated or changed.


## 2026-12-06 — WebAuthn MFA login and cross-process rate-limiter qualification

### Implemented
- Added customer WebAuthn provider conformance runner and guarded CLI: `npm run conformance:webauthn`. It requires staging/test mode, explicit synthetic-write authorization, an absolute trusted fixture module, reserved synthetic tenant/subject and fixture tenant binding.
- The WebAuthn runner exercises challenge expiry, tenant/subject binding, invalid registration and assertion vectors, concurrent single-use registration/disablement, replay rejection and session revocation. Customer provider remains responsible for cryptographic origin, RP ID, attestation/signature, user-verification and authenticator-counter enforcement.
- Completed delegated customer MFA login: customer `authenticate()` may return a bounded MFA challenge; the HTTP API issues no session cookie until the customer account-security provider validates TOTP or WebAuthn and returns a session. The adapter validates session format/timestamps, verifies the identity remains active and revokes a session if the identity is no longer active.
- MFA login and enrollment/disable endpoints accept bounded WebAuthn payloads (64 KiB request cap); ordinary API JSON remains at the smaller default limit.
- Added tests for the delegated login challenge, WebAuthn assertion forwarding, session issuance, inactive-identity revocation and redacted HTTP telemetry.
- Added first-party recovery-code regression coverage proving recovery codes are stored as SHA-256 verifiers and can only be consumed once across distinct login challenges.
- Rate-limiter conformance now runs two independent OS worker processes, tests atomic subject/IP limits across them, then replaces one worker and verifies a subject counter survives process restart.

### Validation
- Exact branch head `1a89cdda497c485011920a5af48151d125cb77be` passed Verification platform CI run `47643667783`, including Identity Core, service typecheck/tests, MTS isolated runtime qualification, Compose/container validation, SDK/CLI, both SDK typechecks, parser seccomp on x86_64/aarch64, SBOM/dependency/secret checks and the production-release gate.
- Exact-head staging smoke run `47643667775` passed synthetic provider runtime/HTTP smoke and first-party PostgreSQL account-security integration.
- The initial CI attempt exposed three test-fixture mismatches (session-expiry comparison, CLI JSON line ending and an updated typed-MFA assertion); these were corrected before the passing exact-head run.
- CI and staging smoke are synthetic repository/runtime evidence. No actual customer WebAuthn, rate-limiter, identity, metadata or signing provider was qualified. No host failover, multi-region recovery, provider backup restore or independent external security assessment was performed.
- No backend deployment, provider activation, merge, AWS/Cloudflare mutation, DNS/tunnel change, secret or IAM change occurred.


## 2026-12-06 — delegated recovery, account deletion and WebAuthn completion

### Implemented
- Completed customer-owned MFA login flow: provider authentication can return a bounded MFA challenge; the HTTP API issues no session cookie until the account-security provider validates TOTP/WebAuthn and returns a customer-owned session.
- Added guarded WebAuthn provider conformance command `npm run conformance:webauthn` with registration/assertion negative vectors, expiry, tenant/subject binding, concurrency, replay and session-revocation checks.
- Customer MFA enrollment now safely passes a bounded, unique set of recovery codes to the user after successful provider confirmation. Delegated login accepts a `recovery_code` proof and delegates atomic one-time consumption to the provider.
- Extended account-security provider conformance with recovery-code verifier-storage, tenant-binding, concurrent-consumption and replay checks.
- Added delegated customer account-deletion adapter: tenant-bound request, exact 30-day scheduling validation, current-MFA step-up, password+MFA cancellation, active-identity verification, recent-session validation and revocation of invalid sessions. The customer provider owns deletion blockers, retention/finalization, atomic credential verification and old-session/refresh-token/grant revocation.
- Account-deletion HTTP paths accept bounded WebAuthn proof payloads. First-party deletion remains on its separate PostgreSQL authority and continues to reject unsupported WebAuthn step-up rather than silently treating it as TOTP.
- Added first-party recovery-code tests for SHA-256 verifier storage and atomic one-time use; added delegated account-deletion adapter and HTTP route tests.
- Rate-limiter conformance now runs two separate OS worker processes against the same configured authority, checks atomic subject/IP thresholds, replaces one worker and verifies subject-counter survival across process restart.

### Validation
- Exact code head `8e7ba40251d89bbf9f2999052f3eb7605eef19ab` passed Verification platform CI run `47644892740`, including Identity Core tests, service typecheck/tests, MTS isolated runtime qualification, Compose/container, SDK/CLI, both SDK typechecks, parser seccomp x86_64/aarch64, secret/dependency/SBOM and production-release-gate checks.
- Exact-head staging smoke run `47644892741` passed both synthetic provider runtime/HTTP smoke and first-party PostgreSQL account-security integration.
- CI evidence is synthetic/repository validation. No real customer identity, metadata/OAuth, signing/KMS/HSM, rate-limiter or account-lifecycle provider has been qualified. No real host/region failover, backup/restore, independent security assessment or legal acceptance was completed.
- No backend deployment, provider activation, merge, AWS/Cloudflare mutation, DNS/tunnel change, secret or IAM change occurred.

## 2026-12-06 — customer provider adapter implementation batch

- Consolidation PR: #141 (still draft/open; not merged).
- Provider implementation source head: `1c3b7f33a42e6c01ae55b13f97ada0c11554e543`.
- Exact-head Verification platform CI run: `47653555359`; identity-core, service, SDK, CLI, parser seccomp, MTS isolated runtime, container/Compose and secret/dependency/SBOM jobs all completed successfully. The final `Verify production release remains gated` job was queued at this ledger update.
- Exact-head GitHub-hosted staging smoke run: `47653555319` completed successfully, including synthetic provider HTTP/runtime smoke and real PostgreSQL integration tests.
- Prior head `d73d9bdaaf42c8d591197bd86ed38af46da66c5f` completed identity-core tests, service tests, both SDK typechecks/build tests, and secret/dependency/SBOM checks successfully. Its MTS production-image job was cancelled when a newer commit superseded it; this is not exact-head evidence.

### Implemented source

- OIDC authorization-code + PKCE provider: discovery, JWKS/RS256 ID-token validation, state single-use, nonce, userinfo/introspection, encrypted PKCE verifier and upstream access-token storage, customer session verification and revocation. The callback keeps the session token in the HttpOnly cookie rather than returning it in JSON.
- OIDC HTTP authorize/callback routes; password login is explicitly disabled in OIDC mode.
- Interactive, staging/test-only OIDC conformance runner using a loopback callback and reserved synthetic tenant; it verifies the synthetic subject and cleans up the session/identity snapshot.
- Optional customer-owned PostgreSQL metadata adapter: tenant-keyed registries, forced RLS bound to a protected database-role-to-tenant mapping plus transaction-local tenant context, atomic authorization-code/pending-state consumption, refresh-token rotation/replay handling, consent/token revocation, OIDC state/session/identity snapshots, and explicit expiry cleanup. Schema is supplied for customer-controlled application; runtime does not migrate it.
- AWS KMS Ed25519 signer: native SigV4/workload credential chain, tenant/purpose key-tag checks, RAW Ed25519 signing, local signature verification through the managed signer, and rotation to a pre-provisioned next key. No key creation/deletion is performed.
- Redis/Valkey rate limiter: native RESP/TLS client, HMAC-derived tenant/action/subject/IP keys, atomic Lua subject+IP limits, cross-process shared authority and fail-closed behavior.
- Tests added for OIDC provider and HTTP flow, PostgreSQL RLS/atomic state, AWS KMS signing/SigV4, and Redis RESP/Lua behavior.

### Main files

`apps/identity-core/src/oidc-authorization-code-provider.mjs`, `apps/identity-core/src/postgres-customer-metadata-store.mjs`, `apps/identity-core/src/customer-metadata-store.mjs`, `apps/identity-core/src/aws-kms-signing-provider.mjs`, `apps/identity-core/src/redis-account-security-rate-limiter.mjs`, `apps/identity-core/src/index.mjs`, `apps/identity-core/src/http-server.mjs`, `apps/identity-core/sql/customer-metadata-store.sql`, `apps/identity-core/scripts/run-oidc-authorization-code-conformance.mjs`, `apps/identity-core/test/managed-provider-adapters.test.mjs`, `apps/identity-core/test/oidc-http-routes.test.mjs`, `apps/identity-core/test/postgres-integration.test.mjs`, `docs/providers/DII-CUSTOMER-PROVIDER-ADAPTERS.md`.

### Remaining gates

- No real customer IdP, customer database, AWS KMS key, or Redis/Valkey endpoint has been supplied or activated. Unit/integration tests do not qualify those real services.
- Run the OIDC interactive conformance runner with an approved synthetic staging account; run the existing metadata, signing and rate-limiter conformance commands against isolated customer staging resources.
- Obtain independent security/privacy review, operational recovery/rotation evidence, legal/privacy acceptance, and explicit written production authorization.
- No AWS/Cloudflare/IAM/DNS/secret mutation, provider activation, paid resource, deployment, merge, or original-PR closure was performed in this batch.
- DII remains database-optional; PostgreSQL is customer-owned and opt-in. MTS remains stateless and database-free.


## 2026-12-07 — MTS zero-persistence scanner hardening

### Implemented
- Hardened the MTS source scanner's parser-socket cleanup exception: the exception remains limited to the designated parser module and now requires explicit lstatSync, socket-type, process-UID and owner-UID checks before unlinking.
- Added regression cases for missing ownership/type checks and incorrect module/function scope.
- Extended source scanning to reject computed filesystem mutation calls (including quoted property access), Deno file mutation APIs, Bun file writes, and browser Origin Private File System writable capabilities.
- Added regression tests for these alternate persistence paths. No MTS runtime persistence, database, cache, queue, infrastructure or deployment was introduced.

### Exact-head validation
- Commit 4af7a0324da2d5030cc01a585feabf17e0993510 passed Verification Platform CI run 47891277906 (all 12 jobs successful) and staging runtime smoke run 47891277918 (both jobs successful).
- The additional scanner coverage was committed in fa5ce472091c96299976b63ed6d2224e51ca48e3 and fc110daea5d4c26e4c5e9f6aa2e030e4f83e8127. At this ledger update, no workflow run or combined status had yet been returned for the latest source head fc110daea5d4c26e4c5e9f6aa2e030e4f83e8127; its CI remains unverified.
- No independent security approval, merge, production deployment, provider activation, Cloudflare/AWS mutation, secret or IAM change occurred. PR #141 remains open and unmerged.


## 2026-12-07 — Persona webhook integration verification checkpoint

### Exact source state
- Branch: `feat/mts-persona-sandbox-adapter`
- Source head inspected: `326ce096262b9be3ac4be676b3b4d2cf8af6e3b4` (`test(mts): remove redundant awaits in webhook fixtures`)
- The branch head was re-fetched from GitHub immediately before this ledger update.
- No pull request exists for this feature branch. PR #141 remains the separate consolidation PR and remains unmerged.

### Work inspected
- Reviewed the provider-neutral tenant callback runtime, protected Persona webhook secret loader, Persona signature/event normalization, callback relay, and dedicated HTTP ingress.
- Confirmed the Persona webhook route is fail-closed when secrets/runtime are absent and remains blocked under the production no-persistence policy.
- Confirmed the adapter factory continues to register the eight launch-country adapters as disabled; no provider activation or provider/customer network call occurred.
- Confirmed `apps/verification/package.json` provides a focused service test command: no-persistence checks, TypeScript build, then serial Node tests. The service requires Node.js >=24.
- Added HTTP integration test source contains nine cases covering disabled configuration, production fail-closed behavior, method handling, signature-before-parse, signed relay, retryable delivery failure, request size limit, and malformed signed payload. These are source-level observations only.

### Validation status and blocker
- No workflow run or combined status was returned for exact source head `326ce096262b9be3ac4be676b3b4d2cf8af6e3b4`.
- `.github/workflows/verification-platform.yml` push branch filters do not include `feat/**`; its pull-request trigger targets base branch `main`, but no PR for this branch exists. The workflow includes a service job, but also a broader multi-job verification matrix.
- The available GitHub connector exposed workflow-run reads but no workflow-dispatch operation. No PR was opened merely to trigger CI.
- The available local runtime reports Node.js `v22.16.0`, below the service's declared `>=24` engine. No unsupported local test/build was attempted.
- Therefore none of the new Persona tests, TypeScript compilation, no-persistence scanner, or full service test suite is claimed as passing. No code/runtime validation was performed in this checkpoint.

### Next gate
- Obtain an exact-head Node.js 24 service test/build run without triggering unrelated infrastructure or broad matrix work; fix any compile/test failures and record exact run evidence.
- Keep all eight country adapters disabled. After code tests pass, proceed only to a controlled, explicitly approved Persona sandbox compatibility check. Do not provision secrets, activate routes, merge, or deploy without the required authorization.
- No infrastructure, IAM, Cloudflare, AWS, secret, database, production route, provider activation, merge, or deployment changes occurred.


### Follow-up CI enablement — focused MTS service workflow
- Added `.github/workflows/mts-persona-adapter-validation.yml` on this feature branch in commit `9544d428d86944296d19fbf3f4e197c84d43012f`.
- The workflow is scoped to this feature branch and `apps/verification/**` changes; it runs one Ubuntu job with Node.js 24, locked dependency installation, the same ImageMagick/font fixture prerequisites as the existing service job, TypeScript typecheck, and `npm test` (no-persistence checks, build, and serial service tests).
- It does not run database, container, ARM64, SDK, CLI, security matrix, cloud, provider, or deployment jobs.
- A fresh lookup for the exact workflow commit returned no recorded push workflow run yet. This is not a test pass. Recheck the Actions run record before claiming validation.
- No application source code, runtime configuration, secrets, IAM, Cloudflare, AWS, databases, country adapter status, PR, merge, or deployment was changed by this CI enablement.


### Node 24 validation attempt 1 — compiler findings and corrective changes
- Focused workflow run `47923084613` checked out exact head `9544d428d86944296d19fbf3f4e197c84d43012f`, installed locked dependencies under Node `v24.22.3`, and completed its system dependency setup.
- TypeScript typecheck failed before tests. The compiler reported six diagnostics across five files:
  - exact-optional-property handling in `persona-country-readiness.test.ts`;
  - exact-optional-property handling in `persona-database-adapter.test.ts`;
  - a required-attribute indexing type in `persona-database-fields.ts`;
  - exact-optional-property handling in `persona-sandbox-configuration.ts`;
  - two Fetch `BodyInit` type mismatches in `server-persona-webhook.test.ts`.
- Applied narrow source/test fixes: omit absent optional properties rather than assigning `undefined`; explicitly type the required attribute list; narrow the optional qualification actor to a non-null type; and pass a `Uint8Array` request body in Fetch test fixtures.
- Fix commits: `cac9ef43359f82b7ab22ac0927cfc9159e453d5d`, `127fc96487e03596e0662ee1a2e3bb665050b5b4`, `a0fbc3642ef206f92f6fdba1b7d8ef6ab25612e5`, `0a4d1eeee49961ad7b6e9b795c62e4214035940a`, `dfd548b72f26d0e99a76d2dc0a2cdc7f15616a61`.
- Validation run `47923311790` was observed in progress for intermediate head `0a4d1eeee49961ad7b6e9b795c62e4214035940a`; its job details/logs were not yet available from the GitHub API at this checkpoint.
- A final-head run `47923323522` was recorded as pending for `dfd548b72f26d0e99a76d2dc0a2cdc7f15616a61`. No post-fix compiler or test pass is claimed. The next gate is the final-head workflow result, then fix any remaining diagnostics and rerun.
- Country adapters remain disabled; no Persona credentials, provider calls, customer callback calls outside local fake fixtures, database, IAM, Cloudflare, AWS runtime, PR, merge, or deployment changes occurred.


### Follow-up validation queue and static consistency review — 2026-12-07
- Runs `47923311790` (intermediate head `0a4d1eeee49961ad7b6e9b795c62e4214035940a`) remained in progress with no job steps/log URL exposed by the connector; run `47923323522` (head `dfd548b72f26d0e99a76d2dc0a2cdc7f15616a61`) was subsequently cancelled by the branch concurrency group before execution. The earlier run remained in progress at the time of this check. No post-fix test result is claimed.
- Static review found a mismatch between the webhook configuration loader (which accepted secrets up to 512 bytes) and the signature verifier (which accepts keys up to 256 bytes). Tightened the loader limit to 256 bytes and added a regression case rejecting a 257-byte secret.
- Fix commits: `77f625265bb2f9bdd5d43893a7fba8c88181ffca` and `a0f51d22e4a29c4b27f2d522c7aabf5495973dc7`.
- The new source commits should trigger the focused feature workflow. Exact-head validation remains pending; check Actions for the latest head before claiming a result.
- All eight country adapters remain disabled. No provider credential, webhook secret, provider network call, customer callback, database, IAM, Cloudflare, AWS, PR, merge, or deployment change occurred.


### Node 24 test-stage findings and focused corrections — 2026-12-07
- Run `47924078857` checked out exact head `a0f51d22e4a29c4b27f2d522c7aabf5495973dc7`. Node 24 TypeScript typecheck passed. The no-persistence/build/test step reached the serial test suite: 241 tests, 239 passed, 2 failed.
- Failure 1 was a test assertion comparing a null-prototype field record directly with a normal object. The adapter intentionally uses a null-prototype record; the assertion now compares a shallow ordinary-object view while retaining the explicit null-prototype assertion in the primary mapping test.
- Failure 2 exposed a real fail-open mapping edge: when `identifierValue` was mapped but no unique identifier matched the configured type and issuing country, the value was silently omitted if not separately listed as required. The builder now fails closed whenever an identifier field is mapped but does not resolve exactly once. Sandbox configuration now also requires a mapped identifier to appear in the explicit required-field list.
- Added regression tests for the null-prototype assertion and required identifier mapping. Source/test commits: `ee38dced90a6f450636740ac7f4e1e719222acbd`, `4ff2bb2e44cf9fb66db46911bcf4419938914afd`, `a929a53c36bcb3793dfbec3428280b91b11ec2b6`, `3005f74bde19d0a157988db672d574770e29a984`.
- Latest focused workflow run `47924694409` checks out exact head `3005f74bde19d0a157988db672d574770e29a984`; it was in progress when recorded. No post-fix typecheck or test pass is claimed.
- All eight country adapters remain disabled. No Persona credential, webhook secret, provider request, customer callback, database, infrastructure, IAM, Cloudflare, AWS, PR, merge, or deployment change occurred.


### Final-head Persona adapter validation passed — 2026-12-07
- Focused workflow run `47924694409` completed with conclusion `success` on exact source head `3005f74bde19d0a157988db672d574770e29a984`.
- Node 24 TypeScript typecheck passed. The no-persistence checks, compile and full verification-service test step passed. Job log confirms **242 tests, 242 passed, 0 failed, 0 cancelled, 0 skipped**.
- This validates the branch's local code and automated tests only. It does not establish Persona sandbox credentials/entitlement, eight-country Database Verification coverage, live transaction compatibility, webhook round-trip behavior, production readiness or deployment.
- The corrected identifier mapping now fails closed when an explicitly mapped identifier does not resolve exactly once, and sandbox config requires that mapped identifier to be listed as required.
- All eight Persona country adapters remain hard-disabled. No provider credentials or webhook secrets were provisioned; no provider or customer callback network calls were made; no database, IAM, Cloudflare, AWS runtime, PR merge or deployment changes occurred.
- Next gate: controlled sandbox compatibility review after explicit approval and credentials, verifying country-specific transaction types/entitlements, identifier inputs, `reference_id` compatibility, webhook signature/event shape and end-to-end callback round trip. Do not activate adapters automatically after this CI pass.


### Post-green reference-token compatibility correction — 2026-12-07
- A static cross-module review after the successful 242-test run found an integration-boundary mismatch not covered by the prior unit suite: the encrypted callback-state token is the Persona `reference_id`, but the field builder allowed only 1–128 characters while the transaction client and webhook parser allowed different ranges. A real generated callback token is substantially longer than the builder's former maximum, so a valid adapter submission would have failed before reaching the HTTP client.
- Aligned the local opaque token contract to base64url characters, minimum 40 and maximum 2,048 characters across field mapping, Persona transaction client, webhook event parser, encrypted-state creation/decryption, MTS callback URL builder and HTTP callback route. This 2,048-character cap is a conservative Metadusk implementation bound, **not a Persona-documented reference_id limit**; account/sandbox acceptance remains unverified.
- Added a long-reference mapping regression test, changed webhook oversized-reference coverage to 2,049 characters, and added transaction-client rejection for references over 2,048. Existing state-token route and Smile ID callback tests will be rerun by the focused suite.
- Fix commits include `4770b4bcf130859d7d3060e1d33d73b5eeab8fa1`, `a8fb7741115d91ec2f4012eee460cac94a358494`, `8ba0de717b62df1aff4191acfcaf9323e28038df`, `0e6c70a1ce4c506cae5d083a15d5ec440ab9624f`, `42c4770813baac75b1af4c72c02e52b6156a8eca`, `d43714ba465f94daba4f3d2e049c24d8cb17cb63`, `94e93683424778d1b61934cf05dae8635511972f`, `53656283241b7c30f0e03161a0b292a129c720dd`, `b1d9c910fc2dc57cb415f557ba30e0d7a966ab24`, `ecb127927c4732bff84b017103b1dfb3a11b19c0`, `d69f99a9362ab757ee657d0b457a594f5274e5e7`.
- Focused workflow run `47925549013` is validating exact head `d69f99a9362ab757ee657d0b457a594f5274e5e7`; at ledger update it is in progress. Typecheck/test results are not yet claimed.
- All eight country adapters remain disabled. No Persona credentials, webhook secrets, provider calls, customer callback calls, database, IAM, Cloudflare, AWS runtime, PR merge or deployment changes occurred.


### Reference-token regression diagnosis and correction — 2026-12-07
- Focused workflow `47925549013` on `d69f99a9362ab757ee657d0b457a594f5274e5e7` completed with TypeScript typecheck success but test failure: **243 tests, 239 passed, 4 failed**.
- All four failures shared one cause: after raising the opaque reference-token minimum to 40 characters, the adapter's validation-only synthetic reference (`validation-reference-id`) and older field-mapper test fixtures still used short human-readable IDs. This was a test/validation-fixture mismatch, not a reason to weaken the token bound.
- Corrected the adapter's synthetic validation token to a valid 256-character base64url token and updated field-mapper fixtures to use a valid opaque token. The production reference bound remains 40–2,048 base64url characters.
- Fix commits: `b808eeb1a391b67ec609abb51b01f7abf0277454`, `0cb853d3fecc372d4ea0f95790e64c660a67d85d`.
- Focused workflow `47925881922` is validating exact source head `0cb853d3fecc372d4ea0f95790e64c660a67d85d`. Node 24 setup, dependency install and TypeScript typecheck have passed; the combined no-persistence/compile/test step remains in progress. Do not report this revision as green until the run concludes successfully.


### Latest reference-token revision validation passed — 2026-12-07
- Focused GitHub Actions run `47925881922` completed successfully on exact source head `0cb853d3fecc372d4ea0f95790e64c660a67d85d`.
- Node 24 TypeScript typecheck passed. No-persistence checks, compilation and full verification-service test step passed. Job log confirms **243 tests passed, 0 failed, 0 cancelled, 0 skipped**.
- The previous four failures were fixed by using valid opaque-format references in the adapter's validation-only synthetic input and field-mapper test fixtures. The 40–2,048 base64url reference bound remains enforced consistently across the MTS/Persona callback flow.
- This is automated local-code validation only. Persona's accepted `reference_id` maximum, sandbox entitlement, country-specific transaction types, eight-country coverage, live matching behavior and actual webhook round trip remain unverified. The 2,048-character maximum is a Metadusk-side bound, not a claim about Persona's documented limit.
- All eight country adapters remain hard-disabled. No credentials/secrets, provider calls, customer callbacks, database, infrastructure changes, merge or deployment were performed.

### 2026-12-10 — Persona API-triggered Workflow integration checkpoint

- Consolidation baseline PR #141 was merged to `main` on 2026-12-07 at merge commit `5cdceb7b36d0ef583d8b5f5d9df504f1229d120a`. The prior AGENTS statement that #141 was still a draft was stale and has been corrected in this session.
- Re-fetched PR #188 source head `b6a78e5845fa2bbe46a743d56d1291500186b60c`. It remained draft and unmerged; it was closed as superseded after the replacement integration PRs merged. No merge of #188 occurred.
- PR #196, “Persona: integrate API-triggered Workflow provider”, merged into `integration/dii-mts-unified-pr`: source head `492c3ad868f6351e803d3dbac25e62bc190d9c9c`, merge commit `b2507ed75d8b3be3b85a1240fa556e860b5eac60`.
  - Integrated API-triggered Persona Workflow submission, stateless Inquiry polling, encrypted expiring tenant-bound handles, fail-closed decision mapping, and removal of the old Persona Transactions/webhook implementation from the integration branch.
  - Adapter remains disabled by default. No production activation, deployment, customer data or secret/infrastructure mutation.
  - Exact PR CI run `48635553840` passed, including service/typecheck/tests, Identity Core, SDK/CLI, both parser architectures, container/Compose, secret/dependency/SBOM, isolated production-image qualification and production release gate.
- PR #197, “fix(MTS): keep Persona async verification provider-neutral”, merged into the same integration branch: source head `c4474e9f64c76632e11ec07bc142f8bd755599c9`, merge commit `7220f9cc2645dad6ce90d1a7811bcb22be2ba6f2`.
  - Added an HTTP-level regression test proving customer submission/polling responses expose only Metadusk's opaque verification handle and generic verification status, not Persona branding, Workflow/Version/Template IDs, Workflow Run IDs, Account Reference IDs or internal trigger fields.
  - Split callback-free asynchronous verification state errors from legacy callback errors; Persona setup failures now return generic `async_verification_unavailable`.
  - Exact PR CI run `48637507079` passed. Post-merge CI run `48637935495` passed, including the production-release gate.
- Earlier synthetic Sandbox qualification run `48629959791` passed for one synthetic Account/Inquiry path; no identity details or documents were sent, and no approval/decline decision was produced.
- Customer-facing boundary verified at source/test level: MTS owns the API response and opaque handle; Persona identifiers and provider run IDs remain backend-only. This does not establish that the separate main branch contains the integration.
- Branch reconciliation finding: at this checkpoint `main` was `05bbb320f605c7ddee549be8ed49eb6e60292e86`; compare against `integration/dii-mts-unified-pr` was diverged, 526 commits ahead / 93 behind, 205 files changed. Main's `apps/verification/src/server.ts` still lacked the API-triggered Persona Workflow loader and opaque polling route, and main lacked the new Persona Workflow adapter/poll-client modules. Do not merge the entire integration branch or copy all 205-file differences wholesale. A separate reviewed mainline port/reconciliation is required.
- Remaining Persona release blockers: verify the actual per-country profile/evidence field mappings against the selected Inquiry Template; complete negative/retry/expiry/tenant-mismatch/provider-failure qualification where not already covered by current tests; complete independent security, privacy/legal, operations and provider-contract review; provision production credentials only after approval; keep adapter disabled and production verification blocked until explicit release authorization.
- No deployment, production activation, real customer verification, Persona production credentials, AWS/Cloudflare/IAM/secret changes or infrastructure mutation occurred.
