# Repository implementation layout and migration plan

**Purpose:** Safely organize the existing implementation under their direct MIVC service directories without breaking builds, CI, container builds, tests, open pull requests or the customer-installed stateless boundary.

**Baseline inspected:** `main` at `78682a58cc59bb22d004a684e02bba8a8690a409`.

## 1. Current implementation locations

| Current path | Role | Proposed service-owned destination |
|---|---|---|
| `apps/identity-core/` | First-party DII runtime, tests, migrations, scripts and container context | `services/digital-identity-infrastructure/runtime/` |
| `apps/verification/` | MTS runtime, tests, parser, service deployment assets and container context | `services/metadusk-trust-services/runtime/` |
| `packages/verification-sdk/` | Public/headless MTS SDK | `services/metadusk-trust-services/sdk/` |
| `packages/verification-cli/` | MTS CLI | `services/metadusk-trust-services/cli/` |

These are proposed target paths, not changes already applied. They must be validated against all consumers and branch dependencies before execution.

## 2. Verified CI path dependencies

The active `.github/workflows/verification-platform.yml` workflow uses these exact paths:

- Node/npm cache dependencies: `apps/verification/package-lock.json`, `apps/identity-core/package-lock.json`, and `packages/verification-sdk/package-lock.json`.
- Install, typecheck and test working directories: `apps/verification`, `apps/identity-core`, `packages/verification-sdk`, and `packages/verification-cli`.
- Release-boundary script: `apps/verification/scripts/verify-release-boundary.mjs`.
- Docker build context: `apps/identity-core`.
- Example environment file: `apps/identity-core/deploy/identity.env.example`.
- Compose validation file: `apps/identity-core/deploy/docker-compose.yml`.
- Compose build context and Dockerfile paths are relative to the existing repository layout.

The active `.github/workflows/security.yml` workflow also runs npm installation and dependency audits from the four current package/runtime directories and scans the full repository history.

Any directory move must update every one of these references in the same tested change. A path rename alone is not sufficient.

## 3. Verified container-build dependencies

### DII container

`apps/identity-core/Dockerfile` uses the current directory as its build context and copies:

- `package.json` and `package-lock.json`;
- `src/`;
- `scripts/`.

The Compose file is `apps/identity-core/deploy/docker-compose.yml`. Moving the DII runtime requires changing the workflow build context, Compose path and build context, deployment documentation and any external build invocation.

### MTS container

`apps/verification/Dockerfile` currently uses repository-root-relative COPY paths for:

- `apps/verification/package.json` and lockfile;
- `apps/verification/tsconfig.json`, `src/` and parser launcher source;
- `packages/verification-cli/catalog/products.json`.

It also uses the working directory `/workspace/apps/verification` and runtime directory `/app/apps/verification`. A move requires deliberate changes to both the Dockerfile and the CI invocation, and the SDK/CLI destination must be decided before changing the catalog COPY path.

## 4. Documentation organization proposal

Move documentation by ownership, not by filename alone:

- `docs/audits/` → `governance/audits/`
- `docs/privacy/` → `governance/privacy/`
- `docs/security/` → `governance/security/`
- `docs/operations/` → `governance/operations/`
- `docs/identity/` → `services/digital-identity-infrastructure/docs/`
- `docs/verification-platform/` → `services/metadusk-trust-services/docs/`
- `apps/verification/docs/` → `services/metadusk-trust-services/docs/engineering/`

Before any move, enumerate all Markdown links, relative links, workflow references and external links to each document. Preserve the source content and update all inbound references in the same PR. Do not move governance-level decisions into an individual runtime directory.

## 5. Root-level GitHub constraints

The four primary human-facing sections remain:

- `README.md`
- `architecture/`
- `governance/`
- `services/`

However, `.github/` must remain at the repository root for native GitHub Actions workflow discovery, CODEOWNERS, Dependabot and pull-request templates. Root metadata such as `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `.gitignore` and `.gitleaksignore` should also remain discoverable and functional. The four sections are therefore the primary product/architecture structure, not the only literal filesystem entries.

## 6. Branch and pull-request compatibility gate

At the inventory snapshot, the destination had 79 branches and 42 open pull requests: 24 targeted `main`, while 18 targeted intermediate feature/release branches. Many open PRs use the existing `apps/` and `packages/` paths.

A mass directory move on `main` would make these PRs conflict or become unbuildable. Before a runtime move:

1. Export the exact open-PR list and each head/base SHA.
2. Identify which PRs touch or depend on each current path.
3. Preserve stacked dependency order; do not retarget or close PRs automatically.
4. Land or otherwise reconcile the path-dependent work first.
5. Prepare a compatibility migration PR that updates source paths, Dockerfiles, Compose, workflows, scripts, docs and tests together.
6. Run the full workflow on the proposed tree before merge.

Do not rewrite or force-push user branches as part of this consolidation.

## 7. Execution phases

### Phase A — documentation and service ownership

- Reconcile the source MIVC parent documents with the expanded destination documents.
- Add service indexes and status registers.
- Move documentation in small, independently reviewable batches after link analysis.

### Phase B — implementation path migration

- Move DII runtime, tests and deployment assets under the DII service boundary.
- Move MTS runtime, tests, parser and deployment assets under MTS.
- Place the SDK and CLI under the MTS service boundary.
- Update CI, Docker, Compose, scripts, docs and release packaging atomically.
- Keep customer-installed MTS database-free and stateless; do not add persistence or provider availability claims.

### Phase C — verification and rename readiness

- Verify the seven direct service directories under services/.
- Run all service, SDK, CLI, identity-core, PostgreSQL integration, security, container and release-boundary checks.
- Audit all remaining branches, open PRs, Actions, branch protection, webhooks/integrations, package links and external references.
- Only after verification, prepare the repository rename as a separately reviewed operation.

## 8. Current status

No implementation directory has been moved by this plan. The proposed paths and dependency list are based on the inspected `main` workflow and container files. This document is a migration blueprint, not a declaration that the moves or final rename are complete.
