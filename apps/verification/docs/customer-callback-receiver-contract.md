# MTS normalized callback delivery contract

Status: **Request-path integration implemented in the branch; provider activation remains disabled.** The authenticated verification handler can pass an opaque customer correlation identifier and trusted tenant callback configuration to an async-capable internal adapter. No customer callback URL, signing secret or provider identifier is accepted from or exposed to the customer request.

## Required flow

1. The customer creates its own durable verification-attempt record and unpredictable opaque correlation identifier.
2. The customer submits the MTS verification request with an opaque `correlationId`. The callback destination and signing secret are provisioned separately in trusted tenant runtime configuration; the request body cannot set or override either value.
3. MTS selects an approved internal adapter. For an async-capable adapter, the authenticated request path supplies a tenant-bound callback context; the adapter submits the upstream job with an MTS-owned callback URL, never the customer's URL. MTS returns HTTP 202 with a provider-neutral `accepted` result.
4. MTS receives the upstream event in a private callback route, validates its authenticity using the adapter's private protocol implementation, and rejects malformed, oversized, stale or unauthenticated events.
5. MTS extracts and validates the opaque customer correlation identifier and maps only allowlisted event fields into the versioned MTS callback schema.
6. MTS forwards the normalized event to the customer's registered callback destination. It does not forward raw upstream payloads, provider identifiers, job/user identifiers, signatures, result codes, headers or provider-specific errors.
7. The customer validates the MTS callback authentication, matches the opaque correlation identifier against its own attempt record, and atomically records the receipt and permitted state transition.
8. Duplicate, delayed, out-of-order, conflicting and non-final events are handled by the customer's durable idempotency and state machine. A non-final event must never overwrite a terminal decision.

## Customer persistence contract

The customer owns its verification attempt, correlation, callback receipt, replay/idempotency and final decision records. MTS does not persist callback URLs, verification attempts, provider job identifiers, callback receipts, evidence, normalized results or transaction records.

Do not persist raw upstream callback JSON, government identifiers, document images, selfie/biometric payloads or unfiltered provider messages. The customer stores only the minimum normalized MTS result and its own audit metadata under its approved retention policy.

## Callback security requirements

- MTS callback ingress is HTTPS-only, private to the MTS service and bounded by request size, header count/size, concurrency and deadline.
- Adapter-specific signature verification happens only inside MTS. Customer systems authenticate only the MTS callback contract.
- Customer destinations are tenant-bound and registered/allowlisted; redirects are disabled and outbound DNS/IP controls prevent SSRF and rebinding.
- MTS callback delivery uses a versioned payload, a signed delivery envelope, timestamp and unique event identifier. The customer verifies the signature, timestamp window and event identifier.
- MTS must not claim exactly-once delivery without durable state. Delivery is best-effort and customers must safely accept duplicate delivery.
- No raw payload logging, body capture in APM, secret-bearing error responses or sensitive metrics labels.
- Unknown, malformed, unauthenticated or uncorrelated events fail closed with generic responses.

## Current implementation boundary

The current branch now contains a private callback ingress route at `POST /internal/callbacks/{encrypted-state-token}` and a provider-neutral relay helper. The route is available only in explicitly allowed non-production execution modes and only when sandbox credentials, the callback-state encryption key, the protected adapter metadata file, the protected tenant callback registry and the MTS callback origin are configured. Production remains fail-closed under the existing no-persistence release gate.

The callback-state token uses AES-256-GCM with a 32-byte key loaded from a protected, owner-only runtime file named by `METADUSK_CALLBACK_STATE_KEY_FILE`; the file contains canonical base64 for exactly 32 bytes and is validated for ownership, permissions and symlink safety. The encrypted state carries the customer callback URL, the tenant's operator-provisioned delivery secret, opaque correlation value and expiry. The token is short-lived (maximum 24 hours), contains no plaintext destination or secret, and is sent only to the upstream callback endpoint. MTS does not write the token or its state to disk or a database.

