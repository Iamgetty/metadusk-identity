# Customer-owned Smile ID callback receiver contract

Status: **MTS normalization support exists; the durable receiver belongs to the customer and is not implemented by MTS.**

MTS remains headless, stateless and database-free. Smile ID callbacks must be delivered directly to a customer-operated HTTPS endpoint. Do not add a callback database, queue, cache, retry ledger or durable result store to the MTS installation.

## Required flow

1. The customer creates a durable verification-attempt record and an unpredictable opaque correlation ID before asking MTS to prepare a provider job.
2. The customer calls the MTS job-preparation function with its fixed HTTPS callback URL, exact callback-host allowlist, job type and opaque correlation ID.
3. MTS submits the provider job-preparation request and returns the provider upload details. MTS does not persist the attempt, callback URL, job identifiers or result.
4. The customer atomically stores the returned provider job ID, provider user ID, SmileJobID (when returned) and correlation relationship before uploading evidence to the provider.
5. Smile ID calls the customer receiver directly. The receiver reads the raw request only into bounded memory, verifies the provider signature with the customer's sandbox/production secret, and passes the payload through the MTS callback normalization logic (if integrated from reviewed source) or an equivalent pinned implementation.
6. The receiver verifies that the callback job ID, user ID, job type and correlation ID match the stored attempt. Unknown or mismatched callbacks are rejected and alerted without logging payload contents.
7. The receiver computes a cryptographic digest of the exact raw callback body and inserts a callback-receipt row under a unique constraint. In the same database transaction, it applies only a permitted state transition and records the normalized, allowlisted outcome.
8. The receiver returns success only after the transaction commits. A duplicate delivery with the same receipt digest is acknowledged idempotently; a conflicting callback must not overwrite a terminal result.

## Customer persistence contract

The customer owns the following records and retention policy:

- Verification attempt: opaque customer attempt ID, correlation ID, provider job ID/user ID, SmileJobID, product/country/document-type approval version, current state, creation/expiry timestamps.
- Callback receipt: provider identifier, provider job ID, raw-body digest, received timestamp, normalized result code/action set, final flag and processing status.
- State transition: previous state, next state, decision policy version and commit timestamp.

Do not persist raw callback JSON, national identifiers, document images, selfie/biometric payloads, arbitrary provider messages or unfiltered provider response fields. If the customer's lawful and contractual retention policy requires storing a decision, store only the minimum normalized result fields and the customer-owned audit metadata.

The unique receipt key must be enforced by the customer's database, not by an in-memory MTS cache. The customer must define a state machine that rejects regressions (for example, a non-final event cannot overwrite a final decision) and handles multiple legitimate progress callbacks without treating them as duplicate final results.

## Receiver security requirements

- HTTPS only; fixed hostname and strict ingress controls.
- Bounded request body, header count/size, concurrency, and request deadline.
- Provider signature verification before trusting any callback fields.
- Timestamp freshness and replay policy based on current provider documentation and the customer's risk policy; do not assume signature verification alone prevents replay.
- Durable correlation and receipt deduplication in one atomic customer-side transaction.
- No redirects, public debug endpoints, payload logging, body capture in APM, or secrets in responses.
- Generic rejection responses; no identity data or provider response text in logs.
- Explicit handling for unknown job IDs, expired attempts, duplicate callbacks, out-of-order progress callbacks, conflicting terminal callbacks and provider retry delivery.
- Secret rotation, audit access controls, deletion schedule and incident-response ownership.

## MTS callback helper boundary

The src/smile-id-callback.ts module verifies the callback signature and returns a frozen normalized object containing only the provider job/user identifiers, job type, optional customer correlation key, result code, final flag, timestamp and allowlisted action values.

It deliberately does not claim to provide durable replay prevention, customer identity matching, state transitions or exactly-once delivery. Those require the customer's persistent attempt/receipt store and atomic transaction. Do not expose the normalizer as a public webhook receiver or add persistence to MTS to close this gap.

## Acceptance evidence required from the customer

- Integration test for successful signature verification and normalized callback handling.
- Invalid signature, malformed payload, unknown job, mismatched correlation and expired attempt rejection tests.
- Duplicate body digest test proving only one receipt/state transition is committed.
- Concurrent duplicate delivery test proving the unique constraint and transaction prevent double application.
- Out-of-order progress and conflicting final callback tests.
- Crash between receipt handling and response test proving retry is idempotent.
- Confirmation that raw callback payloads and personal data are not written to logs, traces or analytics.
- Customer security owner approval and retention/deletion policy.

No real Smile ID callback has been received or tested in this repository. Sandbox callback qualification remains blocked until the customer supplies explicit authorization and synthetic test identities.
