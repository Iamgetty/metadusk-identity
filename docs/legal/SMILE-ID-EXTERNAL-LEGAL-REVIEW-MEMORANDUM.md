# Metadusk Identity — Smile ID External Legal Review Memorandum

**Document type:** Interim vendor due-diligence memorandum for external counsel  
**Reference:** MTS-HQ-128  
**Evidence cut-off:** 4 December 2026  
**Status:** MTS/Smile ID approval confirmed by project owner on 2026-12-04; documentary approval evidence to be attached to the release record  
**Version:** 0.1

> **Important limitation:** This is a working evidence memorandum, not legal advice, a completed audit, a provider approval, or a determination that Smile ID complies or fails to comply with any law or security standard. It records what was available for review and identifies matters requiring confirmation. Missing policy or contract text has not been reconstructed.

## 1. Executive summary

The material currently available is sufficient to brief external counsel and begin the MTS-HQ-128 legal review. It is not sufficient to close that gate, approve Smile ID for production use, or confirm that the provider's contractual and operational controls meet Metadusk Identity's requirements.

The principal open matters are:

- the full, account-applicable Data Processing Agreement (DPA), including operative clauses and schedules;
- the scope of Smile ID's stated business purposes, particularly research and development, analytics, fraud monitoring, and any cross-customer or model-related use;
- the identity and locations of affiliates, subprocessors, and other recipients;
- international data flows and applicable transfer mechanisms;
- category-specific retention and deletion periods, including biometric data, fraud records, backups, and onward copies;
- controller/processor role allocation by purpose and jurisdiction; and
- verifiable, current security assurance evidence and contractual protections.

**Status update (2026-12-04):** The project owner has confirmed that MTS/Smile ID approval has been granted. This supersedes the earlier pending-approval status for the approval decision. The underlying approval artifact, approved provider products, country scope, effective date and any conditions must be attached to the release evidence bundle before those specific production routes are enabled. This update does not convert the earlier partial DPA/retention excerpts into complete contract evidence, does not represent an independent legal opinion, and does not authorize production activation or final platform release.

## 2. Evidence reviewed and limitations

### 2.1 Materials considered

