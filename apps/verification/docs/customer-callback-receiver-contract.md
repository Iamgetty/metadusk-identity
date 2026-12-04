# MTS normalized callback delivery contract

Status: **Not implemented or enabled.** This document defines the required boundary before any asynchronous verification route can be activated. The current customer-installed MTS runtime must not send upstream callback destinations directly to customers.

## Required flow

1. The customer creates its own durable verification-attempt record and unpredictable opaque correlation identifier.
2. The customer submits the MTS verification request and its MTS callback destination using a future versioned MTS contract. The destination must be registered or allowlisted for that tenant; arbitrary caller-controlled callback URLs are not accepted.
3. MTS selects an approved internal adapter. The adapter submits the upstream job with an MTS-owned callback URL, never the customer's URL.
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

The current branch now contains a private callback ingress route at `POST /internal/callbacks/{encrypted-state-token}` and a provider-neutral relay helper. The route is available only in explicitly allowed non-production execution modes and only when sandbox provider credentials and the callback-state encryption key are configured. Production remains fail-closed under the existing no-persistence release gate.

The callback-state token uses AES-256-GCM with a 32-byte key loaded from a protected, owner-only runtime file named by `METADUSK_CALLBACK_STATE_KEY_FILE`; the file contains canonical base64 for exactly 32 bytes and is validated for ownership, permissions and symlink safety. The encrypted state carries the customer callback URL, a customer-selected delivery secret, opaque correlation value and expiry. The token is short-lived (maximum 24 hours), contains no plaintext destination or secret, and is sent only to the upstream callback endpoint. MTS does not write the token or its state to disk or a database.

The customer callback is signed over `timestamp + "." + raw_request_body` using HMAC-SHA256 and the customer-selected delivery secret. MTS sends `X-Metadusk-Event-Id`, `X-Metadusk-Event-Timestamp` and `X-Metadusk-Event-Signature` headers. The customer must verify the signature against the exact raw body and enforce a timestamp window. Event IDs are deterministic for the normalized upstream event so the customer can implement idempotency.

The ingress currently enforces a 64 KiB JSON body bound, a 24-hour provider-event freshness window, HTTPS-only exact-host allowlisting, no URL credentials/query/fragment/custom port, no redirects and an 8-second outbound timeout. Delivery is best-effort; the stateless runtime does not keep a retry ledger or guarantee exactly-once delivery. On a customer delivery failure, MTS returns a retryable 503 response with a short Retry-After hint to the upstream sender, but any upstream retry behavior is outside MTS control.

Before any non-production or production route is enabled, the integration still needs: wiring token creation into the authenticated verification-job request path; binding the customer host allowlist to trusted tenant configuration rather than caller input; review of the public-IPv4 DNS pinning and egress policy under the actual hosting network; customer callback signature verification examples; and end-to-end staging qualification. IPv6-only callback destinations are currently rejected. The current helper and route are not a production release approval.

## Trusted tenant callback configuration

The async job-submission boundary now requires a resolved tenant callback target rather than separate URL, secret and host-list arguments. The target is constructed by `resolveTenantCallbackTarget` from an operator-injected, process-local tenant registry. Its tenant ID must match the tenant ID copied from the validated authorization context. The verification request body cannot choose or override the callback URL, signing secret or host allowlist.

Each registration contains exactly:
- `callbackUrl`: one fixed HTTPS destination with no URL credentials, query, fragment or non-standard port;
- `callbackSecret`: a per-tenant HMAC secret of at least 32 UTF-8 bytes;
- `allowedHosts`: one or more exact lowercase DNS hostnames, with no wildcard entries.

Unknown tenants, inherited object properties, malformed registrations, duplicate hosts, weak secrets and destinations outside the exact host allowlist fail closed. The registry is a runtime dependency supplied by trusted deployment composition; it is not read from a customer request and is not stored by MTS. The current executable does not provision this registry, and no async verification route is wired or enabled yet.

## Stateless MTS constraints

The customer-installed MTS runtime remains headless, stateless and database-free. Do not add callback databases, queues, caches, retry ledgers, object storage, durable files or persistent volumes. The relay may process an event and attempt outbound delivery only within the request lifecycle. If reliable retries are required, they must be owned by a customer-controlled system or separately approved external delivery service, not a hidden MTS persistence layer.

## Release gates

Asynchronous routes remain unavailable until all of the following are implemented and independently tested:

- private MTS callback ingress and adapter-specific authenticity verification;
- correlation-token integrity and tenant-bound customer destination resolution;
- provider-neutral event schema and strict allowlist mapping;
- authenticated outbound delivery with redirect and SSRF protections;
- bounded timeouts, payloads, concurrency and memory cleanup;
- duplicate/out-of-order/finality behavior and customer-side idempotency contract;
- security, privacy, provider, jurisdiction and operational approvals;
- proof that no upstream provider identifier or payload can cross the customer boundary.

A callback normalizer or job-submission helper alone does not satisfy this contract.
