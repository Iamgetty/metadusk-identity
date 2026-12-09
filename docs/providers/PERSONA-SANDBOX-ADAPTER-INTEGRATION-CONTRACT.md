# Persona Sandbox Adapter — Internal Verification Source Contract

Status: implementation specification. No Persona API request has been made; no adapter or provider route is enabled.

## Non-negotiable product rule

Persona and every other third-party verification provider are completely invisible to Metadusk customers.

A provider's sole role is an external verification data source: it checks the minimum necessary identity attributes against its verification databases and returns a result to MTS. It is not a customer-facing verification experience, identity platform, account, or workflow.

- Never redirect a customer to a provider or expose provider-hosted URLs, SDKs, widgets, domains, branding, names, inquiry IDs, or provider-specific errors.
- Customer submits information through Metadusk-controlled interfaces and APIs only. MTS makes server-to-server provider requests.
- MTS returns only Metadusk's normalized verification status and approved reason codes. Provider identity and raw response remain internal.
- Do not claim that a provider is never given personal data. Minimum data required for a check is transmitted under applicable consent, contract, privacy notice, and data-processing terms.
- If a check requires customer interaction with a provider, it is incompatible and must not be enabled.

## MTS initial African launch scope

The initial MTS launch scope is eight African countries, recorded in
`apps/verification/src/mts-launch-countries.ts`:

| Country | ISO code | Region |
|---|---|---|
| Nigeria | NG | West Africa |
| Kenya | KE | East Africa |
| South Africa | ZA | Southern Africa |
| Ghana | GH | West Africa |
| Egypt | EG | North Africa |
| Uganda | UG | East Africa |
| Rwanda | RW | East Africa |
| Senegal | SN | West Africa |

This list is the product launch scope, not a claim that Persona currently supports
every country or every identity check. It does not activate any provider route.
Each country requires separate confirmation of account entitlement, supported
identity sources and identifiers, required input fields, transaction type and
field mapping, matching rules, webhook behavior, privacy/data-transfer terms,
and sandbox qualification. A country remains unavailable until its complete
route is approved. The eight-country scope must not be silently reduced to a
three-country launch.

### Persona coverage research checkpoint (7 December 2026)

The public Persona documentation does not provide a public, country-by-country
Database Verification matrix. Persona directs customers to Dashboard >
Documentation > Coverage Map; that map is available only to organizations with
a current Persona plan or program. The public Database Verification guide
describes country-specific input requirements and says the product requires at
least two identity attributes, with country-specific suggested minimums.

Current evidence for the eight-country MTS scope:

| MTS launch country | Public Persona Database Verification evidence | MTS decision |
|---|---|---|
| Nigeria (NG) | Public country-specific guide exists. Default configuration lists name, birthdate, one supported national ID (including BVN, NIN, vNIN, driver's licence or voter ID) and address. | Candidate only; account entitlement and exact transaction configuration still unverified. |
| Kenya (KE) | Public country-specific guide exists. Default configuration lists name, birthdate, one supported national ID (Kitambulisho, passport number or Alien Card number) and address. | Candidate only; account entitlement, API-only transaction configuration and exact field mapping still unverified. |
| South Africa (ZA) | Public country-specific guide exists. Default configuration lists name, birthdate, South African Identification Number and address. | Candidate only; account entitlement, API-only transaction configuration and exact field mapping still unverified. |
| Ghana (GH) | No country-specific Persona guide or account coverage evidence established in this research checkpoint. | Coverage confirmation required. |
| Egypt (EG) | No country-specific Persona guide or account coverage evidence established in this research checkpoint. | Coverage confirmation required. |
| Uganda (UG) | No country-specific Persona guide or account coverage evidence established in this research checkpoint. | Coverage confirmation required. |
| Rwanda (RW) | No country-specific Persona guide or account coverage evidence established in this research checkpoint. | Coverage confirmation required. |
| Senegal (SN) | No country-specific Persona guide or account coverage evidence established in this research checkpoint. | Coverage confirmation required. |

Absence of a public country guide is not proof that Persona lacks coverage. It
means we must obtain the actual account Coverage Map and written confirmation
from Persona for each of the eight countries before configuring routes. Persona's
general plan matrix lists Database Verification as unavailable on Startup,
limited on Essential, and available on Growth and Enterprise; its Nigeria guide
specifically lists Nigeria as unavailable on Startup and Essential, available
on Growth and Enterprise. Do not assume our account has the required plan or
API-only Transactions entitlement.

Official sources checked:
- https://help.withpersona.com/articles/2e5oF5LSDBKT0ZsYaj45in/
- https://help.withpersona.com/articles/7dcdaIsMttmPUZ2ZelRbZD/
- https://help.withpersona.com/articles/4mqz5Maigq6eNmOmyK6JGT/ (Nigeria)
- https://help.withpersona.com/articles/2gTrt2bnoBlFumtloD1c6s/ (Kenya)
- https://help.withpersona.com/articles/qQoTTJj7lgX8nJD9YHck5/ (South Africa)
- https://docs.withpersona.com/api-reference/verifications/database-verifications

### Eight-country qualification gate

The branch now includes `apps/verification/src/persona-country-readiness.ts`.
It evaluates the complete initial launch scope as one release unit:
- Coverage confirmation alone does not qualify a sandbox route.
- Sandbox launch readiness requires sandbox qualification evidence for all eight countries.
- Production readiness requires production approval evidence for all eight countries.
- Partial, duplicate, unknown, stale-format or incomplete country evidence is rejected.
- The evaluator is a pure gate; it does not enable routes or make provider calls.

The initial in-code state for all eight countries is unassessed. No Persona country
is currently qualified, and no provider route is enabled. The focused Node 24
verification workflow has executed the qualification-gate tests as part of the
full verification-service suite; the latest validated source head reports 243
passing tests and zero failures. Test success does not constitute country
coverage evidence or qualify any provider route.

## Persona capability finding

Persona documents a Transactions API integration specifically for **Database Verification via API**. Its documented solution silently orchestrates a database verification, accepts identity fields in a server-side POST /api/v1/transactions request, and reports transaction status through a webhook. This is the candidate integration model for MTS—not Persona Inquiries or Hosted Flow.

Official references:
- API-only integration: https://docs.withpersona.com/api-introduction
- Transactions overview: https://docs.withpersona.com/transactions
- Database Verification via API: https://docs.withpersona.com/integration-guide-database-verification-via-api
- Inquiry documentation (explicitly not our integration model): https://docs.withpersona.com/inquiries

Persona's Database Verification guide states that the organization must be configured with the requisite transaction type and workflows and should coordinate country-specific matching requirements with its Persona team. The documented transaction fields include first/last name, birthdate, address, country code and tax identification number; exact required fields depend on country and configured workflow. It uses a transaction_type_id, reference_id, and fields in the transaction request. Statuses include created, approved, declined, needs_review, and errored.

Persona's current Database Verification plan matrix says the capability is unavailable on Startup, limited on Essential, and available on Growth and Enterprise; access may require requesting the Database Verification add-on. This does not establish that a particular account has API-only Transactions entitlement. The sandbox account's actual entitlement, transaction type configuration, country coverage, webhook availability and sandbox behavior must be confirmed before implementation. Public documentation does not prove that this account has those capabilities.

### Country-specific qualification: Nigeria

Persona's current Nigeria Database Verification article describes a default database-check configuration that requires four categories of input: the individual's name, birthdate, one supported national identifier, and address details. Listed identifier examples include Driver's License Number, Voter Identification Number, BVN, NIN and Virtual NIN. It also says the full country coverage and advanced configuration are account/dashboard-dependent.

Consequences for this adapter:
- A generic `identifierValue` is not sufficient as a country policy by itself. The approved mapping must bind an explicit, allowlisted identifier type to the correct configured transaction field and must reject unsupported or ambiguous identifiers.
- The current profile/mapping code must not be treated as Nigeria-ready until the exact transaction field names, required address attributes, accepted identifier types and matching policy are confirmed against the account's configured Nigeria transaction type.
- Nigeria's documented out-of-the-box Database Verification capability is shown as unavailable on Startup and Essential, and available on Growth and Enterprise. Confirm entitlement before building against this route.
- Do not infer that Nigeria is the only launch country; each country needs its own reviewed field mapping and approval.

Persona's public Reference IDs guidance describes the value as an internal identifier and recommends a non-PII user ID, but does not publish a maximum length or accepted character set. Therefore the current encrypted callback-state token in `reference_id` is **not qualified for transaction submission**. Obtain a written limit/character-set confirmation from Persona or prove acceptance in the controlled sandbox before enabling the adapter. Do not shorten, truncate or otherwise weaken the token's integrity to fit an assumed limit.

**Critical fallback rule:** Persona's documented database-verification solution can optionally fall back to a Persona Inquiry UI for checks such as Government ID and Selfie. MTS must disable that fallback entirely. If the workflow can enter a pending_fallback_inquiry state or populate a fallback_inquiry_id, MTS must not surface it to the customer; it must fail closed into a Metadusk-controlled unavailable/manual-review state and must not redirect.

## Existing MTS input-contract dependency

The current MTS request contract does **not** yet carry the identity attributes required by Persona's database-verification transaction. `CreateVerificationRequest` currently carries a subject reference, consent metadata and evidence; the existing signed customer-source resolver is specifically limited to Basic KYC fields (`countryCode`, `idType`, `idNumber`). It does not currently resolve first/last name, date of birth, address fields or a tax identification number.

Therefore, a Persona transaction adapter must not be implemented by guessing these fields, reusing the Basic KYC resolver, scraping identity data from evidence, or sending an incomplete payload. Before the adapter can be wired, MTS needs a narrowly scoped, tenant-authenticated, consent-bound identity-attribute input contract that:

- Supports only the fields required by the approved country-specific database verification workflow.
- Uses strict schemas, length/format checks, country-specific required-field policy and request-size limits.
- Does not accept provider transaction IDs, provider selection, endpoints or provider-specific field names from the caller.
- Keeps values transient in memory and clears mutable buffers/references after provider submission.
- Excludes documents, selfies and biometrics from a database-only verification request.
- Is covered by request-validation, consent, tenant-isolation, memory-clearing and no-persistence tests.

This is a real implementation dependency, not a Persona credential issue. Do not enable or advertise Persona database verification until this input contract exists and is tested.

## Implementation checkpoint (7 December 2026)

- The request-scoped identity profile is validated by MTS before adapter use.
- Country mappings now require an explicit identifier type whenever an identifier field is configured. The value is selected only when exactly one submitted identifier matches both that type and the approved issuing country; ambiguous or mismatched values fail closed. Unit tests cover mixed identifiers and duplicate matches, but have not yet been executed in CI.
- Persona's current Create Transaction reference confirms `POST https://api.withpersona.com/api/v1/transactions`, Bearer API-key authentication, and an optional `Idempotency-Key` header. This confirms the API transport shape, not the sandbox account's entitlement, configured transaction type, accepted reference-id constraints, webhook behavior, or country match quality.

## Required implementation

1. **Configuration**
   - Dedicated owner-protected sandbox API key, transaction type ID, country/check configuration, webhook signing secret, fixed API origin and explicit sandbox mode.
   - Reject production credentials, unknown fields, unapproved transaction types and endpoints.
   - Never accept credentials, transaction type IDs, endpoint URLs, country overrides or provider choices from customer requests.
   - Do not reuse Smile ID secrets or configuration.

2. **Metadusk-owned data collection**
   - Customer submits identity attributes to Metadusk only.
   - MTS validates tenant authorization, consent, purpose, country policy, field schema and strict field/body bounds before any provider call.
   - Collect only the fields required by the approved country-specific database check. Do not collect documents, selfies, biometrics or unrelated attributes for a database-only check.
   - Send only the minimum required attributes to the provider over server-to-server HTTPS.
   - Use a random opaque correlation reference; never place PII in reference_id.
   - Provider names, IDs, raw payloads, URLs and errors must not appear in customer-facing responses, callbacks, logs or public capability metadata.

3. **Server-to-server transport and transaction handling**
   - Fixed HTTPS destination, pinned/allowlisted transport, no redirects, bounded request/response sizes, strict timeouts and cancellation.
   - Use `POST https://api.withpersona.com/api/v1/transactions` with server-held Bearer API-key authentication and a reviewed idempotency key; do not use Inquiry creation, hosted links, embedded flows or SDKs.
   - Validate the transaction response schema and correlate only through the opaque reference.
   - A created transaction, accepted request, unknown status, timeout, missing result or errored status is never approval.
   - Normalize only explicitly documented terminal statuses. needs_review remains review, not approval.
   - Treat any fallback-inquiry status/field as a prohibited customer handoff and fail closed.

4. **Webhook**
   - Use the documented transaction.status-updated webhook only if enabled for the sandbox account.
   - Verify Persona-Signature over the exact raw request bytes using HMAC-SHA256 of timestamp + dot + raw body, constant-time comparison, a bounded timestamp tolerance, and support for every v1 signature during secret rotation. Never parse/re-serialize JSON before signature verification.
   - Validate the event envelope, event name, transaction type, opaque reference-id, transaction status and event timestamp. Reject any fallback_inquiry_id or pending_fallback_inquiry state without a customer handoff.
   - MTS has no database, queue or durable event store. Therefore, after signature and schema validation, process the event synchronously and relay a provider-neutral callback to the tenant within Persona's delivery deadline; acknowledge only after successful relay. Bound the tenant callback timeout below the provider's five-second webhook deadline.
   - Persona documents that webhook events can be duplicated and arrive out of order. MTS cannot promise durable replay suppression or exactly-once delivery without violating its zero-persistence rule. Include a stable Metadusk event ID and event timestamp in the tenant callback; tenant consumers must be idempotent and ignore older events. On relay failure, return a retryable non-2xx response so the provider may redeliver.

5. **Metadusk API contract**
   - Keep public request and response provider-neutral.
   - Return only Metadusk verification ID, normalized state/outcome, approved reason codes and timestamps.
   - Never return a provider handoff, provider name, transaction ID, inquiry ID or provider URL.
   - Provider selection and transaction type are internal policy, never customer-selectable.

6. **Qualification and release**
   - Unit tests: config validation, country/field policy, request minimization, transport allowlist, response schema, timeout/cancellation, body limits, secret scrubbing, webhook signature/rotation, timestamp skew, malformed/unknown events, status mapping, tenant isolation and duplicate/out-of-order delivery.
   - Sandbox qualification can validate API authentication, transaction creation, request schema, webhook signatures, status mapping, callback delivery and fallback suppression only. It must not be described as proof of a real-world database match: Persona's guide says the sandbox debug field can force pass/fail and that, when omitted, the sandbox verification passes by default.
   - Never use a sandbox approved status as evidence that an identity matched an authoritative database. Never send the debug field in normal MTS requests. Keep any permitted synthetic sandbox test explicitly labelled as a protocol test, never as a genuine verification.
   - Confirm the sandbox plan supports API-only Transactions, database verification, the required countries and no-fallback configuration with Persona support/account configuration. Separately establish the controlled production qualification process, legal basis, privacy/data-transfer terms and provider contract before any real database verification is enabled.
   - If the sandbox account cannot run the API-only database check without customer-facing fallback, stop this adapter and select another provider capability. Do not weaken the invisibility rule.
   - Keep disabled until sandbox qualification and legal, privacy, data-transfer, provider-contract, security and operational approvals exist for the exact checks and countries.

## Architecture invariants

- MTS remains stateless, zero-database and no-retention. No Redis/KV, queues, local files, database, event store or hidden result store.
- Provider is never visible or selectable by the customer.
- No country/check route is enabled from credentials alone.
- No synthetic result is represented as a real identity verification.
- No production credentials, production routes, deployment, infrastructure mutation or secret provisioning in this change.
- Existing Smile ID functionality remains separate; do not silently convert its hosted-flow behavior into this contract.

## External inputs required

The operator must provide sandbox credentials and approved transaction type/country configuration through the approved secret/configuration process, never source code or chat. Before enabling or implementing the concrete adapter, confirm the account's API-only entitlement, database verification configuration, country match requirements, webhook signature details and complete absence of UI fallback for the selected workflow.

## Current implementation qualification note (2026-12-07)

The branch contains provider-neutral identity-profile validation, private country field mapping, raw-body webhook authentication, strict transaction-status event normalization and a stateless customer callback relay. A disabled Persona database-adapter module and a separate sandbox transaction client now exist. The adapter is not registered in the runtime. The transaction client is fixed to the documented Persona API origin and uses DNS/IP-pinned TLS; its secret must still come from protected runtime configuration. The webhook HTTP route and protected webhook configuration remain unwired. The Persona callback relay uses a 3-second timeout to stay below the documented five-second webhook acknowledgement deadline; this does not itself prove end-to-end delivery within five seconds under production load.

No Persona API request has been made, no sandbox credentials or account-specific transaction configuration have been verified, and no tests or CI run have been confirmed for this branch. The new adapter defaults to disabled and is restricted to the eight launch-country codes. Keep the route disabled.


### Pinned sandbox transaction client checkpoint (7 December 2026)

- `persona-transaction-client.ts` is a server-only API client fixed to
  `https://api.withpersona.com/api/v1/transactions`; no caller-supplied URL,
  host, provider choice or environment is accepted.
- It only accepts `environment: sandbox`, uses Bearer authentication and a
  fresh idempotency key, performs one POST, rejects redirects/non-2xx responses,
  and returns no provider response fields.
- The client uses the shared HTTPS resolver transport with all DNS answers
  checked for public routability and the selected address pinned for TLS while
  preserving hostname certificate validation. Requests and responses are
  bounded; timeout, cancellation, generic errors and best-effort buffer clearing
  are applied.
- Unit tests were added for configuration rejection, malformed input rejection
  before DNS, and private-address DNS rejection. Tests have not been executed.
- The client is not wired to runtime configuration, has no real Persona API key,
  and has not made an outbound request. The adapter remains disabled and
  unregistered. No country is qualified by this code.

### Protected sandbox configuration checkpoint (7 December 2026)

A dedicated loader now reads Persona configuration only from an operator-owned
JSON file with the same restrictions used by the existing MTS asynchronous
provider runtime: absolute path, no symlink following, regular file, maximum
64 KiB, owner UID match, and mode 0400 or 0600. It rejects unknown keys,
non-sandbox mode, malformed API-key material, duplicate/missing/out-of-scope
country mappings, invalid provider field names, and identifier mappings that
do not include an explicit country-approved identifier type.

The configuration schema is intentionally separate from Smile ID and contains:
- `environment: "sandbox"` and an explicit `enabled` boolean (false by default);
- a server-only sandbox API key;
- exactly one mapping and qualification record for each of NG, KE, ZA, GH, EG,
  UG, RW and SN;
- country-specific transaction type ID, allowlisted identity-attribute-to-field
  mapping, required attributes and optional explicit identifier type;
- internal qualification evidence metadata.

Setting `enabled: true` is rejected unless all eight countries have
`sandbox_qualified` or `production_approved` evidence accepted by the shared
readiness evaluator. This is a configuration validation gate, not route
activation. The loader is not yet called by the runtime, does not read AWS
Secrets Manager or Cloudflare secrets, does not make Persona API calls, and
does not register the adapter. No credentials have been provisioned. Continue
to keep the adapter disabled and unregistered until the runtime integration,
country evidence and identity-profile request contract are independently
reviewed.

### Disabled runtime composition checkpoint (7 December 2026)

The protected configuration now has a runtime composition entry point:
`METADUSK_PERSONA_SANDBOX_CONFIG_FILE`. When absent, no Persona adapter is
constructed. When present, the service validates the owner-only sandbox file,
constructs one country-isolated adapter for each of the eight launch countries,
and shares a single fixed-origin, DNS-pinned Persona transaction client across
those adapters.

Each adapter has a unique internal key
(`persona-database-ng`, `persona-database-ke`, `persona-database-za`,
`persona-database-gh`, `persona-database-eg`, `persona-database-ug`,
`persona-database-rw`, `persona-database-sn`) and is hard-coded
`disabled` in runtime composition. Configuration `enabled: true` is not a
runtime activation switch. The common registry can therefore validate and
hold the adapters without any country route becoming selectable. No API call
is made at startup; the transaction client only submits when an adapter's
asynchronous method is invoked, and that method rejects while disabled.

The server includes these disabled adapters in the provider registry only
when the protected configuration path is explicitly supplied. Existing Smile
ID composition, callback relay and the local DII signer are unchanged. Persona
callback ingress/relay is not yet implemented; do not enable or invoke a
submission until its callback lifecycle, state-token reference format,
provider event authenticity and no-retention handling are independently
reviewed. The config path is operator-managed; this change does not read from
AWS Secrets Manager or Cloudflare and does not provision or modify secrets.

### Raw Persona webhook authentication primitive checkpoint (7 December 2026)

A standalone `persona-webhook-auth.ts` module now verifies the documented
`Persona-Signature` header against the exact raw request bytes using
HMAC-SHA256 over `<unix timestamp>.<raw body>`. It uses constant-time
signature comparison, accepts one or two configured secrets for controlled
rotation, rejects malformed or inconsistent signature sets, and enforces a
64 KiB body bound at the verification boundary.

The verifier applies a **Metadusk five-minute timestamp skew policy** to limit
replay exposure. Persona documents the signed timestamp format but does not
specify a freshness tolerance; the five-minute value is our explicit policy,
not a Persona guarantee. The HTTP layer must still enforce a streaming body
limit before buffering and pass the untouched bytes to this verifier.

Tests were added for exact-byte authentication, active-secret rotation,
timestamp boundaries, malformed headers, invalid signatures, and size limits.
They have **not been executed**. This primitive is not yet wired to an HTTP
route, protected webhook-secret loader, or the existing Persona callback relay.
No Persona webhook endpoint is enabled and no provider credentials or secrets
were provisioned. Duplicate/out-of-order event semantics remain stateless:
the tenant must deduplicate by stable event ID and ignore older event times;
MTS does not claim exactly-once processing or maintain an event ledger.


### Protected Persona webhook secret configuration checkpoint (7 December 2026)

A separate persona-webhook-configuration.ts loader now reads a dedicated
operator-owned secret file. The file must be absolute-path addressed, opened
without following symlinks, be a regular file owned by the service UID, have
mode 0400 or 0600, and remain within 64 KiB. Its schema accepts only
currentSecret and an optional distinct previousSecret, each 32–512 bytes
with control characters rejected. This keeps webhook signing material separate
from the Persona API key, Smile ID configuration and customer request data.

Tests were added for current-secret loading, two-secret rotation, unknown keys,
missing/short/duplicate secrets, non-absolute paths and world-readable files.
They have **not been executed**.

This loader is not yet called by runtime composition and no HTTP webhook route
has been added. The existing /internal/callbacks/:stateToken route is the
Smile ID callback ingress and must not be reused as a Persona webhook endpoint:
Persona requires raw-body signature authentication before JSON parsing. A
dedicated route must be implemented with its own streaming body limit,
signature check, event normalization and bounded synchronous tenant relay.

A runtime dependency also remains to be resolved before Persona can submit:
the current tenant callback registry and callback origin are composed through
the Smile ID asynchronous-provider configuration. Persona-only configuration
does not yet independently load those tenant callback registrations. Do not
add a Persona route or enable a Persona adapter until callback-state key,
tenant registry, callback origin and webhook secrets can be composed without
requiring Smile ID credentials.

No webhook route is active, no secret has been provisioned, no provider request
has been made, and no tests or CI run have been confirmed. The eight Persona
country adapters remain hard-disabled. MTS remains stateless and no durable
duplicate-event ledger is permitted.


### Provider-neutral tenant callback runtime checkpoint (7 December 2026)

Added tenant-callback-runtime.ts as a provider-neutral loader for the existing
operator-owned tenant callback registry and MTS HTTPS callback origin. It uses
the same owner-only 0400/0600 protected-file policy, validates each tenant
destination through the trusted tenant callback configuration module, and
performs no provider authentication, network request or persistent write.

The MTS server now loads this callback runtime independently of Smile ID
credentials and injects its tenant registry into the verification runtime.
Persona adapter composition now fails closed unless the provider-neutral tenant
callback registry, MTS callback origin and callback-state encryption key are
all configured. This prevents an adapter from being composed without the
minimum tenant callback prerequisites, while keeping all eight Persona
adapters disabled.

Tests were added to prove that tenant callback configuration loads without
provider credentials, returns no runtime when absent, rejects incomplete
configuration, non-HTTPS callback origins and world-readable files. Tests have
not been executed. The Smile ID async adapter still uses its existing provider
configuration path; deduplication of its legacy loader is deferred to avoid
changing the established Smile ID flow during this Persona integration step.

This change does not yet implement Persona webhook ingress or activate Persona
submissions. The next step is a dedicated raw-body ingress that authenticates
Persona-Signature, normalizes only supported transaction events, decrypts the
self-contained state token, and relays the normalized customer event within the
provider acknowledgement budget. Duplicate/out-of-order semantics remain
explicitly at-least-once/best-effort because MTS has no persistent event ledger.


### Provider-neutral callback-state composition refinement (7 December 2026)

The server callback-state context is now composed from the provider-neutral
tenant callback runtime plus the protected callback-state encryption key.
Persona's adapter submission path can therefore receive the same encrypted,
short-lived tenant callback state without a Smile ID configuration. The legacy
Smile ID ingress still explicitly requires its Smile ID credentials before it
will accept callbacks; this change does not weaken or broaden that route.

The Persona adapter startup guard requires tenant callback registrations,
MTS callback origin and callback-state key whenever Persona adapters are
composed. The common verification runtime receives the provider-neutral tenant
registry. This prepares the existing async request path to generate tenant-bound
callback state for any approved provider, while the Persona webhook ingress is
still not implemented and all Persona adapters remain disabled.


### Dedicated Persona webhook ingress checkpoint (7 December 2026)

The MTS HTTP server now has a dedicated POST endpoint at
/internal/persona/webhooks. It is separate from the legacy Smile ID callback
path. When the explicit METADUSK_PERSONA_WEBHOOK_CONFIG_FILE is supplied, the
server loads the protected current/previous Persona signing secrets and
requires the provider-neutral tenant callback registry, MTS callback origin
and callback-state encryption key. Without that configuration the endpoint
returns unavailable and does not consume the request body.

The ingress enforces a 64 KiB streaming body limit, requires JSON content type,
verifies Persona-Signature against the untouched raw bytes before parsing,
normalizes only transaction.status-updated events, decrypts the encrypted
reference_id callback state and relays only the normalized MTS verification
event. The customer relay has a three-second timeout, below Persona's
five-second acknowledgement budget. Delivery failures return a retryable 503;
invalid signatures or event payloads fail closed. Raw request buffers are
cleared after handling. No provider payload or identity fields are forwarded.

The existing strict production no-persistence launch gate remains in force:
production-mode requests to callback ingress are rejected, just as the existing
provider callback relay is. Explicit local test/development or separately
approved isolated staging is required for controlled endpoint tests. No
Persona secrets have been provisioned, no webhook has been received, no
provider calls have been made, and no tests or CI runs have been confirmed.

This is best-effort, stateless delivery, not exactly-once delivery. Persona may
retry and reorder events; MTS maintains no durable event ledger. Tenant systems
must deduplicate using the stable event ID and reject stale event times. The
route does not enable any Persona country adapter. All eight country adapters
remain disabled pending independent country and provider qualification.


### Persona webhook HTTP integration-test checkpoint (7 December 2026)

Added server-persona-webhook.test.ts to exercise the actual HTTP route through
createVerificationServer in Node's test environment. The tests cover the closed
configuration path (503), method restriction (405), invalid signature rejection
before JSON parsing or tenant delivery, successful signed event normalization
and relay through an injected fake fetcher, retryable 503 plus Retry-After when
tenant delivery fails, signed malformed JSON rejection, and the 64 KiB body cap.
The valid-relay test creates a short-lived encrypted callback-state token for a
reserved example.test hostname; its injected fetcher intercepts the callback, so
no external network or customer endpoint is contacted.

These are source additions only. They have not been compiled or executed, and
no CI run is confirmed. Production no-persistence gating remains unchanged;
these tests use NODE_ENV=test only. No secrets, provider calls, webhook delivery,
activation, deployment or merge occurred. All eight Persona country adapters
remain disabled. Stateless delivery remains at-least-once/best-effort; customer
systems must deduplicate by stable event ID and reject stale event timestamps.


## Latest automated validation supersedes earlier test-pending notes (7 December 2026)

The focused Node 24 GitHub Actions workflow completed successfully on source
head `3005f74bde19d0a157988db672d574770e29a984` (run `47924694409`). TypeScript
typecheck passed, as did the no-persistence checks, compilation and complete
verification-service test step. The job log reports **242 tests passed, 0 failed,
0 cancelled, 0 skipped**. This includes the Persona country-readiness,
configuration, adapter, transaction-client, database-field mapping, webhook
authentication/configuration, callback-runtime and HTTP webhook integration
tests, alongside the existing verification-service regression suite.

This result supersedes earlier checkpoint statements in this document that
those tests had not yet been executed. It establishes only automated local-code
validation. It does not establish a live Persona API call, sandbox entitlement,
transaction-type correctness, eight-country coverage, accepted
`reference_id` constraints, real webhook delivery, real identity matching,
production readiness or deployment.

The identifier mapping hardening in this validated head now rejects a mapped
identifier unless exactly one submitted identifier matches the configured
identifier type and issuing country. Configuration also requires a mapped
identifier to be explicitly included in the required-field list. A missing or
ambiguous identifier therefore fails closed.

All eight country adapters remain hard-disabled in runtime composition. No
Persona API key or webhook secret has been provisioned; no provider or customer
callback network request has been made; no country has been qualified; and no
PR has been merged or deployment performed. The next gate remains an explicitly
authorized, controlled sandbox compatibility exercise, not activation.


### Latest reference-token revision validation passed — 2026-12-07
- Focused GitHub Actions run `47925881922` completed successfully on exact source head `0cb853d3fecc372d4ea0f95790e64c660a67d85d`.
- Node 24 TypeScript typecheck passed. No-persistence checks, compilation and full verification-service test step passed. Job log confirms **243 tests passed, 0 failed, 0 cancelled, 0 skipped**.
- The previous four failures were fixed by using valid opaque-format references in the adapter's validation-only synthetic input and field-mapper test fixtures. The 40–2,048 base64url reference bound remains enforced consistently across the MTS/Persona callback flow.
- This is automated local-code validation only. Persona's accepted `reference_id` maximum, sandbox entitlement, country-specific transaction types, eight-country coverage, live matching behavior and actual webhook round trip remain unverified. The 2,048-character maximum is a Metadusk-side bound, not a claim about Persona's documented limit.
- All eight country adapters remain hard-disabled. No credentials/secrets, provider calls, customer callbacks, database, infrastructure changes, merge or deployment were performed.


## Post-validation compatibility review (7 December 2026)

### Automated code validation

The focused Persona adapter workflow passed on source head
`0cb853d3fecc372d4ea0f95790e64c660a67d85d` (run `47925881922`). Node 24
typechecking, no-persistence checks, compilation and the full verification
service suite passed: **243 tests passed, 0 failed, 0 cancelled, 0 skipped**.
This includes the country-readiness evaluator, protected configuration,
country-specific adapter composition, identifier mapping, transaction client,
webhook signature/parser/ingress and callback relay tests.

### Reference ID boundary

The MTS callback-state token is now passed without truncation as Persona
`reference_id`. Its local encoding is base64url and the Metadusk-side accepted
length is 40–2,048 characters across generation, validation, transaction
submission, webhook parsing and callback routing. This is a local defensive
bound only. Persona's public reference-ID guidance does not establish an
accepted character set or maximum length. The actual encrypted token length and
acceptance must be verified against the contracted sandbox before any route is
enabled. No provider request has been made.

### Webhook normalization and fallback handling

The webhook parser accepts only the `transaction.status-updated` event with a
transaction resource, an opaque reference token, a supported transaction
status, and a valid event timestamp. It hashes the upstream event ID for the
internal event key and returns no provider resource ID or identity fields.
Unsupported states such as a fallback-inquiry state are rejected rather than
mapped to approval. The callback relay decrypts and authenticates the state
before sending a Metadusk-normalized event to the tenant callback. Delivery is
best-effort/at-least-once; there is no persistence or durable deduplication
because MTS must remain stateless and database-free.

### Remaining qualification blockers

- Obtain written account-specific Database Verification entitlement and
  Transactions API access.
- Obtain the account Coverage Map and confirm coverage for **all eight** launch
  countries: NG, KE, ZA, GH, EG, UG, RW and SN.
- Confirm each country's exact transaction type, field names, required
  attributes, identifier types, matching rules and any country-specific
  reference restrictions.
- Verify sandbox acceptance of the encrypted `reference_id` and actual
  webhook signature/event shape with controlled credentials and a test
  transaction.
- Confirm the no-Inquiry-fallback behavior in the configured workflows and
  verify customer callback round-trip semantics.

No country is qualified by the passing CI run. All eight runtime adapters remain
hard-disabled. No Persona credentials or webhook secrets have been provisioned;
no provider calls, customer callbacks, data stores, infrastructure changes,
merges or deployments have occurred.

### Production secret provisioning checkpoint (9 December 2026)

Dedicated production Persona API and webhook secret entries have now been created in AWS Secrets Manager, and the production EC2 role has narrowly scoped read permissions for those entries. Secret values have not been retrieved, inspected, copied into this repository, or disclosed. Creation of the entries and IAM permission does not establish that the application can retrieve them.

The current MTS runtime still uses the protected local-file loaders for Persona API configuration and webhook signing configuration. No AWS Secrets Manager runtime bridge is implemented, and no runtime retrieval test has been performed. The secret value schemas also remain to be confirmed through the approved operator configuration process without exposing the values.

Accordingly:
- all eight Persona country adapters remain hard-disabled;
- the production no-persistence launch policy remains unchanged and blocks verification execution and webhook processing;
- no Persona sandbox request or webhook round trip has been performed;
- no provider activation, production deployment, route change or traffic change has occurred.

The next code milestone is to add the AWS Secrets Manager retrieval path using a reviewed, pinned dependency and the EC2 instance role, validate the secret schemas in memory, and inject the values into the existing Persona configuration composition without writing credentials to disk or logging them. This must be validated in CI before any controlled sandbox qualification.


### AWS Secrets Manager runtime bridge (9 December 2026)

The verification service now includes an opt-in AWS Secrets Manager runtime path.
It uses the AWS SDK v3 EC2 instance-metadata credential provider and the fixed
eu-north-1 region. It therefore requires the dedicated EC2 instance profile
and does not fall back to environment variables or shared AWS credential files.

The exact secret identifiers are:
- metadusk/production/persona/api: SecretString containing the sandbox API
  key as a raw value beginning with persona_sandbox_.
- metadusk/production/persona/webhook: SecretString containing either the
  raw current signing secret (at least 32 bytes) or a JSON object with
  currentSecret and optional previousSecret values for rotation.

Set METADUSK_PERSONA_AWS_SECRETS_ENABLED=true only after the protected
non-secret country configuration and tenant callback prerequisites are
provisioned. The feature flag defaults to false and is rejected outside
production mode. With the flag enabled, the API key is injected into the
existing country configuration validator in memory; the local country
configuration must omit its apiKey field. The webhook secret is validated
in memory and supplied to the existing signature verifier. No credential file
is written, and AWS SDK error details or secret values are not returned in
application errors.

The API adapter factory still hard-registers all eight country adapters as
disabled. This secret-loading flag does not enable a provider route. The
production no-persistence launch policy continues to reject verification
execution and webhook ingress. No secret values have been read as part of
repository implementation or CI; CI exercises the reader with synthetic
fixtures only. A controlled instance-role retrieval check and provider
qualification remain separate operational gates.


### Updated public-coverage research (9 December 2026)

A fresh check of Persona's public Help Center located country-specific Database
Verification guides for **Kenya** and **South Africa**, in addition to the
previously documented Nigeria guide. The earlier checkpoint table above has
been corrected. The newly located guides state these default input groups:

| Country | Publicly documented default inputs | Evidence boundary |
|---|---|---|
| Kenya (KE) | Name, birthdate, one of Kitambulisho / passport number / Alien Card number, and address details. | The public guide describes the default Inquiry collection flow. It does not prove this MTS account's API-only Transactions entitlement or exact transaction field configuration. |
| South Africa (ZA) | Name, birthdate, South African Identification Number, and address details. | The public guide describes the default Inquiry collection flow. It does not prove this MTS account's API-only Transactions entitlement or exact transaction field configuration. |
| Nigeria (NG) | Name, birthdate, one of Driver's Licence / Voter ID / BVN / NIN / Virtual NIN, and address details. | Public guide exists; account entitlement and API-only transaction configuration remain unverified. |

A current public Help Center index lists 40 pre-configured verification
templates and includes Kenya, Nigeria and South Africa among the Database
Verification country guides. The search performed for this checkpoint did not
locate equivalent public Database Verification guides for Ghana, Egypt,
Uganda, Rwanda or Senegal. This absence is not proof of non-coverage; the
Persona account Coverage Map and written account-specific confirmation remain
authoritative for this project.

Official sources:
- Kenya: https://help.withpersona.com/articles/2gTrt2bnoBlFumtloD1c6s/
- South Africa: https://help.withpersona.com/articles/qQoTTJj7lgX8nJD9YHck5/
- Nigeria: https://help.withpersona.com/articles/4mqz5Maigq6eNmOmyK6JGT/
- Country-guide index: https://help.withpersona.com/verifications/features/pre-configured-templates/

**Important integration distinction:** the country guides describe the default
customer Inquiry flow, while MTS requires the separate silent Database
Verification via API transaction flow. Do not enable an Inquiry fallback or
assume the country guide's field names map directly to the configured API
transaction. Obtain the account's exact transaction type, fields, required
attributes, identifier acceptance and matching rules from Persona before
creating country configuration.

### Full CI completion (9 December 2026)

The reconciled PR head
`f0336c97b762b0bf1566bedfbd1c1f4fa3a96280` completed full verification-platform
workflow run
https://github.com/Iamgetty/metadusk-identity/actions/runs/48359818555
with **all 12 jobs successful**. This includes service typecheck and tests,
PostgreSQL identity-core integration, SDK build/tests, CLI tests, both
x86_64 and aarch64 seccomp checks, container/Compose validation, production
image isolated-runtime qualification, secret/dependency/SBOM scanning, and the
production-release gate.

This validates the code and its release guardrails only. It does not establish
Persona account entitlement, country coverage, provider behavior, or production
readiness. The branch remains a draft; all eight adapters remain disabled; no
Persona secret value has been retrieved; and production verification and
webhook ingress remain blocked by the no-persistence policy.