1. **Smile ID — Preliminary Privacy, Data Protection & Security Assessment**, Version 0.1, dated 4 December 2026, seven pages.
2. **Smile ID Data Processing Agreement extract**, last updated 10 July 2026, supplied text covering the summary and definitions through section 2.4 only.
3. **Smile ID Data Retention Policy extract**, last updated 10 July 2026, supplied one-page excerpt, with section 4.1 truncated mid-sentence.
4. Public references supplied for review:
   - [Smile ID Privacy Policy](https://smile.id/privacy-policy)
   - [Smile ID Data Retention Policy](https://smile.id/data-retention-policy)
   - [Drata Trust Centre](https://app.drata.com/trust/9cbc5c4d-0c38-11ee-865f-029d78a187d9)

The assessment records that the embedded policy PDFs and individual Drata Trust Centre evidence screens were not successfully extracted for direct examination. Accordingly, the assessment is not a completed audit, legal opinion, certification verification, or proof of control failure.

### 2.2 Evidence boundaries

The DPA extract ends at section 2.4. No conclusion can be drawn from the supplied extract about operative provisions governing security, confidentiality, breach notification, subprocessors, international transfers, audit rights, assistance, liability, termination, or deletion.

The retention policy excerpt ends part-way through section 4.1. It does not provide a complete retention schedule or complete deletion procedure. This memorandum does not infer or supply the missing wording.

The preliminary assessment reports that public certification material listed ISO/IEC 27001, SOC 2 Type II, ISO/IEC 30107-3:2023 Level 2, and ISO/IEC 30107-1:2016. The underlying certificates, report periods, scope, exceptions, and biometric presentation-attack-detection report have not been independently validated for this memorandum.

## 3. DPA extract — observations for counsel

### 3.1 Section 2.1 — “Affiliate”

The supplied definition extends beyond conventional corporate control relationships. It also includes an entity or individual contractually engaged to support shared commercial, operational, or technological objectives relevant to the agreement.

**Question for counsel and provider:** Does this definition permit personal data to be made available to a broad set of contracted parties without each party being identified as a subprocessor or recipient under a separate schedule? Require a complete recipient/affiliate register, the purpose and access of each recipient, its location, and applicable contractual flow-down obligations.

### 3.2 Section 2.2 — “Applicable Law”

The definition broadly refers to applicable governmental or administrative laws, regulations, rules, orders, and similar requirements.

This definition alone does not determine which laws apply to each processing activity, establish the parties' respective roles, or specify the legal basis or transfer mechanism for a particular data flow.

### 3.3 Section 2.3 — “Applicable Data Protection Laws”

The supplied definition names, among others:

- GDPR;
- Ghana Data Protection Act 2012 (Act 843);
- Kenya Data Protection Act 2019;
- Nigeria Data Protection Act 2023; and
- South Africa Protection of Personal Information Act 2013 (POPIA).

It also refers to amendments, updates, and re-enactments. The retention policy excerpt separately names Uganda's Data Protection and Privacy Act 2019.

A list of laws is not, by itself, a jurisdictional analysis. Counsel should determine applicability by data subject, customer, processing purpose, establishment, location, and transfer route. The documents supplied do not establish the parties' role allocation, lawful bases, or transfer mechanisms.

### 3.4 Section 2.4 — “Business Purposes”

The supplied definition includes Smile ID services and internal operational purposes, including identity verification, cybersecurity threats, identity fraud detection and monitoring, research and development related to the Services, ancillary activities reasonably necessary/proportionate or compatible with the collection context, or activities otherwise permitted by law.

The breadth of the definition requires clarification, particularly for:

- research and development, including any AI/ML development or model training;
- analytics and service improvement;
- fraud-network intelligence, cross-customer matching, or shared fraud databases;
- derived, inferred, or pseudonymised data;
- retention of data used for fraud prevention after a customer relationship ends; and
- customer or data-subject choices, restrictions, and opt-outs where applicable.

The supplied wording does not establish that any particular model-training or cross-customer use occurs. These are questions to resolve, not findings of actual use.

## 4. Retention policy extract — observations

The supplied excerpt states that the policy concerns retention and secure disposal practices for identity verification, identity-fraud detection, KYC, and AML. It identifies processing involving identity verification/authentication, KYC/AML, fraud detection, SDK/API integrations, and biometric services, and data originating from individuals, business clients, and third-party data providers.

For South African data subjects, the excerpt says Smile ID acts as the “Responsible Party” under POPIA and that its designated Information Officer is accountable for retention decisions.

Section 4.1 begins with a general principle that personal data is retained only as long as necessary for the collection purpose or as required/permitted by law. The supplied text then truncates mid-sentence after referring to POPIA sections 13–14.

**Not supplied:** category-specific periods, retention triggers, deletion timelines, backup expiry, deletion propagation to subprocessors, restoration handling, fraud/legal-hold exceptions, or the method and evidence of secure disposal.

Counsel should not treat the general principle as a substitute for a documented schedule covering each data category and processing purpose.

## 5. Metadusk Identity architectural requirements

The intended integration boundary is:

- Customer applications integrate with Metadusk Identity; Smile ID remains an invisible backend provider and is not exposed as the customer's direct integration surface.
- Provider-specific credentials, endpoints, partner identifiers, and integration details remain server-side.
- Metadusk Identity returns a normalized, scoped verification result to the customer-controlled authority.
- Customer-installed MTS runtime remains headless, stateless, and database-free. It must not persist MTS identity records, credentials, sessions, MFA state, evidence, verification results, idempotency records, audit records, or transaction payloads. Processing is transient and the normalized result is returned to the customer-owned authority.
- First-party Digital Identity Infrastructure (DII) persistence is a separate capability and must not be conflated with customer-installed MTS runtime persistence.

These architectural constraints do not establish that Smile ID deletes its own copies, eliminate the need for lawful processing, or transfer all compliance responsibility to the provider. The provider contract and actual data flows must be reviewed independently.

## 6. Preliminary risk and evidence-gap register

| Topic | Preliminary level | Basis and required resolution |
|---|---|---|
| Retention and deletion schedule | **Critical** | The supplied policy excerpt is incomplete and contains no category-level periods. Obtain a complete schedule for identity images, selfie/biometric data, identifiers, outputs, fraud records, logs, backups, and onward copies. |
| Business purposes and R&D | **High** | Section 2.4 includes R&D and broad ancillary/compatible purposes. Clarify exact data uses, purposes, legal bases, controls, retention, and customer choices. |
| Affiliates and subprocessors | **High** | Section 2.1 uses a broad affiliate definition. Obtain recipient register, locations, access, functions, onward recipients, and flow-down terms. |
| International transfers | **High** | The preliminary assessment reports international processing, including the US and other countries, but the complete data-flow map and transfer safeguards were not verified. |
| Controller/processor roles | **High** | The supplied extracts do not provide a complete role matrix by purpose and jurisdiction. Reconcile Smile ID's South African “Responsible Party” statement with the actual service and customer roles. |
| Security assurance | **High** | Certification/report listings were reported in the assessment, but underlying evidence, scope, validity, exceptions, and test results were not validated. |
| Contractual protections | **High** | The operative DPA clauses were not supplied. Review breach, audit, assistance, security, confidentiality, liability, indemnity, termination, and deletion provisions. |

These levels describe the importance of unresolved evidence gaps for the MTS legal gate. They are not findings that Smile ID has breached a law or failed a control.

## 7. Questions and evidence requests for Smile ID

Request written answers and current supporting documents for the following:

1. **Contract set:** Provide the complete DPA, all schedules and incorporated terms, the contracting Smile ID legal entity, the applicable version, and confirmation that the terms govern the MTS account and intended services.
2. **Business purposes:** Explain every use of customer and data-subject information for R&D, AI/ML, model training, analytics, fraud monitoring, fraud-network intelligence, cross-customer matching, and service improvement. Identify data categories, purpose, legal basis, recipients, retention, controls, and customer restriction/opt-out mechanisms.
3. **Recipients:** Provide a complete affiliate, subprocessor, and other-recipient register, with legal entity, function, country, data categories, access, onward recipients, contractual protections, change notification, and objection process.
4. **Data flows and transfers:** Provide a country-by-country map for primary processing, backups, disaster recovery, support access, and onward transfers, together with the transfer mechanism and supplementary safeguards relied upon.
5. **Retention:** Provide a category- and purpose-specific schedule covering identity-document images, selfie images, biometric templates/geometry, identity numbers, verification outputs, fraud records, logs, backups, and subprocessor copies. State retention triggers, periods, exceptions, and disposal methods.
6. **Deletion:** Explain how customer deletion and data-subject requests propagate to affiliates and subprocessors; backup expiry and restoration handling; written deletion confirmation; and any fraud or legal holds, including their review and expiry.
7. **Roles and jurisdiction:** Provide a processing-role matrix by purpose and jurisdiction, including the basis for the South African Responsible Party statement and the roles of the customer and Smile ID in each processing activity.
8. **Contract protections:** Provide the operative provisions for security, confidentiality, incident/breach notification deadlines, audit and assurance, regulatory/data-subject assistance, liability, indemnity, termination, data return, and deletion.
9. **Assurance evidence:** Provide current ISO certificates, SOC 2 Type II report, biometric PAD report, penetration-test executive summary, incident-management evidence, and disaster-recovery evidence, including scope, period, exceptions, and remediation status.
10. **Data minimisation:** Confirm the minimum fields and artifacts required for each verification product, whether raw documents or biometric templates can be avoided or promptly discarded, and the exact result fields returned to MTS.

## 8. Instructions and scope for external counsel

Counsel is asked to:

- review the actual account-applicable contract and complete policy versions, not only the extracts summarized here;
- determine applicable laws and controller/processor or equivalent roles for each relevant processing purpose and jurisdiction;
- assess whether the business-purpose and affiliate definitions are sufficiently bounded and transparent;
- identify required lawful bases, notices, consent/authorization mechanisms, transfer mechanisms, and data-subject-rights processes;
- review retention, deletion, fraud-prevention exceptions, and onward-recipient obligations;
- assess the security, incident, audit, liability, indemnity, and termination provisions;
- identify amendments, schedules, representations, or evidence needed before any provider activation; and
- provide a written legal conclusion, conditions precedent, and residual-risk statement for the MTS-HQ-128 gate.

## 9. Gate recommendation and release restrictions

**MTS-HQ-128 — OPEN: external legal review initiated; NOT APPROVED.**

This memorandum authorizes only the preparation and conduct of external review. It does not authorize:

- production activation of Smile ID;
- live provider jobs or live verification routes;
- country activation;
- production release or deployment;
- changes to the approved MTS stateless/database-free runtime boundary; or
- closure of MTS-HQ-128.

The gate should be considered for closure only after:

1. the complete, account-applicable provider terms and policy documents have been obtained and reviewed;
2. material purpose, recipient, transfer, retention, deletion, role-allocation, and contractual issues have been resolved or explicitly accepted by the authorized decision-maker on counsel's advice;
3. external counsel has provided a dated written legal assessment and conditions/limitations;
4. required provider evidence has been independently checked to the extent required by the review; and
5. the project owner has separately approved the next release decision.

Other MTS launch gates remain independent and open until their own evidence and approvals are complete.

## 10. Source inventory and disclaimer

This memorandum is based on the materials listed in section 2 and the preliminary assessment dated 4 December 2026. The DPA and retention policy were supplied only as partial extracts. Public trust-centre material and underlying assurance reports were not independently validated for this memorandum.

This document is prepared to organize evidence and questions for qualified external counsel. It is not a legal opinion, compliance certification, security audit, or representation about Smile ID's actual internal practices. Any statement about practices not evidenced by the supplied materials is framed as a question or an item requiring verification.

---
**Document control:** Metadusk Identity / MTS-HQ-128 / Interim legal-review working paper / Version 0.1 / 4 December 2026
\n\n## 8. Approval status update — 2026-12-04\n\nThe Metadusk Identity project owner confirmed in the project conversation on 2026-12-04 that MTS/Smile ID approval has been granted. The previous status in this memorandum is superseded for the approval decision. The documentary approval package and its exact country/product scope should be attached to the release record for audit traceability. The technical, data-flow, retention, transfer, security and operational controls described in this memorandum remain relevant; approval must not be interpreted as evidence that an unreviewed route, product or country is enabled.\n