# DII and MTS Database Ownership and Operating Modes

**Status:** Owner-directed architecture contract for the unified DII/MTS PR consolidation  
**Effective:** 2026-12-06  
**Applies to:** DII (Digital Identity Infrastructure) and MTS (Metadusk Trust Services)

## 1. Purpose

This contract resolves inconsistent statements in historical pull requests and documentation. It is the architecture baseline for the unified PR. Historical PR descriptions, old roadmap statements, deployment examples and implementation choices do not override this contract.

## 2. DII: optional customer database, database-free operation supported

DII is not dependent on a Metadusk-owned database. DII must be capable of operating without a database.

A customer may optionally connect DII to a database that the customer owns and controls. That database remains the customer's resource and system of record for the data and operations delegated to it. This optional integration does not make a database a prerequisite for DII and does not authorize DII to provision, own or require a Metadusk database.

The architecture must preserve the following distinctions:

| Mode / component | Database requirement | Data ownership |
|---|---|---|
| DII database-free / delegated provider mode | No DII database required | Customer identity/provider systems remain authoritative for delegated identity, credential and session state |
| Optional customer-database integration | Optional; only when a customer elects it | Customer owns database, schema, credentials, data, access policy, backups, retention and availability |
| Development/test persistence adapter | Optional and explicitly selected | Test/development environment only; never silently becomes a production requirement |
| Metadusk-owned DII database | Not a default or mandatory dependency under this contract | Requires a separate, explicit architecture decision; no existing PR may assume approval |

The following are mandatory:

- A deployment with no customer database configured must remain a supported DII operating mode.
- Customer database connection settings and adapters must be opt-in. Their absence must not prevent database-free DII startup and supported operations.
- DII must not silently fall back from a failed customer provider to process-local state or a Metadusk database.
- No migration may be applied to a customer database automatically. Customer schema changes require explicit customer-controlled migration procedures and compatibility review.
- DII must not claim that process-local memory provides durable sessions, revocation, single-use redemption, or cross-instance consistency.
- The API and feature documentation must state which capabilities are available in database-free mode and which require a configured customer authority/provider.
- Database drivers must be isolated to the optional adapter/runtime dependency boundary where possible. A database driver in a lockfile does not by itself establish a required database, but the no-database profile must be testable without database connectivity or configuration.
- A customer-specific adapter (including a TradeMate adapter) is not a DII default, not a Metadusk database, and not permission to use another product's infrastructure.

## 3. DII state and capability contracts

For every capability that may need state, the implementation and documentation must identify:
1. the authoritative owner;
2. whether state is needed at all;
3. whether the selected mode is stateless, delegated, or backed by the customer's optional database;
4. consistency and concurrency guarantees;
5. expiry, revocation, replay and recovery behaviour;
6. failure behaviour when the authority is unavailable.

Do not invent an alternative storage layer to avoid calling something a database. Redis, KV, D1, DynamoDB, object storage, queues, local files and caches are not automatically acceptable substitutes. Any such dependency requires a separate explicit design decision.

Database-free does not mean every feature can promise durable state without an authority. If a capability cannot meet its security guarantees in a selected mode, document the limitation and fail safely rather than inventing persistence or claiming unsupported guarantees.

## 4. MTS: zero database and no retained verification state

MTS is independently database-free. It must not use SQL/NoSQL databases, ORMs, database drivers, or database-backed persistence.

MTS processes verification requests transiently. It must not retain customer identity records, credentials, sessions, MFA secrets, verification evidence, raw provider payloads, screening results or transaction payloads. Customers own durable verification attempts, correlation, audit, retention, deletion, appeals and final business decisions.

Do not add a database, cache, queue, object store, result store, retry ledger or other persistence layer to MTS. Parser isolation must fail closed when the production parser boundary is absent or insecure.

## 5. Documentation and implementation precedence

For this consolidation, precedence is:

1. This owner-directed contract and explicit owner decisions.
2. Current approved architecture and provider contracts once reconciled to this contract.
3. Current implementation and tests, which must be checked against the architecture.
4. Historical PRs, old release notes, stale branches and superseded documentation.

When a historical PR conflicts with this contract, preserve its useful work only after adapting it. Do not merge conflicting text or implementation simply to preserve a PR unchanged.

## 6. Required verification

The unified PR must include evidence that:

- DII starts and passes its supported database-free tests without a database URL, database service, migration execution or database connection.
- DII optional customer-database mode is separately tested using synthetic fixtures and a customer-controlled test database only where that integration is being retained.
- A missing optional database configuration does not cause database-free mode to fail.
- A configured but unavailable customer database fails safely for operations that require it; it does not silently fall back.
- No DII production profile makes a Metadusk-owned database mandatory by default.
- MTS manifests, lockfiles, runtime source and deployment artifacts remain database-free.
- No infrastructure, database, secrets, IAM, Cloudflare configuration, paid resource or production route is changed by the PR.

## 7. Change control

Any future proposal to make a database mandatory for DII, introduce a Metadusk-owned DII database, or add another persistence technology must be raised as a separate architecture decision and explicitly approved by the owner. It must not be smuggled into a feature PR, release gate, deployment template or CI requirement.
