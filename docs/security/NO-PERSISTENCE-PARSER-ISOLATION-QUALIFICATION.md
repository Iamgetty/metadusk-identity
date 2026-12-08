# No-Persistence Parser Isolation Qualification (NP-07)

**Status: OPEN — source-level bypass closed; deployment and isolation evidence required.**  
**Production status: NOT APPROVED.**

## Scope

NP-07 reviews the boundary between the verification API and the disposable evidence parser: production launch selection, Unix-domain socket trust, process identity, kernel restrictions, and the effective systemd/container isolation profile.

This is a source review and regression change only. No production host, shared TradeMate infrastructure, customer evidence, production credentials, or provider was accessed or changed.

## Finding NP07-01 — production inline-parser override bypass

### Evidence

apps/verification/src/evidence-validation-process.ts previously allowed the inline child-process path when both NODE_ENV=production and METADUSK_PARSER_ALLOW_INLINE_CHILD=true.

That contradicted the documented production requirement that the parser must be reached through the isolated METADUSK_PARSER_SOCKET service. The inline child process receives resource limits through the native launcher when configured, but it does not establish the separately documented systemd socket-activated service boundary, per-connection service cgroup, or network namespace.

### Change made

The production check now rejects the request whenever NODE_ENV=production and METADUSK_PARSER_SOCKET is absent. The inline override no longer weakens this rule.

A regression test explicitly sets METADUSK_PARSER_ALLOW_INLINE_CHILD=true, removes the socket configuration, and asserts that the parser rejects with EvidenceParserUnavailableError.

This is a source-level fix. It does not prove that the configured socket points to the intended service.

## Existing native launcher controls observed

apps/verification/scripts/evidence-parser-launcher.c currently:

- Supports explicit seccomp audit architectures for x86_64 and aarch64; compilation fails on other architectures.
- Applies hard CPU, open-file, file-size, and core-dump resource limits.
- Sets PR_SET_NO_NEW_PRIVS and PR_SET_DUMPABLE=0.
- Closes file descriptors from 3 upward before executing Node.
- Installs a seccomp filter that denies socket creation, connect, bind, listen, accept/accept4, and io_uring setup/entry/registration syscalls.
- Fails closed if any required setup step fails.

These are source observations, not proof that the launcher is the executable used by a running service or that the service is correctly isolated.

### Parser socket response buffer lifecycle

The API-side Unix-socket response reader now copies bounded response chunks into a replacement buffer, then overwrites both the prior accumulated buffer and the delivered chunk. The overflow path overwrites the incoming chunk before failing closed. The final response buffer is also overwritten when the request settles. This is best-effort cleanup of mutable Node buffers; it does not prove zeroization of kernel socket buffers, runtime copies, or immutable strings.

### Automated native-launcher regression probe

A Linux CI integration test compiles the launcher and a minimal synthetic probe, then executes the probe through the launcher. It asserts that:
- The launcher supplies a clean environment (no inherited PATH).
- PR_SET_NO_NEW_PRIVS is active in the executed process.
- A seccomp filter is active.
- Creating an IPv4 network socket fails with EPERM.
- `connect`, `bind`, `listen`, `accept`, and `accept4` are denied with EPERM.
- The available `io_uring_setup`, `io_uring_enter`, and `io_uring_register` syscalls are denied with EPERM.
- AF_UNIX socketpair remains available for local IPC.

This verifies the selected launcher behavior on the CI runner architecture only. It does not prove the deployed binary hash, systemd namespace, socket ownership/peer identity, host policy, or behavior on every supported architecture. Dedicated-host evidence remains mandatory.


## Remaining qualification findings

### NP07-02 — Unix socket trust and access control not proven

The current API source performs more than lexical path validation. Before connecting, it requires a canonical absolute path within the platform path-length bound; uses `lstat` to require a real socket rather than a symlink; requires the socket owner UID to equal the API process UID and the socket mode to be exactly `0600`; resolves and checks the immediate parent directory; and requires that directory to be a real directory owned by root or the API UID with no group/world write bits. Regression tests cover world-readable sockets, symlink socket paths, and group/world-writable socket directories. These checks are useful source-level controls, but they do not authenticate the listening peer (for example, through `SO_PEERCRED`), prove that the configured path belongs to the expected systemd socket unit, or independently eliminate every time-of-check/time-of-use race. The source also does not enforce a separate socket group ACL: access is constrained by the API UID and exact socket mode.

