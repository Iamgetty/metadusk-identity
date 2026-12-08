# DPIA and international transfer assessment checklist

**Screening and evidence template only. Complete with qualified privacy/legal counsel for each purpose and jurisdiction.**

## A. Screening
- [ ] Describe operation, purpose, controller(s), processor(s), customer instructions and independent decisions.
- [ ] Inventory personal, sensitive/special-category, biometric and national-ID data.
- [ ] Identify subjects, including children/vulnerable people where relevant.
- [ ] Estimate scale, frequency, geographic scope and duration.
- [ ] Identify systematic monitoring, matching, profiling, automated decisions and new technologies.
- [ ] Record applicable law and why a DPIA is or is not required.
- [ ] If required, complete before processing begins.

## B. Necessity and proportionality
- [ ] Demonstrate necessity of each field and assess less intrusive alternatives.
- [ ] Minimize collection, use, disclosure, access and retention.
- [ ] Separate authentication from verification purposes.
- [ ] Prohibit secondary use/model training/marketing/analytics unless separately approved.
- [ ] Define accuracy, human review, correction and challenge procedures.
- [ ] Assess false match, false rejection, outage and exclusion harms.

## C. Risk
Assess likelihood, severity, mitigations, residual risk and owner for unauthorized access/tenant boundary failure; document/biometric disclosure; re-identification/linkage; provider/subprocessor misuse; sensitive persistence in logs/traces/cache/queues/crash dumps/swap/backups/support; incorrect matching/bias; unreviewable automated decisions; cross-border access; revocation-state rollback; key compromise; denial of service and recovery failure.

## D. No-persistence verification
- [ ] No database/object-store writes for evidence or raw verification results.
- [ ] No temporary files, swap, cache, queue, dead-letter or retry store captures evidence.
- [ ] Proxy/WAF/CDN/application/host/container logs omit bodies and sensitive headers.
- [ ] APM/traces/metrics/analytics/crash/support tools do not capture prohibited content.
- [ ] Provider SDKs/processors have approved retention/deletion settings and contracts.
- [ ] Runtime buffer clearing is described as best-effort, not guaranteed memory erasure.
- [ ] Obtain independent evidence from deployed host, cloud account and each provider.
- [ ] If prohibited retention is found, stop the route and invoke incident/privacy response.

## E. International transfer impact assessment
- [ ] Exporter/importer legal entities and roles.
- [ ] Origin/destination countries, onward transfers and support locations.
- [ ] Data categories, purpose, frequency, volume and retention.
- [ ] Applicable transfer restriction and current legal transfer mechanism.
- [ ] Adequacy/recognition status where relevant, current on review date.
- [ ] Contractual safeguards, enforceability and subprocessor flow-down.
- [ ] Government access/disclosure risk and challenge process.
- [ ] Encryption, key location, key access and separation of duties.
- [ ] Localization and sector-specific requirements.
- [ ] Supplementary technical/organizational measures and residual risk.
- [ ] Review date and change triggers.

## F. Consultation and approval
- [ ] Consult customer/controller and stakeholders where appropriate.
- [ ] Consult privacy/DPO and qualified legal counsel.
- [ ] Determine regulator consultation/prior authorization requirements.
- [ ] Record conditions, residual risk acceptance and excluded use cases.
- [ ] Obtain approval before sandbox or production transfer.
- [ ] Reassess on purpose, jurisdiction, data, provider, subprocessor, region, technology or law changes.

## G. Evidence pack
Attach versioned references to the data-flow/retention register, jurisdiction/legal acceptance record, DPA/subprocessor list, provider security and deletion evidence, no-persistence/deployed configuration evidence, threat model/penetration test/retest, customer notices/rights process, incident and backup/restore procedures, signed approvals and reassessment date.

A checklist is not a legal determination. Production remains blocked until authorized legal/privacy, product and security owners accept the exact processing activity and release.