The customer callback is signed over `timestamp + "." + raw_request_body` using HMAC-SHA256 and the customer-selected delivery secret. MTS sends `X-Metadusk-Event-Id`, `X-Metadusk-Event-Timestamp` and `X-Metadusk-Event-Signature` headers. The customer must verify the signature against the exact raw body and enforce a timestamp window. Event IDs are deterministic for the normalized upstream event so the customer can implement idempotency.

The ingress currently enforces a 64 KiB JSON body bound, a 24-hour provider-event freshness window, HTTPS-only exact-host allowlisting, no URL credentials/query/fragment/custom port, no redirects and an 8-second outbound timeout. Delivery is best-effort; the stateless runtime does not keep a retry ledger or guarantee exactly-once delivery. On a customer delivery failure, MTS returns a retryable 503 response with a short Retry-After hint to the upstream sender, but any upstream retry behavior is outside MTS control.

The authenticated request path now recognizes adapters that implement the internal async submission method. It requires a customer correlation ID, passes the callback-state encryption key and MTS callback origin, and supplies the trusted tenant callback registry. The internal job-submission helper resolves the callback destination using the validated tenant ID and rejects unsafe registrations. A sandbox-only async adapter implementation is present and disabled by default; its country/product/job-type and evidence-image mappings must be explicitly supplied by trusted runtime composition. The executable now loads the callback origin, protected tenant registry and adapter metadata through `loadAsyncProviderRuntimeFromEnv`. The adapter is deliberately constructed with status `disabled` and cannot be activated by environment configuration. Synthetic end-to-end tests exercise authenticated request submission, MTS callback ingress, provider signature verification, event normalization and customer delivery without contacting an upstream provider. Remaining release work is partner-account qualification of job/evidence mappings and independent verification of outbound DNS/IP controls in the intended hosting network. IPv6-only customer callback destinations are rejected.

## Trusted tenant callback configuration

The async job-submission boundary resolves its destination through `resolveTenantCallbackTarget` from an operator-injected, process-local tenant registry. The tenant ID comes from the validated authorization context. The verification request body cannot choose or override the callback URL, signing secret or host allowlist.

Each registration contains exactly:
- `callbackUrl`: one fixed HTTPS destination with no URL credentials, query, fragment or non-standard port;
- `callbackSecret`: a per-tenant HMAC secret of at least 32 UTF-8 bytes;
- `allowedHosts`: one or more exact lowercase DNS hostnames, with no wildcard entries.

Unknown tenants, inherited object properties, malformed registrations, duplicate hosts, weak secrets and destinations outside the exact host allowlist fail closed. The registry is loaded only from the owner-only file named by `METADUSK_TENANT_CALLBACKS_FILE`; adapter metadata is loaded from `METADUSK_ASYNC_ADAPTER_CONFIG_FILE`, and the MTS callback origin comes from `METADUSK_CALLBACK_BASE_URL`. Startup validates all three together, snapshots and freezes each tenant registration, and passes the resulting configuration only to the internal adapter boundary. The adapter remains disabled by default.

## Stateless MTS constraints

The customer-installed MTS runtime remains headless, stateless and database-free. Do not add callback databases, queues, caches, retry ledgers, object storage, durable files or persistent volumes. The relay may process an event and attempt outbound delivery only within the request lifecycle. If reliable retries are required, they must be owned by a customer-controlled system or separately approved external delivery service, not a hidden MTS persistence layer.

## Release gates

Asynchronous routes remain unavailable in this release. The following implementation and synthetic CI checks are now complete:

- authenticated request-to-adapter submission and provider-neutral HTTP 202 response;
- encrypted callback-state generation and MTS-owned upstream callback URL;
- private callback ingress, signature verification and correlation matching;
- provider-neutral event normalization and exact tenant-bound customer destination resolution;
- signed outbound delivery with bounded HTTPS transport, redirect rejection and DNS/IP controls;
- bounded payloads, concurrency, timeouts and best-effort memory cleanup;
- synthetic end-to-end proof that provider identifiers, raw payloads and personal data do not cross the customer boundary.

Remaining release gates are partner-account confirmation of job/evidence mappings, independent network/security qualification, approved runtime configuration, and explicit release authorization. The production no-persistence gate remains closed.
