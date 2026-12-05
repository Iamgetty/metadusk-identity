# Run 1 — Batch 04: Parser, document and verification assurance

## Status

OPEN — source-level hardening has advanced on `main`; independent parser assurance and deployed-host qualification remain outstanding. This report is not a completed fuzzing campaign, independent parser assessment, dedicated-host runtime qualification or production approval.

The historical candidate PR #45 is superseded by parser hardening already integrated into current `main`. Do not merge PR #45 or its stale branch as a unit. Current main includes hardened parser IPC socket-path and ownership checks, fail-closed behavior when the parser is unavailable, sensitive-buffer cleanup, and native launcher/seccomp qualification coverage. These repository observations do not prove effective controls on a deployed host.

## Findings and current disposition

### B04-001 — Temporary parser copies were not consistently overwritten

**Severity:** Low (sensitive-memory minimization)

The original concern covered temporary PNG compressed-data and PDF input copies. Current main includes bounded sensitive-memory cleanup paths and regression coverage. This is best-effort cleanup only; it does not prove zeroization of immutable strings, PDF.js internal copies, native allocations, garbage-collected objects, kernel buffers or hardware memory.

### B04-002 — Indexed PNG palette references were not validated

**Severity:** Moderate (malformed image acceptance)

The original finding concerned indexed-color pixels referencing palette entries that did not exist. The historical PR #45 candidate added palette-index validation and synthetic regression cases, but PR #45 is not the integration baseline. Before closing this finding, verify the current-main parser implementation and retain a direct regression test proving out-of-range packed palette indices are rejected. This report does not claim that the historical PR itself was merged.

### B04-003 — Parser socket path trust was not checked by the API

**Severity:** Moderate (local IPC endpoint substitution)

Current main contains hardened socket path/type/ownership/mode and parent-directory checks, plus fail-closed behavior. The controls reduce endpoint-substitution risk but do not independently eliminate every time-of-check/time-of-use race or prove peer identity through OS peer credentials. Effective systemd units and deployed-host behavior remain unverified.

### B04-004 — XFA parsing was not explicitly disabled

**Severity:** Low (parser attack-surface reduction)

The historical candidate proposed explicitly setting `enableXfa: false` while avoiding removed PDF.js options. Verify the exact current-main PDF.js document initialization options and preserve a regression assertion that XFA is disabled. Do not infer resolution solely from PR #45's historical candidate.

## Existing repository controls

- Image evidence input and pixel counts are bounded.
- PNG chunk framing, CRCs, decompressed sizes and scanline reconstruction are validated.
- JPEG marker/segment framing and dimensions are checked.
- PDF evidence, page count, operator count and text-item count are bounded.
- Active PDF features such as JavaScript actions, open actions, attachments and interactive form fields are rejected.
- Parser IPC input/response sizes, concurrency and deadlines are bounded.
- Production parser execution requires the configured systemd AF_UNIX socket; there is no inline parser fallback.
- Native launcher and seccomp tests cover syscall restrictions and local IPC behavior.
- CI exercises x86_64 and ARM64 parser qualification paths.

These are repository and CI observations only. They do not establish effective systemd configuration, host kernel behavior, deployed namespace isolation, operational monitoring or production readiness.

## Remaining qualification work

1. Verify current-main regression coverage for indexed PNG palette bounds and disabled XFA; add or repair tests if absent.
2. Run an independently designed malformed-image/PDF fuzzing campaign with retained corpus, coverage and reproducible findings.
3. Test decompression bombs, parser CPU/memory exhaustion, pathological PDF object graphs, malformed xref tables, JPEG marker sequences, PNG ancillary-chunk ordering and multi-scan edge cases.
4. Independently review PDF.js and image-parser dependency advisories, licensing and update policy.
5. Qualify the exact native launcher binary and systemd units on a dedicated non-production Metadusk host.
6. Verify socket ownership, permissions, accepted-socket handoff, peer identity, process lifecycle, namespace isolation, inherited descriptors and seccomp behavior on every supported architecture.
7. Run runtime crash, timeout, abort, overload, socket-rotation and service-restart tests with synthetic evidence only.
8. Obtain independent parser/security review and retain signed qualification evidence.

## Verification status

Current-main CI includes parser qualification jobs, including architecture-specific seccomp and isolated parser-sidecar exercises. Those automated checks are not a substitute for independent fuzzing or dedicated-host qualification. No local test execution is claimed by this report.

## Decision

Batch 04 remains OPEN pending direct current-main regression verification, independent fuzzing, dedicated-host qualification and independent review. No production host, customer evidence, real identity document, production credential, provider or trust anchor was accessed or changed.

**Production remains NOT APPROVED.**
