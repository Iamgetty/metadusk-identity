# MIVC consolidation inventory

**Status:** Initial repository inventory completed; content reconciliation and structural cleanup remain in progress.
**Destination:** `Iamgetty/metadusk-identity`
**Source:** `Iamgetty/Metadusk-Identity-and-Verification-Center`
**Destination baseline:** `78682a58cc59bb22d004a684e02bba8a8690a409`
**Source main baseline:** `017f35fead10d3b462be0c9f5e7cff35cab78e1a`

## 1. Migration safety rules

- Preserve the existing DII and MTS implementation, tests, migrations, dependencies, deployment assets and Git history in the destination repository.
- Do not replace destination implementation files with source documentation or placeholders.
- Do not delete, archive, rename or otherwise alter the source repository until the destination has passed the final migration and rename-readiness checks.
- Do not merge or deploy as part of this inventory.
- Keep customer-installed MTS mode headless, stateless and database-free; do not weaken its no-persistence boundary.
- Distinguish structural workspaces from implemented, staged, operational or production-ready services.

## 2. Source repository inventory

The source repository's `main` tree contains 8 tracked files. Its other observed branches are:

- `migration/import-metadusk-identity`: 3 tracked files (README, architecture and governance documents only).
- `structure/add-five-mivc-service-workspaces`: 8 tracked files.
- `main`: 8 tracked files.

The source repository's only pull request (#1, "Establish five MIVC service workspaces in the parent repository") is closed and merged.

No application runtime, package, test suite, database migration, deployment configuration or executable service implementation was found in the source repository's inspected branch trees. The implemented DII and MTS runtime code is in the destination repository.

## 3. Source repository branch and PR inventory

The former MIVC repository has exactly three observed branches:

- `main` — 8 tracked files.
- `structure/add-five-mivc-service-workspaces` — 8 tracked files.
- `migration/import-metadusk-identity` — 3 tracked files; this is only an earlier documentation/import proposal, not an implementation transfer.

The source repository has one pull request (#1), which is closed and merged. Its five service-workspace creation is reflected in the destination's nested service directories. No unmerged source PR was found in this snapshot.

## 4. Source-to-destination file reconciliation

| Source path | Destination path | Result |
|---|---|---|
| `README.md` | `README.md` | Present; destination version is expanded and needs final editorial reconciliation |
| `architecture/mivc-architecture-and-service-boundaries.md` | Same path | Present; destination version reflects the two-division structure and needs final editorial reconciliation |
| `governance/service-capability-register.md` | Same path | Present; destination version reflects the two-division structure and needs final editorial reconciliation |
| `services/digital-credential-services/README.md` | `services/identity-center/digital-credential-services/README.md` | Exact content match |
| `services/digital-signature-and-trust-transactions/README.md` | `services/trust-services/digital-signature-and-trust-transactions/README.md` | Exact content match |
| `services/identity-governance-and-administration/README.md` | `services/identity-center/identity-governance-and-administration/README.md` | Exact content match |
| `services/identity-intelligence-services/README.md` | `services/identity-center/identity-intelligence-services/README.md` | Exact content match |
| `services/privacy-and-consent-services/README.md` | `services/identity-center/privacy-and-consent-services/README.md` | Exact content match |

All 8 files from the source `main` tree have corresponding destination locations. Five service README files are byte-for-byte identical. The three parent-level documents have evolved in the destination; they must be checked for semantic preservation, not overwritten with older source copies.

## 5. Destination implementation to preserve

The destination `main` tree contains 313 tracked files across 51 directories. Important implementation and support areas include:

- `apps/identity-core`: DII runtime, migrations, tests, scripts and deployment assets.
- `apps/verification`: MTS/verification runtime, tests, parser and deployment assets.
- `packages/verification-sdk`: typed SDK.
- `packages/verification-cli`: CLI.
- `services/identity-center`: DII service boundary and four planned Identity Center workspaces.
- `services/trust-services`: MTS service boundary and planned digital-signature/trust-transaction workspace.
- `architecture/` and `governance/`: parent-level architecture and service governance.
- `docs/`: implementation, audit, privacy, security, operations and verification-platform documentation.
- `.github/`: active GitHub Actions workflows, CODEOWNERS, Dependabot and PR template.

The runtime source trees are deliberately not moved in this inventory. Any future move under `services/` requires a separate dependency/path audit and CI validation.

## 6. Repository organization findings

The destination README currently describes four primary sections: `README.md`, `architecture/`, `governance/` and `services/`. The actual GitHub root also contains `.github/`, root policy/metadata files, `apps/`, `docs/` and `packages/`.

The four requested sections can remain the primary human-facing organization. However, `.github/workflows/` must remain at GitHub's required location for native Actions discovery. Runtime and package locations must not be moved until every workflow, Docker context, script, import, test and deployment reference has been mapped.

## 7. Open work that must be protected

At the initial inventory snapshot before PR #75 was opened, the destination had 79 branches and 42 open pull requests. The current snapshot after creating the consolidation branch and PR #75 is:

- 80 branches.
- 43 open pull requests, including this draft inventory PR.
- 25 open pull requests targeting `main`.
- 18 open pull requests targeting other branches in stacked dependency chains.

These branches and pull requests contain work unrelated to the source repository's eight-file MIVC tree. They must be inventoried and protected during any repository rename or directory reorganization. Do not bulk-close, rebase, merge or delete them as part of the consolidation.

## 8. Semantic reconciliation of the three parent documents

The source README, architecture document and capability register were compared with the destination versions. The destination documents are not byte-for-byte copies because they describe the updated consolidated repository and the two-division structure. Their source requirements have been reconciled as follows:

- **README:** all seven service domains remain represented; the five planned service workspaces are still explicitly marked structural only; API-first/headless and provider-neutral principles remain; customer-installed mode remains database-free and stateless; centrally operated DII is explicitly distinguished from customer-installed mode.
- **Architecture:** the parent MIVC role, DII and MTS service boundaries, five planned workspaces, cross-service contract requirements, state/data ownership rules, security constraints and explicit approval gates remain represented. The destination updates the old two-repository model to the user's chosen one-repository consolidation model while preserving the actual runtime source locations until a separately tested path migration.
- **Capability register:** all seven service domains, current DII/MTS implementation dispositions, five planned workspace statuses, repository boundaries and the status vocabulary remain represented under Identity Center and Trust Services.

The three documents are therefore semantically integrated in the destination branch; the five service README files are exact content matches at their mapped nested paths. The source `main` tree has no additional runtime or package files that need to be imported.

## 9. Remaining completion gates

- Complete semantic review of the three parent-level documents and retain all valid source requirements.
- Correct any README claims that do not match the actual repository tree.
- Decide whether the four requested root entries mean four primary sections or literally the only root entries; native GitHub Actions and standard repository metadata constrain the latter.
- Map every workflow, Docker context, package script, import, documentation link and deployment reference before relocating implementation directories.
- Verify all 7 service domains remain grouped under Identity Center and Trust Services, with accurate implementation status.
- Verify all open PRs, branches, repository integrations, links and automation are safe before renaming.
- Run relevant tests and required CI checks after each structural change.
- Obtain explicit approval before the final repository rename or source repository retirement.

**This inventory does not declare the repository rename or source repository retirement ready.**
