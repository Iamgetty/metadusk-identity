# Metadusk Identity — Current Launch Evidence (2026-12-06)

**Snapshot:** 2026-12-06, 09:13 CET  
**Repository:** `Iamgetty/metadusk-identity`  
**Current main:** `3ad564d4e7ce71e34fd4963863606c2dca9fbd8a`

## Executive disposition

**Not production-ready. Production deployment and verification activation remain disabled.**

The 6–7 December launch target remains the project objective, but the evidence below does not support declaring a production launch. The current release is owner-authorized but technically gated. No production runtime, customer traffic, Smile ID production route, or production verification was activated in this work.

## Repository and release-candidate status

- PR [#128](https://github.com/Iamgetty/metadusk-identity/pull/128), “Move AWS workload OIDC to shared Metadusk hostname,” was approved by `deukleinz` on its exact head `2bbbbaab02d8b3efe61e361b5244ae8017e6dd2e`, passed all required PR checks, and was squash-merged on 2026-12-06.
- Merge commit: `3ad564d4e7ce71e34fd4963863606c2dca9fbd8a`.
- PR #126 was closed as superseded by #128. Its issuer correction was consolidated into the reviewed shared-host change.
- The PR #128 head had all 12 required checks green, including service tests/typecheck, Identity Core tests, SDK and CLI checks, container/Compose validation, parser seccomp checks on x86_64 and aarch64, MTS isolated-image qualification, SBOM/secret/dependency checks, and the production-release-gate check.
- Main push workflow run [47626729521](https://github.com/Iamgetty/metadusk-identity/actions/runs/47626729521) started against the merge commit. At this snapshot it was still in progress; completed jobs observed were successful, while service tests, aarch64 parser qualification and MTS image qualification were still running. Do not describe the post-merge main workflow as green until its final conclusion is successful.
- Main CI success and a green production-release-gate job do not establish production readiness or replace independent review, legal/provider evidence, or operational acceptance.

## Shared Cloudflare hostname and OIDC path

The DII and MTS application services share the existing Worker hostname:

`https://metadusk-identity.metadusk.workers.dev`

- DII is routed at the root.
- MTS is routed under `/mts/`.
- PR #128 changes the DII AWS workload OIDC issuer to `https://metadusk-identity.metadusk.workers.dev/aws-email-oidc` and the token endpoint to `/aws-email-oidc/token`.
- The code requires the exact shared Metadusk issuer and rejects alternate hosts. It also removes the hardcoded TradeMate issuer from the DII email relay source.
- PR #128 is a code/template change only. It did **not** create or migrate a Cloudflare Access application, change a tunnel, deploy the relay Worker, change DNS, alter Worker routing, or update runtime secrets/configuration.
- Cloudflare Access still needs a reviewed application/policy protecting only `metadusk-identity.metadusk.workers.dev/aws-email-oidc/token`. DII root/JWKS and MTS `/mts/` must remain outside that token-path Access policy.
- Keep the existing tunnel hostnames and Access application until the shared-host JWKS, Access-denial case and authorized service-token token request have been verified end-to-end.
- No public HTTP smoke result for the shared Worker is claimed in this snapshot.

## AWS production inventory and boundaries

Inspection scope previously established for this release is Metadusk-owned resources in AWS account `661406600284`, region `eu-north-1`. TradeMate resources are excluded and must not be reused.

- A dedicated MTS production VPC foundation exists, but no MTS production compute is provisioned.
- The only identified MTS EC2 host is non-production. It is not a production substitute.
- Production IPv4 egress/network delivery for the proposed MTS production workload is not established.
- No DII production PostgreSQL database was identified in the inspected region. DII production database, signing-key custody, MFA encryption-key custody, backup/restore and recovery evidence remain outstanding.
- No Metadusk production KMS alias, backup plan or CloudWatch alarm was identified in the inspected region.
- **MTS remains stateless and database-free.** Do not provision an MTS database, durable queue, evidence store, result cache or customer identity store.
- No production infrastructure, IAM role, secret, key, paid resource, Cloudflare Access application or runtime was created or modified by the PR #128 merge.

## MTS operator access and host qualification

- The fixed `MTS-ReadOnly-Qualification-Document` is deployed in `eu-north-1`, version 1, Active.
- It has not been executed on the host through the broad `AccountFullAccessRole` / `AdministratorAccess` principal. Do not use that principal for host commands.
- The restricted named operator role, exact trust policy, permissions boundary, connector identity switch and real negative-access tests remain unimplemented.
- SSM command-output/status read actions require wildcard resource scope in the proposed policy; the account also contains TradeMate staging resources in another VPC. VPC separation does not isolate SSM command-output permissions.
- The current proposal recommends evaluating a dedicated MTS AWS account before granting human command-output access. Account creation requires organization-admin review and separate architecture/cost approval.
- No further SSM host command should be run until the restricted operator boundary and output/session retention controls are approved and tested.
- The non-production host's public IPv4/Internet Gateway path and outbound rules require review before any production design is accepted.

## Smile ID and verification runtime

- Smile ID remains the selected provider. Do not substitute another provider.
- Sandbox adapter code and synthetic contract tests exist. They do not prove production entitlement or a live provider integration.
- A previous production authentication attempt returned HTTP 403; the cause and production access entitlement remain unresolved.
- Exact partner-confirmed job/image/type mappings and entitlement evidence required for the async path are not recorded in the repository/provider evidence available for this snapshot.
- Basic KYC and async provider routes remain disabled for production. Do not submit real verification jobs or enable country/product routes.
- Partner approval for Nigeria, Kenya, South Africa, Ghana, Egypt, Uganda, Rwanda and Senegal was previously confirmed by the owner, but this does not replace exact API type mappings, job/image identifiers, provider entitlement evidence or signed processing scope.
- The production verification endpoint must retain its fail-closed HTTP 503 no-persistence gate until all technical and approval gates are satisfied.

## Outstanding launch gates

1. Complete the exact-merge-SHA main CI run successfully and retain its evidence.
2. Complete the Cloudflare Access token-path migration and end-to-end JWKS, denial and authorized service-token tests, under separately approved scope.
3. Approve and implement the DII production database, signing-key custody, MFA key custody, backup/restore, recovery and monitoring architecture.
4. Approve and implement the MTS production host/network/runtime topology, including restricted operator access, parser host isolation, egress, telemetry and recovery evidence. No MTS database.
5. Resolve Smile ID production 403/entitlements and record exact provider API job/type/image mappings. Keep provider activation disabled until then.
6. Complete independent security assessment and retesting; close Critical/High findings and record authorized acceptance of residual risk.
7. Complete privacy/legal review, DPAs/subprocessor evidence, jurisdiction/data-flow/retention decisions and customer/controller approvals for the exact processing scope.
8. Complete exact-artifact pre-production qualification, operational ownership/on-call, SLOs, incident response, rollback and separate deployment/route-activation approvals.

## Explicit non-actions and project separation

- No Render checks or resources were used.
- No TradeMate infrastructure, domains, databases, secrets, credentials or hosts were used for Metadusk.
- No AppDeploy resources were used.
- No SES setup was proposed; Resend remains the selected email relay provider, but the current relay configuration is test-only and is not production email delivery.
- No production deployment, provider activation, customer traffic, real identity processing, Cloudflare infrastructure mutation, AWS infrastructure mutation or paid resource creation occurred in this work.

**Decision:** continue code and evidence close-out, but do not represent Metadusk Identity or MTS as production-launched until the outstanding gates are independently evidenced and accepted.


## Fresh Cloudflare and AWS read-only checks — 2026-12-06

A new control-plane inspection was performed after PR #128 merged. It was read-only and scoped to the Metadusk-owned resources; TradeMate resources were identified only to exclude them from the Metadusk inventory.

### Cloudflare

- The `metadusk-identity` Worker is present in the Metadusk account.
- The `metadusk-identity-vpc` tunnel reports **healthy**, with four active edge connections.
- Its current ingress configuration remains on the old `dii-aws-oidc.trademate.cfd` and `dii-aws-oidc-token.trademate.cfd` hosts for the AWS workload OIDC metadata/JWKS and token paths. The token ingress still has its Access origin-request integration.
- The only Metadusk DII workload-token Access application returned by the account inventory still targets `dii-aws-oidc-token.trademate.cfd/aws-email-oidc/token`. No Access application for the shared Worker token path was found.
- This confirms the code migration in PR #128 is not yet matched by the required Cloudflare Access/tunnel configuration migration. Do not remove the old route or Access application before end-to-end verification.
- The account inventory also contains separate TradeMate Workers/tunnel resources. They are not part of this project and were not changed or used.

### AWS

A fresh read-only API inventory confirmed the connected AWS identity is account `661406600284` in `eu-north-1`.

- The only identified Metadusk EC2 instance is `metadusk-mts-nonprod`, running in the non-production VPC with a public IPv4 address. No Metadusk production EC2 instance was found.
- The `metadusk-mts-production-vpc` exists, but it has no identified production compute attached.
- No Metadusk-named RDS instance or KMS alias was returned.
- AWS Backup returned zero backup plans in the inspected region.
- CloudWatch returned no Metadusk-named metric/composite alarms.
- The API calls succeeded. These are regional inventory findings, not a global account-wide attestation.

No host command, IAM mutation, network mutation, database/key creation, backup-plan creation, alarm creation, paid resource or production change was performed during these checks.


## DII authority profile and documentation alignment

The agreed product architecture is that Metadusk Identity is Metadusk's **first-party identity authority**. The repository also contains a distinct customer-delegated integration profile for customers that retain their own identity authority; it is an alternative integration mode, not a replacement for Metadusk's first-party role.

A documentation drift was found: the launch roadmap described the delegated model as the sole baseline and said not to introduce first-party authentication, while `identity-metadusk.env.example` explicitly configures `IDENTITY_AUTHORITY=metadusk` and `IDENTITY_PERSISTENCE=postgres`, and `postgres-persistence.mjs` implements PostgreSQL-backed identity/session persistence.

PR [#135](https://github.com/Iamgetty/metadusk-identity/pull/135) proposes a documentation-only correction:
- First-party Metadusk authority requires qualified PostgreSQL persistence, database roles/RLS where applicable, migration/drift controls, signing/MFA key custody, backup/restore, recovery and monitoring.
- Customer-delegated deployments retain customer-owned identity and metadata persistence.
- The selected profile must be explicit in environment templates, runtime guards, data-flow records and release evidence.

No production database, key, IAM role, infrastructure or runtime has been created. The first-party DII production persistence and key-custody controls remain unqualified and are still launch blockers.


### MTS production VPC detail

A second read-only inspection of `metadusk-mts-production-vpc` found:

- Two private subnets across `eu-north-1a` and `eu-north-1b`, both with public-IP assignment disabled.
- Both subnet route tables have only the local routes plus IPv6 `::/0` through the egress-only Internet Gateway. There is no IPv4 default route, Internet Gateway attachment, NAT Gateway or VPC endpoint.
- The dedicated `metadusk-mts-production-deny-by-default` security group has no ingress and allows only Cloudflare Tunnel TCP/UDP port 7844 to the listed Cloudflare IPv6 ranges.
- The VPC's default security group is also present and permits all egress plus self-referencing ingress. A future production workload must be attached only to the reviewed dedicated security group; do not attach the default group. Verify effective security-group membership before any deployment.
- This topology does not yet prove that the MTS host can reach all required artifact, update, monitoring and Smile ID endpoints. IPv4-only destinations and artifact delivery remain unresolved; no egress broadening is authorized by this observation.

No routes, security groups, endpoints, subnets or compute were changed.


## Parallel implementation work opened after the infrastructure review

The following application-level changes were opened against the same reviewed `main` baseline. They remain subject to branch protection and independent approval; none is merged or deployed at this snapshot.

- [PR #136 — shared-host Access assertion forwarding test](https://github.com/Iamgetty/metadusk-identity/pull/136): verifies the Worker routes `/aws-email-oidc/token` to DII and preserves `Cf-Access-Jwt-Assertion`. All 14 required checks passed on head `844af209a71996fa7006465c472dd962b219c083`.
- [PR #137 — MTS database-free runtime guard](https://github.com/Iamgetty/metadusk-identity/pull/137): adds a test-command gate checking direct/transitive package dependencies and runtime imports for database drivers, ORMs and database clients. All 24 required checks passed on head `6f9fdf7c1044d29e122886c6520a2ea10af6d797`.
- [PR #138 — cryptographic Cloudflare Access JWT verification](https://github.com/Iamgetty/metadusk-identity/pull/138): closes a source-level authentication gap. The previous DII workload token validator decoded Access JWT claims and checked issuer/audience/expiry but did not verify the RS256 signature. The PR adds verification against the fixed Cloudflare Access signing-key endpoint, bounded key caching/rotation refresh, fail-closed 503 handling when keys are unavailable, an awaited HTTP handler and a real JWKS readiness check. All 26 required checks passed on earlier head `5d6fa323f2f2e2201bd02673df4f2f2e2201bd02673df4`? No. The current head `4b15107767156af674c57aca5f27d5b42e7225a9` adds documentation and a signing-key rotation regression test; its latest CI is still running. This is not merged; the live Access app/audience and end-to-end configuration still require verification.
- [PR #139 — read-only production migration verification](https://github.com/Iamgetty/metadusk-identity/pull/139): requires production DII to use first-party PostgreSQL, prohibits automatic production migrations, and verifies all migration versions/checksums without applying SQL. Exact-head CI is still running on `47644cebe1e33837e82226fdc987a457af41a1a0`.

These PRs are code/test changes only. They do not create AWS resources, configure Cloudflare Access, alter IAM, change secrets, activate Smile ID, or enable production runtime.
