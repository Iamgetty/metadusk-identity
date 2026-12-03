# MTS document-processing qualification gate

Status: **decoder implementation added; qualification incomplete; production use remains blocked**.

This document defines the evidence required before a document parser or image decoder can be enabled in Metadusk Trust Services (MTS). Passing unit tests or structural preflight is not sufficient.

## Security boundary

- Treat every uploaded PDF, JPEG and PNG as hostile input.
- Parsing and decoding must run in a disposable, isolated worker process with no network access, no customer credentials, no provider credentials, no writable durable storage, and a narrowly scoped input/output channel.
- The MTS API process must not load native image/PDF decoder libraries to process untrusted evidence.
- Enforce input byte limits before IPC, decoded pixel/page limits before expensive work, wall-clock and CPU limits, memory limits, file-descriptor limits, and bounded output size.
- A timeout, crash, malformed output, worker restart, resource-limit breach, or policy violation must fail closed. Do not retry the same hostile input automatically.
- Do not persist evidence, extracted text, thumbnails, parser output, or diagnostics containing personal data. Keep temporary artifacts in memory or an explicitly approved ephemeral worker filesystem that is destroyed with the worker.

## Current implementation record

- JPEG pixel decoder: `@jsquash/jpeg@1.6.0`, pinned in `package.json` and `package-lock.json`; package integrity is recorded in the lockfile. The package has no runtime dependencies and is licensed Apache-2.0. Its decoder is a WebAssembly build of MozJPEG 3.3.1; the codec notice identifies the underlying IJG, modified BSD-3-Clause and zlib licensing terms. Preserve the upstream package and codec notices in distributed artifacts.
- JPEG decoding occurs only after bounded JPEG marker/segment preflight and only inside `evidence-validation-child.js`, which is launched as a disposable parser process. The API process does not import the decoder. The worker compiles the pinned WASM module locally; no network fetch or remote WASM locator is configured.
- The worker rejects compressed JPEG input above 5 MiB and preflight rejects images above 12 million pixels. The current JPEG preflight deliberately supports only 8-bit Huffman DCT baseline (SOF0) and progressive (SOF2) frames; arithmetic-coded, lossless, differential and other unsupported JPEG processes are rejected rather than guessed. The existing systemd profile imposes 512 MiB memory, 100% CPU quota, four-second service lifetime, 64 file descriptors, no network namespace, and the native launcher imposes a two-second CPU limit. The parent API deadline remains three seconds. Decoded RGBA bytes are overwritten after validation; the worker is then terminated.
- Automated tests now generate baseline and progressive JPEG fixtures and require successful pixel decoding; malformed JPEG bytes must fail. These tests are implementation checks, not a fuzzing corpus or independent security qualification.
- PNG processing reconstructs and validates non-interlaced scanlines under a strict inflate-output cap; it is not a general-purpose PNG rendering/normalization pipeline. PDF.js remains a structural parser with bounded page/operator/text extraction.
- The npm package publishes prebuilt WebAssembly. The repository has not yet demonstrated a reproducible rebuild of the exact distributed WASM bytes, a complete SBOM/license scan for the embedded codec, or independent security review. These remain release blockers.

## Required decoder qualification

For each selected decoder and pinned version, record:

1. Maintained upstream project, license, exact package/version and integrity hash.
2. Supported formats and explicit unsupported-feature policy.
3. Build provenance, dependency/SBOM review, vulnerability review and reproducible build evidence.
4. Isolation configuration and a demonstrated inability to access network, host secrets, unrelated files or durable storage.
5. Hard limits for compressed bytes, dimensions, total pixels, PDF pages, object count, decompressed bytes, CPU, wall time, memory and output bytes.
6. Fuzzing and adversarial corpus results, including malformed headers, truncated files, polyglots, decompression bombs, oversized dimensions, corrupt metadata, malformed color profiles, malformed PDF object graphs, embedded files, scripts, actions and encrypted documents.
7. Crash, timeout, out-of-memory and worker-kill behavior; confirm no partial result is accepted.
8. Buffer and temporary-file cleanup behavior on success, rejection, cancellation, timeout and worker termination.
9. Security review sign-off and a release-specific qualification record.

## Acceptance tests

- Valid baseline and progressive JPEGs fully decode within configured limits (automated implementation tests added).
- Valid supported non-interlaced PNGs pass bounded inflate and scanline reconstruction; unsupported interlaced PNGs are rejected.
- Truncated, malformed and adversarial files are rejected without process crash propagation or API availability impact.
- Dimensions and decoded-pixel limits are enforced before full allocation.
- A small compressed file that expands beyond the output budget is terminated safely.
- PDF active content, embedded files, interactive forms, unsupported encryption and unsupported object features are rejected according to policy.
- A PDF with excessive pages, object counts, nesting or decompressed streams is terminated within limits.
- Worker has no network egress and cannot read environment secrets or unrelated host files.
- Worker cannot create durable state; its ephemeral workspace is removed after every job or worker termination.
- Cancellation and deadline expiry terminate the worker and clear all parent-held mutable buffers.
- API returns a generic, non-sensitive rejection; logs contain no raw evidence, extracted text, identifiers or provider payloads.
- Repeated hostile submissions cannot exhaust the worker pool or bypass bounded concurrency controls.

## Release decision

The MTS worker now performs full baseline/progressive JPEG pixel decoding, reconstructs supported non-interlaced PNG scanlines, and structurally parses PDFs. This is still input hardening only: it is not malware scanning, document authenticity verification, or biometric/liveness qualification. The decoder has not passed the complete qualification gate below.

Do not enable document verification, submit evidence to a provider, or remove the production no-persistence 503 gate based on this checklist alone. Qualification requires an implementation, automated evidence from the isolated test environment, independent security review, and explicit release approval.

## Remaining non-decoder gates

- Partner-confirmed Smile ID country and exact ID-type activation records.
- Customer-owned callback receiver with durable correlation, replay protection, idempotency and final-result policy.
- Customer adapter conformance against an isolated sandbox after dependent TradeMate changes are ready.
- Approved asynchronous handoff design that preserves MTS's no-persistence boundary.


## Additional upstream and corpus findings (2026-12-03)

- The upstream jSquash repository describes Node.js support as limited/experimental and says Node.js is not its primary target. This is a material qualification risk for a server-side MTS parser even though the current Node 24 CI tests pass. Before acceptance, qualify the exact Node 24/Linux runtime under production-equivalent CPU, memory, cancellation and concurrency conditions, or replace the decoder with a server-oriented implementation that has a support posture appropriate to this service. See the upstream [jSquash README](https://github.com/jamsinclair/jSquash#usage-in-nodejs).
- The npm package documentation confirms that the package distributes prebuilt WASM and that Node.js use requires additional setup; the repository currently pins the npm tarball integrity but does not yet prove a reproducible source-to-WASM build. See [@jsquash/jpeg 1.6.0](https://www.npmjs.com/package/@jsquash/jpeg).
- A deterministic 256-case JPEG mutation regression test and isolated-parser malformed-input corpus have been added to PR #79. This is a bounded regression corpus, not coverage-guided fuzzing, long-duration fuzzing, or independent penetration testing. Preserve that distinction in release evidence.
- Public Smile ID document catalogue presence for the eight planned markets is recorded separately in [SMILE-ID-PARTNER-COVERAGE-QUALIFICATION.md](./SMILE-ID-PARTNER-COVERAGE-QUALIFICATION.md). Public catalogue presence does not prove partner-account activation or exact API ID-type support.
