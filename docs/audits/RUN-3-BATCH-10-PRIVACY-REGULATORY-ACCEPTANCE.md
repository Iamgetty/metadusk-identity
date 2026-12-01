# Run 3 — Batch 10: Privacy, legal and regulatory acceptance

## Status

In progress. This batch adds controlled privacy/legal evidence templates and static release-gate checks. It does not provide legal advice, determine applicable laws, approve a lawful basis, sign a DPA, file a DPIA with a regulator, or authorize processing in any country.

Candidate PR: pending creation; stacked on Batch 09 PR #50.

## Finding B10-001 — Privacy/legal release acceptance lacked a single attributable evidence pack

**Severity:** High (regulatory, privacy and release-governance risk)

### Evidence
Existing architecture, no-persistence and release-gate documents required privacy/legal review, but there was no single structured register to capture the full data flow, controller/processor roles, purpose/lawful basis, jurisdictions, cross-border transfers, provider/subprocessor terms, retention/deletion and attributable approvals for an exact release. Without that record, a generic legal/privacy approval could be incorrectly treated as covering a different country, provider, purpose or data category.

### Candidate remediation
- Add a data-flow and retention register covering customer identity data, claims, public/private signing keys, verification evidence, normalized outcomes, telemetry, backups and external providers.
- Add a jurisdiction-specific legal/privacy acceptance record with controller/processor roles, lawful basis, sensitive/biometric conditions, rights, transfer mechanisms, DPA/subprocessor terms, security evidence, conditions and attributable approvals.
- Add a DPIA and international transfer assessment checklist covering screening, necessity/proportionality, risks, no-persistence evidence, government access, localization, supplementary measures and regulator consultation.
- Link the evidence pack into the production release gates.
- Add static tests to prevent removal of core privacy/legal gate requirements.

## Policy boundary preserved

- No-persistence remains mandatory for identity evidence, biometrics, national identifiers, credentials and raw verification responses under the current MCS policy.
- A stateless application API does not prove that host, cloud, proxy, telemetry, backup, customer or external provider systems are non-retentive.
- External provider integration is not authorized merely by technical adapter availability.
- No generic global or country-specific compliance claim is made by these templates.
- No legal basis, controller/processor role, transfer mechanism, provider DPA, country route or production activity is approved by this batch.

## Required completion evidence

1. Customer/controller identifies each purpose, role, lawful basis and data category.
2. Qualified counsel maps applicable laws and jurisdictions for data subjects, customer/provider establishments, processing, access, storage, support and transfers.
3. Privacy/DPO completes DPIA screening and full assessment where required, including biometrics/sensitive data, automated decisions and impact on affected people.
4. Each external provider/subprocessor supplies executed DPA/contract, current subprocessor list, data location, support access, retention/deletion, backup, incident notification and audit evidence.
5. Cross-border transfer instruments and transfer impact assessments are completed where required; localization/sector rules are confirmed.
6. Deployed no-persistence evidence covers host, cloud, CDN/WAF, reverse proxy, logs, traces, APM, crash dumps, backups, swap, provider SDKs and support tooling.
7. Data-subject request, breach notification, deletion and exit processes have named owners and tested procedures.
8. The exact purpose, customer, jurisdiction, data categories, adapter version, region, provider, retention and release configuration receive attributable product, customer, privacy/legal, security and operations approvals.

## Verification status

The templates and static tests are in this branch. Exact-head CI is pending. No local test execution is claimed. No legal review, regulator consultation, DPA execution, provider transfer or production processing was performed.

## Decision

Batch 10 remains OPEN pending exact-head CI, qualified legal/privacy review, customer/controller acceptance, completed DPIA/TIA where required, executed provider agreements, deployed no-persistence evidence and signed release-specific approvals.

**Production remains NOT APPROVED.**
