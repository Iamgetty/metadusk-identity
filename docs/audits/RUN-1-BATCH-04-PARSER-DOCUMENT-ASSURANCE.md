# Run 1 — Batch 04: Parser, document and verification assurance

## Status

OPEN — source-level hardening is present on `main`; PR #178 adds the missing direct regression evidence and wires the evidence-parser suites into CI. Independent parser assurance and deployed-host qualification remain outstanding. This report is not a completed independent fuzzing campaign, independent parser assessment, dedicated-host runtime qualification or production approval.

**Candidate implementation:** [PR #178](https://github.com/Iamgetty/metadusk-identity/pull/178) is open and unmerged. Its current tested head is `dac85a94a9a18ded2c71087e1708895d7befe14b`. It adds direct PNG palette-boundary tests, PDF malformed-xref and EOF tests, an explicit XFA-disablement assertion, a reproducible seeded PDF mutation test, operator/text extraction budget tests, progressive multi-scan JPEG coverage, and includes the two evidence-parser `.mjs` suites in the normal verification test command. These changes are not yet part of `main`.

The historical candidate PR #45 is superseded by parser hardening already integrated into current `main`. Do not merge PR #45 or its stale branch as a unit. Current main includes hardened parser IPC socket-path and ownership checks, fail-closed behavior when the parser is unavailable, sensitive-buffer cleanup, and native launcher/seccomp qualification coverage. These repository observations do not prove effective controls on a deployed host.

## Findings and current disposition

### B04-001 — Temporary parser copies were not consistently overwritten

**Severity:** Low (sensitive-memory minimization)

The original concern covered temporary PNG compressed-data and PDF input copies. Current main includes bounded sensitive-memory cleanup paths and regression coverage. This is best-effort cleanup only; it does not prove zeroization of immutable strings, PDF.js internal copies, native allocations, garbage-collected objects, kernel buffers or hardware memory.

### B04-002 — Indexed PNG palette references were not validated

**Severity:** Moderate (malformed image acceptance)

The original finding concerned indexed-color pixels referencing palette entries that did not exist. The historical PR #45 candidate added palette-index validation and synthetic regression cases, but PR #45 is not the integration baseline. PR #178 adds direct regression coverage for packed pixel extraction at 1-, 2-, 4- and 8-bit depths, including the final packed pixel across a byte boundary, plus maximum palette capacities (2, 4, 16 and 256 entries). The tests are now part of the service CI command. The finding remains pending merge to `main` and verification against the integrated head.

### B04-003 — Parser socket path trust was not checked by the API

**Severity:** Moderate (local IPC endpoint substitution)

Current main contains hardened socket path/type/ownership/mode and parent-directory checks, plus fail-closed behavior. The controls reduce endpoint-substitution risk but do not independently eliminate every time-of-check/time-of-use race or prove peer identity through OS peer credentials. Effective systemd units and deployed-host behavior remain unverified.

### B04-004 — XFA parsing was not explicitly disabled

**Severity:** Low (parser attack-surface reduction)

The historical candidate proposed explicitly setting `enableXfa: false` while avoiding removed PDF.js options. PR #178 preserves `enableXfa: false` and adds a regression assertion against the parser source so the setting cannot silently flip on. This assertion is part of the service CI suite; the finding remains pending merge to `main`.

## Existing repository controls

- Image evidence input and pixel counts are bounded.
- PNG chunk framing, CRCs, decompressed sizes and scanline reconstruction are validated.
- PNG ancillary chunks are accepted before or after IDAT while the IDAT sequence must remain contiguous; tests cover legal ancillary placement and reject split IDAT sequences.
- JPEG marker/segment framing and dimensions are checked.
- PDF evidence, page count, operator count and text-item count are bounded.
- PR #178 adds a preflight bound for the final PDF `startxref` numeric offset, rejecting non-numeric and out-of-document pointers before PDF.js can recover them.
- Active PDF features such as JavaScript actions, open actions, attachments and interactive form fields are rejected.
- Parser IPC input/response sizes, concurrency and deadlines are bounded.
- Synthetic Unix-socket rotation tests prove the API reconnects to a replacement socket at the configured path.
- Production parser execution requires the configured systemd AF_UNIX socket; there is no inline parser fallback.
- Native launcher and seccomp tests cover syscall restrictions and local IPC behavior.
- CI exercises x86_64 and ARM64 parser qualification paths.

These are repository and CI observations only. They do not establish effective systemd configuration, host kernel behavior, deployed namespace isolation, operational monitoring or production readiness.

## Remaining qualification work

1. Merge PR #178 only after the normal repository approval process; then verify the PNG palette and XFA regressions on the integrated `main` head.
2. Extend the in-repository deterministic mutation smoke test into an independently designed malformed-image/PDF fuzzing campaign with a retained corpus, coverage measurement and reproducible findings. PR #178 currently adds a fixed-seed 16-case synthetic PDF mutation test; the existing image suite performs deterministic PNG/JPEG mutations. These are preliminary regression/fuzz-smoke checks, not the required independent campaign.
3. Complete remaining adversarial cases: additional pathological PDF object-graph variants (the recursive Form XObject case is now covered), broader malformed xref tables, additional JPEG marker-sequencing edge cases and decompression-bomb variations. PR #178 now directly tests operator-count and text-item ceilings, parser deadlines/overload and malformed xref offsets; existing image tests cover PNG decompression limits, JPEG structural mutations and PNG chunk ordering.
4. Review PDF.js and image-parser dependency advisories, licensing and update policy independently. CI dependency audits and SBOM generation are useful evidence, not a substitute for that review.
5. Qualify the exact native launcher binary and systemd units on a dedicated non-production Metadusk host.
6. Verify socket ownership, permissions, accepted-socket handoff, peer identity, process lifecycle, namespace isolation, inherited descriptors and seccomp behavior on every supported architecture.
7. Complete dedicated-host runtime crash, timeout, abort, overload, socket-rotation and service-restart qualification with synthetic evidence only; the in-process parser tests already cover timeout, abort, overload and socket rotation.
8. Obtain independent parser/security review and retain signed qualification evidence.

## Preliminary dependency advisory and licence snapshot

Point-in-time public-source check performed 2026-12-08; this is preliminary engineering due diligence, not an independent security or legal opinion.

- `pdfjs-dist@6.5.438`: Snyk's package page reports no known direct vulnerabilities for this version and lists Apache-2.0. Its direct-package view explicitly excludes vulnerabilities in dependencies: https://security.snyk.io/package/npm/pdfjs-dist
- `tesseract.js@7.0.0`: Snyk's package page reports no known direct vulnerabilities for this version and lists Apache-2.0. Its direct-package view excludes dependency vulnerabilities: https://security.snyk.io/package/npm/tesseract.js
- `@jsquash/jpeg@1.6.0`: npm package metadata lists Apache-2.0; the package bundles a WebAssembly JPEG codec, so upstream codec notices and transitive/bundled component attribution still require review: https://www.npmjs.com/package/@jsquash/jpeg

The latest SPDX 2.3 SBOM was generated by Syft 1.57.2 from candidate run 48143033182 and retained as artifact `metadusk-identity-sbom-review` (artifact ID `16208470923`, SHA-256 `7d6d4ff9ee7d44139c2706e82ae54f4f8434e9f50856e9571ecc9a1914c623e2)). It enumerates 66 package/workflow records. Declared package licences are 34 MIT, 6 Apache-2.0, 3 BSD-3-Clause, 2 ISC, 1 BSD-2-Clause and 4 internal `UNLICENSED` packages. The two private application packages that were previously missing SPDX declarations now explicitly declare `UNLICENSED` in both `package.json` and the root npm lockfile metadata. The remaining 16 `NOASSERTION` records consist of 14 GitHub Actions references and two non-package/workflow metadata records; exact pinned action tags (`actions/checkout@v7.0.1`, `actions/setup-node@v7.1.0/v7.2.0`, `actions/upload-artifact@v7.0.2`) were checked against their upstream MIT licence files.

The verification CI dependency-audit/SBOM job passed. This inventory does not establish that every transitive advisory, bundled codec notice, patent grant or update-policy obligation has been independently reviewed. Keep the independent dependency/security/legal review item OPEN until the lockfile, codec notices and update policy receive documented review.

## Verification status

PR #178 candidate verification (not yet merged to `main`):

- Commit: `3f5b35f7343d3d2feeee02bbd8b46c017757d809`
- GitHub Actions run: [48143033182](https://github.com/Iamgetty/metadusk-identity/actions/runs/48143033182)
- Result: all 12 jobs passed, including service typecheck/tests, 164 compiled service tests, 43 evidence-parser `.mjs` tests, identity-core tests, SDK and CLI checks, x86_64/aarch64 parser seccomp qualification, MTS isolated runtime qualification, container/Compose validation, secret/dependency/SBOM checks and the production-release-gate check.
- The 43 parser tests include direct operator and text-item budget regressions, recursive Form XObject rejection, progressive multi-scan JPEG validation, legal PNG ancillary placement, parser Unix-socket rotation, the seeded 16-case PDF mutation corpus and the existing deterministic PNG/JPEG mutation cases.
- The production-release-gate job passed by confirming that production remains gated. This is not a production deployment or approval.

These are automated CI observations. They do not substitute for independent fuzzing, independent parser review or dedicated-host qualification. No local test execution is claimed by this report.

## Protected non-production host: read-only preflight (2026-12-08)

A narrowly scoped, read-only qualification inventory was performed on the authorized MTS non-production EC2 host in `eu-north-1` using Systems Manager. No host configuration, service, container, image, credential, document, provider, trust anchor or data was changed. No parser request or synthetic evidence submission was sent to the running host.

### AWS and host posture observed

- EC2 instance state is `running`; EC2 instance, system and attached-EBS status checks are all `ok`.
- Systems Manager reports the node `Online`, with a current SSM Agent and successful association status.
- Host OS is Amazon Linux 2023; x86_64 kernel 6.18.62.
- Root EBS volume is 16 GiB gp3 and encrypted.
- IMDSv2 is required.
- The attached security group has no inbound rules. Egress includes TCP 443 to the internet and Cloudflare Tunnel TCP/UDP 7844 to the listed Cloudflare address ranges.
- The MTS host auto-stop service/timer files exist, but `mts-host-auto-stop.timer` is **disabled and inactive**. Its configured 22-hour poweroff is therefore not currently enforced. This is a cost-control/operations blocker; it was not enabled because this qualification was read-only.
- Host resource snapshot: 829 MiB available memory, 8.8 GiB free root-disk space, low load. These are point-in-time observations, not capacity qualification.

### Parser container posture observed

For the running release-labelled staging API/parser pair and the separate parser qualification pair:

- API and parser processes run as UID/GID `65532`.
- Effective, permitted and bounding Linux capabilities are zero; `NoNewPrivs=1`; `Seccomp=2` with one active filter (Docker's configured built-in seccomp profile).
- Containers are non-privileged with read-only root filesystems and `no-new-privileges:true`; parser sidecars use `network_mode=none`.
- API and parser share a dedicated named IPC volume. The API is on an internal API network, not the parser's network.
- The parser Unix socket exists as a socket with mode `0600`, owner/group `65532:65532`; the sidecar's `/proc/net/unix` reports the listening socket.
- The observed runtime limits include 512 MiB memory, 1 CPU, 32 PIDs, no core dumps, a 64-descriptor parser `nofile` limit, and a 16 MiB `noexec,nosuid,nodev` temporary filesystem. Container logs use the `none` driver.
- The MTS one-shot systemd launcher matches the repository's current `mts-runtime.service` definition. The separate systemd parser socket/service files are reference-only and are not installed on this Docker-sidecar host; the parser is actually isolated by the Docker network and container controls described above.

### Deployment identity and unresolved host gates

- The release-labelled MTS staging pair reports OCI revision `b0aab80a86b9274ffcf4c9d13ab2b9d1f499c0fc`. This is not PR #178's candidate head `f888baa66be7c44b4c438875760016e93669b06b`; the candidate parser changes have not been deployed to this host.
- Four MTS API/parser pairs were present at the time of inspection. This duplicate-stack inventory needs an owner-reviewed explanation and lifecycle/cost reconciliation; no containers were stopped or removed.
- A separate qualification image had no OCI source-revision label. The native launcher existed as a root-owned, mode-`0555` ELF binary, but the launcher SHA-256 differed between the release-labelled and unlabelled qualification stacks. Without build provenance linking each binary digest to a reviewed source commit and CI artifact, the exact deployed launcher cannot be independently attested.
- The parser socket and isolation metadata are positive static observations only. No accepted-socket handoff, peer identity, inherited-descriptor, seccomp syscall allowlist, crash/timeout/abort/overload, socket rotation or service-restart scenario was exercised on this host. Those tests would require an explicitly approved synthetic runtime test plan and must not use real evidence.
- The candidate code remains unmerged. Therefore these observations do not qualify PR #178's code, do not constitute a full dedicated-host runtime qualification, and do not replace independent fuzzing, review or signed evidence.

**Host preflight disposition:** PARTIAL / NOT QUALIFIED. The read-only checks confirm a running, SSM-managed, encrypted, no-inbound host and meaningful container isolation controls. The disabled auto-stop timer, multiple concurrent MTS stacks, missing provenance on the older qualification image, and absence of candidate-code deployment and active runtime test evidence prevent Batch 04 host qualification from closing.

## Decision

Batch 04 remains OPEN pending merge and integrated-main verification, the full independent fuzzing campaign, dedicated-host runtime qualification of a provenance-linked candidate image, independent dependency/parser review and signed qualification evidence. The protected host has now received a read-only preflight only; no production host, customer evidence, real identity document, production credential, provider or trust anchor was accessed or changed.

**Production remains NOT APPROVED.**


## Evidence refresh — 2026-12-08 (PR #178 current head)

This section supersedes earlier candidate-head and workflow-run references above where they differ. It does not change the OPEN disposition or claim independent qualification.

- PR #178 remains open, unmerged and mergeable; current head is `7aed3f114a60ac6ef6d68c6be2cf1d0adabfb127`.
- Latest-head Verification Platform CI: [run 48148433334](https://github.com/Iamgetty/metadusk-identity/actions/runs/48148433334) — completed successfully; all 12 jobs passed.
- Latest-head GitHub-hosted synthetic staging runtime smoke: [run 48148433318](https://github.com/Iamgetty/metadusk-identity/actions/runs/48148433318) — passed.
- Latest-head DII signer Worker configuration dry-run: [run 48148433322](https://github.com/Iamgetty/metadusk-identity/actions/runs/48148433322) — passed; no Worker deployment.
- The current PR review inventory has no inline review threads. The only recorded review submission is DISMISSED; this is not an independent approval.
- The read-only host preflight remains PARTIAL / NOT QUALIFIED. The host's observed release revision is not this PR candidate; do not infer that PR #178 is running there.
- No merge, host mutation, active host parser test, production deployment, route activation, credential use or trust-anchor change was performed.

### Circle 2 close-out decision

Circle 2 is **implementation-complete at candidate/CI level, but not assurance-complete or launch-approved**. The remaining close-out gates are:

1. Repository owner approval and merge of PR #178, followed by verification on the resulting integrated `main` SHA.
2. Independent malformed-image/PDF fuzzing with a retained corpus, coverage report, reproducible findings and reviewer identity.
3. Provenance-linked qualification of the exact candidate parser/launcher on the dedicated non-production host, including approved synthetic runtime scenarios.
4. Owner-reviewed explanation and lifecycle/cost reconciliation for the duplicate MTS stacks; the host auto-stop timer is currently disabled/inactive and must be resolved by an authorized operator.
5. Independent parser/security and dependency/licensing review, with signed findings and disposition.
6. A final evidence index tying source SHA, build artifacts, SBOM digest, CI run IDs, host image/launcher digests, test corpus and signed reviews together.

Production remains **NOT APPROVED** until all applicable release gates are independently evidenced and the explicit production approval process is completed. Do not treat the final-circle handoff as permission to deploy.


## Post-merge integration record — 2026-12-08

PR #178 was merged by explicit repository-owner approval.

- PR: https://github.com/Iamgetty/metadusk-identity/pull/178
- Merge commit on `main`: `df2bce48355608dcc2023cf1ef8d82f3e492a4fd`
- Merged at: 2026-12-08 20:07:34 UTC
- Exact PR head merged: `4ce572e7903de02e7ad5da0c26d6391e8efa4637`
- Verification Platform CI for that exact PR head: [run 48149428665](https://github.com/Iamgetty/metadusk-identity/actions/runs/48149428665) — all 12 jobs completed successfully, including service tests, ARM64/x86_64 parser seccomp qualification, isolated MTS image qualification, SBOM/dependency checks and confirmation that production remains gated.
- A separate post-merge push-triggered workflow run for the merge commit was not returned by the workflow-run lookup at the time of this record; the PR-head CI result is recorded as pre-merge evidence, not misrepresented as a distinct post-merge run.

**Updated disposition:** Repository implementation is merged into `main` and the exact merged PR head passed the full CI matrix. Batch 04 remains **OPEN for assurance close-out**: independent fuzzing, independent parser/security and dependency/licensing review, provenance-linked dedicated-host qualification, host lifecycle/cost reconciliation and signed final evidence remain outstanding. Production remains **NOT APPROVED**. No production deployment, route activation, protected-host mutation or production credential/trust-anchor use was performed.
