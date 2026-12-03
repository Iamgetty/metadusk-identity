# DII backup and restore infrastructure inventory — 2026-12-03

## Scope and method

Read-only inspection of the implementation branch, the DII deployment assets, the connected Cloudflare account and AWS APIs. No infrastructure, configuration, backups, databases, workers or secrets were changed.

This is an access-limited inventory, not a certification that no backups exist anywhere. Where an API was denied, the resource state is **unknown**, not absent.

## Verified repository findings

1. The DII service wrapper points to the runtime in `apps/identity-core`; it does not provision cloud infrastructure.
2. The reviewed DII deployment Compose file defines one container, a read-only provider-module mount, local loopback port publication, resource limits and log rotation. It contains no database backup sidecar, snapshot schedule, restore job, RDS provisioning, AWS Backup plan, or R2 bucket.
3. The first-party environment example configures PostgreSQL via `DATABASE_URL`, `IDENTITY_PERSISTENCE=postgres`, and explicit staging auto-migration. It does not define backup, PITR, snapshot, export or restore settings.
4. The migration runner verifies migration checksums and rejects unknown migration versions. This protects schema migration integrity; it is not a database backup or restore mechanism.
5. The account-deletion maintenance script prunes expired state only under an explicit non-production gate. It is not a backup job.
6. The account-deletion dry-run remains read-only and does not implement finalization or deletion replay.

## Cloudflare account inspection

- The connected Cloudflare account is the Metadusk Inc account.
- Read-only Worker Script listing returned a Worker named `metadusk-identity`.
- Read-only R2 bucket listing returned HTTP 403, API error 10042: **“Please enable R2 through the Cloudflare Dashboard.”**
- Therefore R2 bucket inventory, object retention, lifecycle, lock/immutability and cross-account replication cannot be verified. R2 appears not enabled for the connected account; do not treat it as an available DII backup target.
- The presence of a Cloudflare Worker does not establish that PostgreSQL backups are being created or retained.

## AWS account inspection

- Read-only regional discovery succeeded.
- Read-only RDS inventory calls (`DescribeDBInstances`, `DescribeDBSnapshots`) and AWS Backup inventory calls (`ListBackupPlans`, `ListProtectedResources`, `ListBackupVaults`) were attempted across the discovered enabled AWS regions.
- The calls were denied by an explicit AWS Organizations service control policy. The denial affected the RDS and AWS Backup inventory APIs; this is not evidence that the account has no RDS databases or backups.
- The connected AWS role cannot currently prove the DII database's existence/location, automated backup retention, PITR window, snapshot encryption, AWS Backup coverage, vault lock, copy policy or restore-point availability.
- No production restore or mutation was attempted.

## Current evidence classification

| Control | Result | Evidence / limitation |
|---|---|---|
| DII deployment declares backup automation | Not present in reviewed deployment assets | Compose and first-party environment example inspected |
| Migration integrity | Implemented | SHA-256 migration checksums and unknown-version rejection in migration runner |
| Account-deletion dry-run | Implemented, report-only | Read-only repeatable-read evaluator |
| DII backup schedule | Unknown | AWS inventory blocked by explicit SCP deny |
| DII PITR configuration | Unknown | RDS inventory blocked by explicit SCP deny |
| AWS Backup plans/vaults/protected resources | Unknown | AWS Backup inventory blocked by explicit SCP deny |
| Cloudflare R2 bucket backup target | Not available in connected account at inspection | API reports R2 must be enabled |
| Restore exercise evidence | Not found in reviewed DII repository paths | No restore job/runbook or successful restore artifact was identified in reviewed paths |
| Deletion tombstone replay | Not implemented | Design-only, pending approvals |
| Destructive finalization | Not implemented/authorized | No finalization worker |

## Immediate release blockers

1. Obtain AWS Organizations administrator assistance to review the explicit service control policy and grant the least-privilege read-only inventory permissions for RDS and AWS Backup. Do not request broad account administrator permissions.
2. Confirm the authoritative DII PostgreSQL service, account, region and environment mapping from the deployment owner. Do not assume any older TradeMate AWS database is the DII database.
3. Obtain evidence for RDS automated backup retention and point-in-time recovery, including the actual database instance/cluster, encryption key, backup window and restore window.
4. Obtain AWS Backup plan, vault, protected-resource, lifecycle, copy and vault-lock evidence if AWS Backup is used.
5. Identify any backup path outside RDS/AWS Backup (for example, managed database-provider backups or approved encrypted logical exports) and its owner.
6. Run a restore only in an isolated non-production environment with explicit authorization; record integrity checks, recovery duration and recovery-point age.
7. Define and test how pending-deletion status and all revocation records survive restoration before any future finalization feature can be approved.

