# Repository working instructions

Before making any change in this repository, read these canonical records in this order:

1. docs/engineering/UNIFIED-DII-MTS-PR-CONSOLIDATION.md — complete current PR inventory, provenance, exact source heads, review findings, integration decisions, CI evidence and session history.
2. docs/architecture/DII-MTS-DATABASE-OWNERSHIP-AND-OPERATING-MODES.md — binding DII/MTS database ownership and operating-mode contract.
3. docs/architecture/DII-ENDPOINT-STATE-AUTHORITY-MATRIX.md — endpoint-by-endpoint state ownership and database-mode matrix.
4. architecture/mivc-architecture-and-service-boundaries.md — MIVC service ownership and cross-service boundaries.
5. docs/operations/FINALIZATION-AND-LAUNCH-ROADMAP.md — release gates and current launch policy.
6. Relevant service README and implementation/provider contracts.

## Non-negotiable architecture

- DII operates without requiring a database.
- A customer's own database is an optional integration. The customer owns the database, schema, credentials, data, backup, retention and availability.
- DII's database-free/delegated mode must remain supported.
- Do not make a Metadusk-owned database mandatory or silently fall back to one.
- Do not silently fall back to process-local memory when a selected customer authority is unavailable and durable state is required.
- PostgreSQL adapters may exist for optional customer integrations or explicit development/test profiles; their existence does not make a database mandatory for DII.
- MTS is database-free and transient. Do not add databases, caches, queues, object storage, result stores, evidence stores or other persistence to MTS.
- Do not substitute Redis, KV, D1, DynamoDB, object storage, queues or filesystem state for a database without a separate explicit architecture decision.
- DII and MTS retain distinct service responsibilities and security/readiness checks, but currently operate through the same shared non-production backend environment. Do not assume separate backend infrastructure, hosts or custom subdomains. Preserve internal service isolation and the agreed shared deployment model.

## Pull request consolidation

- PR #141 completed the original DII/MTS consolidation and merged to `main` on 2026-12-07 (merge commit `5cdceb7b36d0ef583d8b5f5d9df504f1229d120a`). It is no longer draft or open.
- Follow-up capability work must be integrated by reviewed capability through focused PRs. The post-consolidation `integration/dii-mts-unified-pr` branch is not automatically safe to merge wholesale into `main`; re-check its divergence and reconcile main-only changes first.
- Keep source PRs open until the relevant consolidation has been accepted and merged. Do not close source PRs without checking the current consolidation state and preserving provenance.
- Read the consolidation ledger before proposing to reopen, recreate or repeat work from an existing PR.
- Preserve source PR numbers, exact source head SHAs, review comments, inline threads, test results and the reason for every integration or exclusion.
- Do not merge stale feature branches wholesale. Integrate by reviewed capability.
- Do not close source PRs before the relevant consolidation is accepted and merged; after that, close only when superseded and provenance is recorded. PR #141 is already merged; do not attempt to merge it again. Preserve branch protection and require explicit owner approval for deployments.

## Operational restrictions

- No infrastructure, secrets, IAM, Cloudflare configuration, paid resources, production routes, provider activation or deployments are authorized by the consolidation PR.
- Do not use TradeMate infrastructure, credentials, domains or databases as Metadusk infrastructure.
- Do not use Render for current checks; use Cloudflare and AWS as the current platform references.
- Do not use AppDeploy.
- Treat historical infrastructure observations as stale until revalidated.
- Passing CI is not independent security, privacy/legal, operational or production approval.

## Updating this record

Every future work session must update the consolidation ledger with:
- date and exact branch/PR head SHA;
- PRs inspected and source head SHAs;
- files/commits integrated or deliberately excluded;
- review findings and how each was resolved;
- exact workflow run IDs and conclusions;
- remaining blockers and approvals.

Never claim a PR was fully reviewed if any patch, comment, review thread or commit was not inspected. Never claim a change is saved unless it is committed in the repository or otherwise verifiably recorded.
