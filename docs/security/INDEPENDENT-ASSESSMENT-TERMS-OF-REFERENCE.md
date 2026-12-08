# Independent security and production assessment — terms of reference

**Template only. Assessor, scope, test environment and authorization must be agreed before assessment activity.**

## Objective
Provide an independent evidence-based assessment of the exact Metadusk Identity/MCS Security release candidate and determine whether it may proceed to a separately authorized controlled-release decision. This is not authorization to enable production or test live customer systems.

## Independence
The assessor must be independent of implementation/remediation authors, disclose conflicts, demonstrate relevant application-security/identity/cryptography/privacy/infrastructure qualifications, report to authorized product/security risk owners and retain the right to report unresolved risks without implementation-team editing.

## Scope lock
Record exact repository SHA, PR/merge commits, build artifact digest, SBOM, provenance, configuration revision, deployment topology, provider/adapter versions, test accounts and included/excluded features. Any code/configuration change after scope lock requires a new SHA review and impact decision.

## Rules of engagement
- Use synthetic identities, synthetic documents, synthetic secrets and non-production signing keys only.
- Do not access production/customer accounts, production KMS/HSM keys, real identity documents, biometrics or personal data.
- Do not perform destructive, intrusive, load, denial-of-service or external network tests without separate written authorization.
- Do not activate external provider endpoints or transmit evidence without separate legal/privacy and product approval.
- Stop if real personal data, production credentials or unexpected persistence is encountered; preserve only approved non-sensitive metadata and notify the incident contact.
- Keep the production verification route disabled.
- Agree test windows, contacts, data handling, report distribution and deletion/retention before work begins.

## Deliverables
1. Scope and methodology.
2. Threat model and attack-surface review.
3. Findings register with severity, evidence, reproduction, impact and remediation guidance.
4. Exact commit/build/dependency/SBOM references.
5. Retest evidence for remediated findings.
6. Privacy/no-persistence and infrastructure limitations.
7. Excluded areas and residual risks.
8. Signed independent conclusion and conditions.

## Acceptance and change control
The assessment must not rely solely on CI, static scans, implementation assertions or source-only review for deployed controls. No Critical or High findings may remain open for a proceed recommendation. Moderate findings require written acceptance by an authorized risk owner. New commits, providers, jurisdictions, data flows, keys, endpoints or infrastructure changes require scope-impact review.

The final report is an independent opinion within the stated scope, not a legal opinion, regulator approval, certification or production release authorization.