## Required next steps

- Ask the AWS Organizations administrator to provide or approve narrowly scoped read-only access for `rds:DescribeDBInstances`, `rds:DescribeDBClusters`, `rds:DescribeDBSnapshots`, `rds:DescribeDBClusterSnapshots`, and AWS Backup list/get inventory operations in the actual DII regions.
- Once access is available, repeat inventory against the confirmed DII account and region only, then expand to all regions if the account's deployment policy requires it.
- Do not enable R2 solely to make this inventory pass. First select the approved backup architecture, jurisdiction, encryption and retention requirements.
- Keep the deletion evaluator report-only. Do not add a destructive worker, alter audit immutability, or claim deletion safety based on a zero-blocker report.

## Safety statement

No cloud resources, databases, backups, buckets, workers, keys, deployment settings or secrets were modified. PR #80 remains open and unmerged; no production deployment or destructive account deletion is authorized.

## Architecture boundary: DII versus customer-installed MTS

This inventory applies only to **first-party DII's own PostgreSQL-backed identity authority**, where that persistence mode is explicitly configured and approved.

It does **not** apply to customer-installed Metadusk Trust Services (MTS). MTS customer installation remains headless, stateless and database-free:
- No PostgreSQL, SQLite, embedded database, cache, object store, local evidence store or durable queue is required or permitted as an MTS-owned persistence dependency.
- MTS processes submitted verification information transiently in memory, returns the normalized response to the caller and clears sensitive references on completion. Runtime memory clearing is best-effort; it is not a guarantee of physical erasure.
- MTS must not create customer identity, credential, session, MFA, evidence, verification-result, idempotency, audit or transaction records.
- No MTS backup, snapshot, restore job, database migration or persistence sidecar is part of the customer installation.
- A customer may operate its own systems of record independently. Those systems and their backups remain customer-owned and are outside MTS's storage boundary; MTS must not silently require them to be a Metadusk-managed database.

The repository's historical `docs/verification-platform/persistence-model.md` is explicitly marked **REJECTED / NOT APPLICABLE** and must not be treated as an implementation proposal. The accepted stateless architecture and its no-persistence qualification tests govern customer-installed MTS.

A successful DII PostgreSQL backup/restore exercise therefore cannot be used as evidence that MTS is stateless, and MTS statelessness cannot be used as evidence that DII's PostgreSQL backups are adequate.

## MTS stateless installation source review — separate from DII backups

A focused source review was also performed to ensure the DII backup work does not create an MTS persistence requirement:

- `apps/verification/package.json` runtime dependencies are OCR/PDF/ASN.1/JPEG processing libraries; no database, cache, queue, object-storage or telemetry client dependency is declared.
- `apps/verification/Dockerfile` builds a non-root distroless runtime and declares no database service, persistent volume or writable application-data mount.
- `apps/verification/src/stateless-verification.ts` describes request-lifecycle execution, returns a normalized result to the caller and best-effort clears sensitive request references in `finally`. This is not a guarantee of physical memory zeroization.
- `apps/verification/test/stateless-architecture.test.mjs` statically rejects common database/cache/object-storage/telemetry imports, browser persistence APIs, filesystem write primitives and sensitive-data logging patterns. These are regression checks, not proof against every dynamic/runtime persistence path.
- The no-persistence qualification records explicitly leave host, proxy, Cloudflare, AWS, provider, telemetry, crash-dump, swap and backup inspection open. Source-level checks alone do not certify a deployed host.
- The evidence-parser systemd units are reference deployment assets, not evidence that the isolated parser is installed on a qualified host. The example journald `Storage=none` setting is host-wide and must not be installed on a shared host; no effective host journald configuration was inspected.

The verification service uses bounded process-local controls in some runtime paths. These are ephemeral process memory, not a durable store or database. Any capability that requires durable cross-process state must remain unavailable in the MTS stateless profile unless an explicitly customer-controlled external authority is part of the integration contract; it must not be implemented by silently adding an MTS-owned database, cache or queue.

**Qualification status:** source and package-level no-persistence regression controls exist; independent deployment/runtime inspection remains open. This section does not change the scope of DII backup/restore qualification.

