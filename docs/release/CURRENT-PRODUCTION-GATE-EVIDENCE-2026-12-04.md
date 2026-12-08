# Metadusk Identity — Current Production Gate Evidence

**Evidence checked:** 2026-12-05  
**Repository:** `Iamgetty/metadusk-identity`  
**Merged implementation:** PR [#80](https://github.com/Iamgetty/metadusk-identity/pull/80)  
**Merge commit:** `cd2b630dbeded47bcb0a4bbeddabc258fd3273de`  
**Post-merge CI:** [Verification platform CI run #3258](https://github.com/Iamgetty/metadusk-identity/actions/runs/47318263621) — completed successfully  
**Release state:** merged and CI-green; production entry criteria remain unqualified

## 1. What is confirmed

- PR #80 is closed and merged into `main`.
- The post-merge Verification platform CI run completed with conclusion `success`.
- The existing public Cloudflare gateway and non-production DII/MTS VPC connectivity were previously smoke-tested successfully.
- MTS verification runtime remains deliberately disabled. The MTS API health endpoint being ready does not mean real verification jobs are enabled.
- The owner has confirmed approval decisions for retention, independent review, provider/MTS scope and production release. These approvals do not replace evidence of deployed controls, external reviewer artifacts or production acceptance tests.

## 2. AWS account and region actually inspected

Read-only inspection was performed in AWS account `661406600284`, region `eu-north-1`. The identity used was an assumed `AccountFullAccessRole`. No AWS resources were created, changed or deleted during this inspection.

| Control area | Observed state | Qualification result |
|---|---|---|
| RDS | One PostgreSQL DB instance: `trademate-db`, database `trademate`, tags identify Project=TradeMate and Environment=Staging | Not a Metadusk DII production database; do not reuse |
| S3 | `ListBuckets` returned zero buckets | No account bucket available for Metadusk backup evidence |
| AWS Backup | `ListBackupPlans` returned zero plans | No backup plan available for qualification |
| KMS | Five keys listed; aliases include `alias/TradeMate-db` and AWS-managed aliases; no Metadusk-specific production key alias observed | No qualified DII production key |
| Email (Resend) | DII uses a Cloudflare Worker relay to `https://api.resend.com/emails`; the relay's documented sender/recipient are the Resend test identities `onboarding@resend.dev` and `delivered@resend.dev` | Resend is the selected provider; production sender-domain verification, unrestricted approved recipient policy, production secret configuration and end-to-end delivery are not yet evidenced. AWS SES inventory is not a DII email gate |
| CloudWatch | Zero metric, composite or log alarms | No production alarm qualification |

These findings are scoped to the connected AWS account and `eu-north-1`. They are not proof that no resources exist in another AWS account or region. Some cross-region API discovery calls were denied by an AWS Organizations service control policy; the region-specific calls above succeeded.

## 3. Independent security review evidence

The repository contains an owner-approved independent-review packet and records the owner's confirmation that review approval was granted. The packet is not itself an independent auditor's report.

The following external artifacts were not located in the repository during this check:
- Signed independent reviewer report with reviewer identity, scope and date.
- Findings register and severity decisions.
- Remediation evidence and independent retest results.
- Residual-risk acceptance signed by the designated reviewer/owner.

Do not generate or label synthetic content as an independent review. MTS-HQ-070 and MTS-HQ-127 remain open until the genuine external artifacts are attached and the required technical tests are linked.

## 4. Remaining production entry criteria

### DII key management
- Establish the intended Metadusk production AWS account and region.
- Create a dedicated customer-managed KMS key under the approved key policy and service role; do not use TradeMate keys or a shared project key.
- Configure key rotation, CloudTrail audit, least-privilege encrypt/decrypt grants and tested key-access denial.
- Store application secrets separately in Secrets Manager/SSM SecureString, with KMS-backed encryption and rotation procedures.
- Verify DII signing, MFA/TOTP and data-encryption key usage against the production key policy without exposing secret material.

### Email delivery — Resend (selected provider)
- The repository's DII relay uses Resend through the Cloudflare Worker `metadusk-dii-email-relay`; the Resend API key belongs only in the Worker secret `RESEND_API_KEY`, never in DII host environment variables or Git.
- The checked-in relay is deliberately test-only: sender `Metadusk Identity <onboarding@resend.dev>` and sole recipient `delivered@resend.dev`. Do not widen this policy or send real-user messages as part of generic release preparation.
- Before production delivery, verify the authorized Metadusk sending domain in Resend, publish and verify the provider-required DKIM/SPF records, configure DMARC, approve the exact From address and recipient policy, and record domain verification evidence.
- Provision a restricted Resend Sending-access API key as a Cloudflare Worker secret; verify Worker JWKS/assertion checks and Resend provider readiness without exposing the key.
- Complete an explicitly approved synthetic end-to-end delivery test, confirm the Resend message ID and delivery result, and test account verification, password reset and security notifications.
- Define bounce/complaint handling and webhook signature/retention controls before enabling event ingestion. Do not add webhook persistence to stateless MTS.
- Do not treat Mailpit staging delivery, the Resend `/health/provider` configuration check, or the Resend test sender as production email qualification.
- AWS SES is not the selected DII email provider and must not be provisioned as a replacement.

### Backup and recovery
- Establish a Metadusk-owned production DII database first.
- Define RPO/RTO, backup retention, encryption, cross-account or otherwise isolated backup access, and deletion/retention alignment.
- Configure automated database backups/PITR and encrypted snapshots; protect backup administration from the application role.
- Execute a restore into an isolated environment, validate schema/migrations, RLS, representative integrity checks and application startup, and record measured RPO/RTO.
- Configure alarms for backup failures, storage thresholds, database availability and restore-test age.
- Do not use the TradeMate database or its KMS key as a Metadusk backup target.

### MTS independent review and runtime activation
- Attach the genuine independent review report, findings, remediation/retest and residual-risk record.
- Close MTS-HQ-038/039/040 operator access, retention and negative-access evidence.
- Close MTS-HQ-070/127 with reviewer-signed parser/runtime evidence.
- Attach signed provider terms, DPA and approved product/country data-flow scope.
- Keep customer-installed MTS stateless and database-free; do not add persistence to make verification jobs work.
- Keep production provider credentials, real verification jobs and country activation disabled until all technical and documentary gates pass.

## 5. Actions deliberately not taken

- No TradeMate RDS database, KMS key, IAM role or other resource was repurposed.
- No paid AWS resources were created.
- No production key or provider secret was generated.
- No Resend sending domain, Worker secret, sender policy or DNS record was changed.
- No backup plan was created against an unrelated database.
- No independent audit report or findings were fabricated.
- No MTS persistence was introduced and no live verification route was enabled.
- No production deployment was claimed or attempted.

## 6. Release decision

**Current decision: NOT PRODUCTION-QUALIFIED.**

The implementation is merged and CI-green. The currently connected AWS account/region does not expose the Metadusk production DII resources needed to qualify keys or recovery. Email qualification is tracked against Resend and Cloudflare, not AWS SES. Independent review approval is owner-confirmed, but the signed external report and finding/remediation evidence are not attached. Production deployment and live MTS verification must remain gated until these conditions are closed with evidence tied to the exact release artifact.