Required evidence:
- Dedicated, non-world-writable socket directory owned by the intended service account.
- Socket mode/group restrict connection to the API identity only.
- No symlink or path-replacement opportunity in the socket directory.
- Peer identity is constrained by OS permissions and, where supported, verified with peer credentials.
- Only the expected parser service can receive the evidence IPC payload.

Do not treat a successful connection to an arbitrary Unix socket as parser isolation.

### NP07-03 — systemd socket/service boundary not deployment-qualified

Source comments describe systemd socket activation, per-connection parser processes, cgroups and a no-network namespace. No effective host unit state or deployed configuration was inspected in this audit.

Required evidence from a dedicated non-production Metadusk host:
- Exact .socket and .service/template unit files and their hashes.
- systemctl cat, systemctl show, and systemd-analyze security output for the effective units.
- Accept=yes/per-connection behavior confirmed, with the expected accepted socket passed through the configured standard descriptor.
- PrivateNetwork=yes or an equivalently verified network namespace; do not infer a namespace from seccomp alone.
- Dedicated User/Group, NoNewPrivileges, filesystem protections, capability restrictions, syscall policy, cgroup limits, and restart/timeout behavior.
- A runtime test proving the parser cannot reach external network destinations and cannot access unrelated host paths or services.

### NP07-04 — native seccomp profile not runtime-qualified

The launcher denies selected network and io_uring syscalls, but a seccomp filter is not a complete substitute for namespace isolation or descriptor hygiene.

Required evidence:
- Exact launcher binary hash and build provenance on the host.
- Runtime confirmation that the launcher executes before Node and that the filter is active in the parser process.
- Architecture-specific tests for every supported CPU architecture.
- Negative tests for socket/connect/bind/listen/accept and io_uring syscalls.
- Verification that no privileged or network-capable file descriptors are inherited as stdin/stdout/stderr.
- Review of any additional syscalls or file descriptors required by the parser libraries.

### NP07-05 — production socket configuration and lifecycle not proven

Required evidence:
- METADUSK_PARSER_SOCKET is injected from an approved deployment configuration and cannot be overridden by untrusted request data.
- Socket path is stable, private and protected from replacement.
- API and parser service restart, crash, timeout, overload and socket-rotation tests fail closed.
- The API does not fall back to inline parsing when the socket is missing, inaccessible, misconfigured or returns an invalid response.
- Synthetic canary payloads only; no real identity documents or biometrics.

## Verification plan

Run only on a dedicated, approved non-production Metadusk host:

1. Record OS/kernel/systemd versions, architecture, service account IDs, unit files, launcher hash and effective service properties.
2. Inspect socket directory ownership, permissions, symlink status and service activation behavior.
3. Confirm one parser process is created per accepted connection and is terminated after the request.
4. Verify namespace isolation and seccomp restrictions with safe negative tests.
5. Inspect inherited file descriptors and process capabilities.
6. Exercise valid, invalid, oversized, timed-out, aborted, disconnected, overloaded and restarted parser cases using synthetic payloads.
7. Confirm missing socket configuration and all parser startup/connection failures return a closed failure without inline fallback.
8. Have an independent reviewer inspect the evidence and sign off.

Do not run these checks on a shared TradeMate host. Do not send production/customer data, provider credentials, or real identity evidence to the test service.

## Acceptance criteria

NP-07 can be closed only when:
- The production inline override is removed and regression tests pass on the exact reviewed commit.
- The socket directory, socket ACLs and peer boundary are proven.
- Effective systemd socket/service configuration and per-connection lifecycle are verified on the dedicated host.
- Network namespace and seccomp restrictions are demonstrated with negative runtime tests.
- Failure modes remain fail-closed with no inline fallback.
- Independent security review accepts the evidence.

## Decision

The source-level inline-parser bypass is addressed. NP-07 remains OPEN because socket trust, deployed systemd configuration, namespace isolation, inherited descriptor review and runtime seccomp evidence are not available.

**Production remains NOT APPROVED.** No deployment, production host, customer data, provider activation, key, or trust-anchor change was performed.


## Batch 04 candidate source-hardening update

The Batch 04 candidate adds the following source-level controls:

