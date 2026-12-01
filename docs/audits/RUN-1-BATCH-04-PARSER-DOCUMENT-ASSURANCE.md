# Run 1 — Batch 04: Parser, document and verification assurance

## Status

In progress. This is a source-level parser/document assurance pass and automated regression effort. It is not a completed fuzzing campaign, independent parser assessment, dedicated-host runtime qualification or production approval.

Candidate PR: https://github.com/Iamgetty/metadusk-identity/pull/45  
Stacked on Batch 03 PR #44; this branch must not be merged independently of its base.

## Finding B04-001 — Temporary parser copies were not consistently overwritten

**Severity:** Low (sensitive-memory minimization)

### Evidence
- The PNG validator concatenated compressed IDAT chunk views into a new mutable buffer for zlib inflation but did not explicitly overwrite that temporary concatenation after inflation.
- The PDF parser passed a new Uint8Array copy directly into PDF.js without retaining a separate wipeable copy. PDF.js may transfer and detach its input typed array.

### Candidate remediation
- Retain the concatenated PNG compressed-data buffer and overwrite it in a finally block after inflation.
- Retain a wipeable source Uint8Array and pass a separate worker-transfer copy to PDF.js. Destroy the PDF.js document task, then overwrite both buffers where they remain attached.
- Keep the existing raw decompression buffer and scanline working buffers cleanup.

### Limits
This is best-effort mutable-buffer cleanup. It does not prove zeroization of immutable strings, PDF.js internal copies, native allocations, garbage-collected objects, kernel buffers or hardware memory.

## Finding B04-002 — Indexed PNG palette references were not validated

**Severity:** Moderate (malformed image acceptance)

The PNG parser validated PLTE structure and indexed bit-depth limits but did not check whether each reconstructed pixel index referred to an actual palette entry. A structurally CRC-valid indexed PNG could therefore reference a missing palette entry.

### Candidate remediation
- Track the actual PLTE entry count.
- Reconstruct indexed-color scanlines and decode each packed pixel index according to bit depth.
- Reject any pixel index greater than or equal to the PLTE entry count.
- Add synthetic valid/invalid indexed PNG regression cases.

## Finding B04-003 — Parser socket path trust was not checked by the API

**Severity:** Moderate (local IPC endpoint substitution)

The API previously checked that METADUSK_PARSER_SOCKET was an absolute bounded path, then connected to it. It did not check whether the configured path was a symlink, whether the target was an AF_UNIX socket, the socket owner/mode, or the immediate parent directory permissions.

### Candidate remediation
- Require a canonical absolute path and canonical immediate parent directory.
- Use lstat so symlink socket paths are rejected.
- Require an actual AF_UNIX socket owned by the API process UID with exact mode 0600.
- Require the immediate parent directory to be a real directory owned by root or the API UID and not group/world writable.
- Add negative tests for world-readable socket mode, symlink path and group/world-writable parent directory.

### Limits
This does not verify peer credentials through SO_PEERCRED or independently eliminate every possible time-of-check/time-of-use race. Safety still relies on the parent directory being protected by trusted OS ownership and permissions. Effective systemd units and runtime host behavior remain unverified.

## Finding B04-004 — XFA parsing was not explicitly disabled

**Severity:** Low (parser attack-surface reduction)

The PDF.js document options did not explicitly disable XFA handling for this structural evidence parser. The installed PDF.js 6.5 API no longer exposes the older isEvalSupported parameter in DocumentInitParameters; the candidate does not pass an unsupported or ignored option.

### Candidate remediation
- Set enableXfa to false.
- Keep the parser pinned to the current PDF.js 6.5 line and rely on its supported parser API; do not inject a removed legacy option.
- Retain the existing PDF page, operator, text, image-size, input-size and process time/heap limits.
- Continue rejecting JavaScript actions, attachments, form fields and open actions.

This reduces parser features but is not a substitute for current PDF.js dependency monitoring, fuzzing or independent parser review.

## Existing controls reviewed

- Image evidence input capped at 5 MiB per item and 12 million pixels.
- PNG chunk lengths and CRCs checked; IDAT compressed bytes capped; decompressed bytes capped at 64 MiB; all five PNG scanline filters reconstructed.
- JPEG marker/segment framing and frame dimensions checked; only supported baseline/progressive frame modes accepted.
- PDF evidence capped at 5 MiB; pages capped at 20; operator count capped at 100,000; text items capped at 10,000.
- PDF JavaScript actions, open actions, attachments and interactive form fields rejected.
- Parent parser IPC capped at 14 MiB; response capped at 8 bytes; parser concurrency capped at two; deadline capped at 3 seconds.
- Production requires the configured systemd AF_UNIX socket; no inline parser fallback.
- Native launcher applies CPU, file-size, open-file and core limits, no-new-privileges, non-dumpable process state, descriptor closure and seccomp network/io_uring denials.
- Systemd service reference includes per-connection instances, private network namespace, AF_UNIX-only address family, filesystem protections, resource limits and non-journalled parser output.

These are source and CI observations. The systemd files are reference configuration and have not been proven effective on a deployed host.

## Remaining qualification work

1. Run an independently designed malformed-image/PDF fuzzing campaign with retained corpus and coverage evidence.
2. Test decompression bombs, parser CPU/memory exhaustion, pathological PDF object graphs, malformed xref tables, JPEG marker sequences, PNG ancillary-chunk ordering and multi-scan edge cases.
3. Independently review PDF.js and image parser dependency advisories, licensing and update policy.
4. Qualify the exact native launcher binary and systemd units on a dedicated non-production Metadusk host.
5. Verify socket ownership, permissions, accepted-socket handoff, peer identity, process lifecycle, namespace isolation, inherited descriptors and seccomp behavior on every supported architecture.
6. Run runtime crash, timeout, abort, overload, socket-rotation and service-restart tests with synthetic evidence only.
7. Obtain independent parser/security review and retain signed qualification evidence.

## Verification status

The candidate changes and tests are in PR #45. Exact-head CI has passed on the source head recorded below. No local test execution is claimed.

## Decision

Batch 04 remains OPEN. No production host, customer evidence, real identity document, production credential, provider or trust anchor was accessed or changed.

**Production remains NOT APPROVED.**


## Candidate verification update — 2026-12-01

Exact candidate source head `c7341d09c1ae8ba54c2b191ecb2e17363aec1833` passed all seven jobs in both push workflow run `46686154710` and PR workflow run `46686173855`. The runs passed service typecheck/tests (including parser socket trust and indexed-PNG tests), Identity Core/PostgreSQL tests, SDK, CLI, self-hosted container/Compose validation, secret/dependency/SBOM checks and the production-release gate. The workflow branch filters were expanded to include the remaining assurance, privacy, runtime, cryptography, resilience, compliance, assessment and release work branches so stacked PRs receive CI. This report update itself creates a documentation-only commit; CI for that new head must complete before PR #45 is considered fully verified. No local test execution is claimed.

PR #45 remains draft and unmerged. Dedicated-host parser qualification, independent fuzzing and independent review remain outstanding. Production remains NOT APPROVED.