- The PNG validator now overwrites its temporary concatenated compressed-IDAT buffer after inflation, including when inflation throws. It also rejects indexed-color PNG pixels whose decoded palette index is outside the actual PLTE entry count.
- The PDF.js parser now receives an explicitly retained input `Uint8Array`; after PDF.js document teardown, that copy is overwritten. XFA support is disabled for structural evidence parsing. The installed PDF.js 6.5 API no longer exposes the legacy `isEvalSupported` option in its typed document parameters, so the candidate does not pass an unsupported or ignored option. This remains best-effort JavaScript memory cleanup; PDF.js/native/runtime copies and kernel buffers cannot be proven zeroized by source inspection.
- Before connecting to a configured parser socket, the API now requires a canonical absolute path, a real AF_UNIX socket (not a symlink), socket ownership by the API process UID, exact mode 0600, and a canonical immediate parent directory owned by root or the API UID with no group/world write permission. The reference systemd unit uses `SocketUser=metadusk-api`, `SocketMode=0600`, and a root-owned 0755 runtime directory, matching these checks.
- Regression tests cover rejection of world-readable sockets, symlink socket paths and group/world-writable socket directories. Existing socket tests now create 0600 socket files.

These changes reduce accidental socket substitution and some mutable-buffer retention, but they do not authenticate peer credentials through SO_PEERCRED, eliminate all path replacement races independently of trusted directory ownership, prove the effective host units, or establish deployed namespace/seccomp behavior. NP-07 remains OPEN pending dedicated-host evidence and independent review.


## Batch 05 candidate source-hardening update

- Verification runtime enablement now fails closed when `NODE_ENV` is unset, unknown, `staging` without explicit approval, or `production`. Only explicit `development`/`test` modes or `staging` with `METADUSK_VERIFICATION_STAGING_APPROVED=true` can execute verification. The standalone production entry still enforces `NODE_ENV=production` before loading configuration.
- OIDC JWT base64url decode buffers, signing-input/signature buffers, parsed header/claims objects and raw JWKS JSON objects are now cleared after validation/key extraction. The key cache retains only copied public RSA fields required for verification.
- The HTTP verification handler now retains only the validated tenant identifier needed for the request, then clears the rest of the validated identity and authorization objects before proceeding.
- Provider HTTP transport clears its mutable `Headers` values after both successful and failed network requests. The HTTP adapter also best-effort clears the provider-supplied header object after use. Request bytes and provider response objects continue to be cleared as documented.

These are best-effort JavaScript object/buffer cleanup measures. Immutable strings, runtime/native copies, fetch implementation internals, kernel/network buffers, provider-owned state and any third-party logging/telemetry remain outside source-level zeroization guarantees. No customer provider was activated or tested.


## Current-main socket trust reconciliation — 2026-12-05

The socket trust checks described above are present in current `main`, not merely proposed. `isTrustedParserSocket()` performs the following checks before the connection is opened:

- The configured path is canonical and absolute, has no embedded NUL or surrounding whitespace, and is within the Unix socket path-length bound.
- The immediate parent path resolves to itself; the socket entry is inspected with `lstat` and must be an actual socket.
- The socket owner UID must match the API process UID and its permission bits must be exactly `0600`.
- The immediate parent must be a real directory, owned by root or the API UID, with no group/world write bits.
- Regression tests exercise world-readable socket rejection, symlink socket rejection, and group/world-writable parent-directory rejection.

The reference socket unit declares `SocketUser=metadusk-api`, `SocketGroup=metadusk-api`, `SocketMode=0600`, `DirectoryMode=0755` and `Accept=yes`. The parser service template declares a dedicated non-root user/group, `PrivateNetwork=yes`, `RestrictAddressFamilies=AF_UNIX`, empty capability sets, `NoNewPrivileges=yes`, resource limits and a four-second runtime ceiling. These are checked-in reference unit files, not evidence that systemd installed or loaded them on a host.

Residual limitations remain: the API does not verify the connected peer using `SO_PEERCRED`; the source check and subsequent connect are separate operations; and a parent directory owned by the API UID remains writable by that UID even when group/world write bits are absent. The intended systemd deployment should use a root-owned runtime directory and must be verified with effective ownership/mode output. Do not infer peer identity or deployed socket activation from the source checks alone.

The older PR #40 branch is closed and was not merged wholesale. Current-main implementation and tests must be treated as the source of truth; its historical documentation must not be treated as deployed evidence.
