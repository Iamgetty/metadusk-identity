# MTS production deployment proposal

Status: **proposal only — not approved for provisioning or traffic**

This document defines the deployment shape for a dedicated Metadusk Trust Services (MTS) production-host candidate. The zero-hourly-cost production VPC foundation has now been created in `eu-north-1`; it has isolated subnets, an egress-only IPv6 gateway and narrowly scoped Cloudflare Tunnel egress rules. It has no compute, no public IPv4, no inbound rules, no NAT gateway and no VPC endpoints. This does not yet provide a running production service. Remaining inputs include approved compute cost, AMI, image registry, dedicated Cloudflare hostname/tunnel, SSM access path, provider destinations and operational budget.

## 1. Current verified baseline

The following are observations from the current repository and read-only account inspection, not deployment approvals:

- AWS account: `661406600284`; inspected region: `eu-north-1` (Stockholm).
- A Smile ID production secret exists at `metadusk/production/verification/smile-id`. Its value has not been read.
- The currently identified MTS EC2 host is tagged `Environment=non-production`; it is not a production candidate.
- The existing non-production MTS instance profile is scoped to the Smile ID sandbox secret. It must not be reused or expanded for production.
- The inspected Stockholm account inventory did not identify a production MTS host, load balancer, ECS cluster, Lambda function, launch template, Auto Scaling group or CloudFormation stack. This is a regional finding only; it is not a statement about regions that could not be inspected.
- The inspected Cloudflare tunnel currently has DII ingress entries but no MTS verification hostname/route.
- A separate MTS production VPC foundation now exists in `eu-north-1` as recorded in section 10. It is not connected to a workload yet.
- MTS is designed to be stateless and must not gain a database, durable queue, evidence store, result cache or customer identity store as part of this deployment.

## 2. Proposed target topology

Use one dedicated EC2 host in a customer-approved private subnet, with no public IPv4 address and no inbound security-group rules.

1. **MTS API container**
   - Built from the reviewed MTS production image produced by the repository's CI pipeline.
   - Non-root UID, read-only root filesystem, dropped Linux capabilities, no-new-privileges, bounded CPU/memory/PIDs/file descriptors, no core dumps, and only explicitly approved writable tmpfs mounts.
   - No direct public ingress. The API listens only on the private container network/interface required by the local Cloudflare connector.
   - Keep the existing production fail-closed behavior: verification POST remains HTTP 503 with `verification_disabled_by_no_persistence_policy` until a separate release decision explicitly resolves the policy gate.

2. **Cloudflare Tunnel connector**
   - Runs on the same dedicated host or on a separately approved connector host.
   - Establishes outbound-only tunnel connectivity; no inbound public listener or public EC2 address is required.
   - A dedicated MTS hostname and tunnel ingress mapping must be approved and tested. Do not assume the currently inspected DII tunnel is production-ready for MTS or reuse its token without a separate review.
   - Route only the intended MTS API origin. Keep the origin unreachable except through the connector and local health/operations paths.

3. **Isolated evidence parser**
   - Remains a separate disposable parser process/container with no network, no provider credentials, no durable writable storage and bounded IPC.
   - Preserve the parser socket ownership/mode checks and host-level systemd/cgroup restrictions already defined by the runtime qualification work.
   - Do not treat passing CI container isolation tests as proof of host-level isolation.

4. **AWS Systems Manager**
   - Use SSM Session Manager for operator access; do not add SSH ingress or a long-lived EC2 key pair.
   - Install and qualify the SSM agent and host logging/telemetry policy.
   - Use a dedicated production instance profile. Grant only the minimum actions required for SSM, the exact production Smile ID secret ARN when explicitly approved, and the exact KMS key if a customer-managed key is used.
   - Do not attach the non-production MTS role or grant wildcard Secrets Manager access.

5. **Provider egress**
   - Permit outbound HTTPS only to the approved Cloudflare tunnel endpoints, AWS control-plane endpoints needed by SSM/Secrets Manager/image retrieval, and Smile ID production endpoints documented by the partner.
   - Security groups cannot express reliable FQDN allowlists. Enforce destination policy using an approved egress proxy/firewall or other reviewed network control; do not claim that a broad security-group egress rule is an FQDN restriction.
   - Do not send identity evidence or execute live provider jobs during host qualification.

## 3. Deployment boundary and release states

The host deployment and the verification activation are separate changes.

| State | Permitted behavior | Not permitted |
| --- | --- | --- |
| Host qualification | Boot the dedicated host, register with SSM, collect the fixed read-only qualification report, verify container hardening and tunnel connectivity to a non-sensitive health endpoint | Customer identity traffic, provider calls, evidence submission, country route activation |
| Production service staged | Run the reviewed MTS image with the production policy forced; health/metadata endpoints only where approved; verification POST continues returning the existing 503 | Enabling verification by environment variable, bypassing the no-persistence gate, activating Smile ID |
| Provider qualification | Only after separate approval: test approved provider configuration using partner-authorized synthetic fixtures and documented sandbox/production test procedure | Real customer identity checks or broad launch traffic |
| Production activation | Only after independent security, privacy, legal, provider and operational sign-offs plus explicit change approval | Implicit activation caused by deployment, secret presence, country catalogue entries or successful health checks |

The existence of a production Smile ID secret does not authorize its use. The host role must not receive access to that secret until the exact provider API identifiers, partner entitlements, legal terms, host controls and activation change are approved.

## 4. Inputs required before executable infrastructure code

These values must be confirmed from the actual AWS/Cloudflare configuration or approved by the infrastructure owner. Do not substitute guesses.

| Input | Required evidence |
| --- | --- |
| VPC ID and private subnet ID(s) | Created and verified; see section 10 |
| Availability target | Single-AZ acceptance or approved multi-AZ design |
| Instance architecture and size | Load/resource profile, parser resource limits, supported image architecture and cost approval |
| AMI | Supported OS image ID, patch baseline, architecture and hardening evidence |
| Outbound network path | IPv6 egress-only route and Cloudflare Tunnel-only SG egress are configured; provider/SSM/image-registry egress still needs an approved design |
| Image registry | Approved registry/repository, immutable digest and image provenance |
| Cloudflare tunnel | Dedicated tunnel identity, secret storage location, approved hostname and ingress mapping |
| MTS origin port/health route | Verified runtime configuration and health semantics |
| Production secret/KMS | Exact secret ARN, KMS key ARN, rotation owner and minimum IAM actions |
| Logging/telemetry | Approved sinks, redaction behavior, retention, access controls and no-sensitive-data evidence |
| Cost ceiling | Monthly budget including compute, EBS, NAT/egress, endpoints, logging and support |
| Operations | On-call owner, patching, backup/snapshot policy, incident response and rollback owner |

## 5. Host qualification acceptance criteria

Before any provider activation:

- A dedicated host is tagged and inventoried as production; it is not shared with TradeMate or non-production MTS.
- The host has no public IP, no inbound security-group rules and no SSH access path.
- SSM Session Manager access works for authorized operators, and no broad interactive role is attached to the application.
- The production instance profile is separate from non-production and can access only approved resources.
- The exact MTS image digest is verified; image scanning, SBOM and provenance are retained.
- The host-level systemd, container, cgroup, swap, core-dump, filesystem, logging and telemetry settings pass the read-only qualification document.
- The parser sidecar passes runtime tests for isolation, IPC ownership, restart behavior, resource exhaustion and timeout handling on the actual host.
- Cloudflare can reach only the intended health endpoint; the origin is not directly reachable from the internet.
- Logs, metrics, traces, crash reporting and support tooling are shown not to capture identity evidence, biometrics, identifiers, provider payloads, authorization headers or secret material.
- A rollback to the disabled verification policy is rehearsed and evidenced.

The SSM qualification document in this branch's companion work is a read-only evidence collector; it does not provision or harden the host.

## 6. Smile ID activation prerequisites

For each launch market — NG, KE, ZA, GH, EG, UG, RW and SN — retain partner-approved evidence for:

- exact API `id_type` identifiers and product/job types;
- enabled production entitlement for the Metadusk partner account;
- supported verification method and biometric/liveness scope;
- test procedure, callback behavior, rate limits and error semantics;
- data-processing, retention, subprocessor, residency and cross-border terms;
- country-specific field, image and usage restrictions.

Do not derive API `id_type` values from public display labels. The public supported-document catalogue is not partner-account activation evidence.

The current callback relay and async integration remain disabled. Customer-owned durable correlation, replay protection, idempotency and final decision records must be designed and tested before any asynchronous production route is enabled. MTS must not introduce durable customer identity state to solve this requirement.

## 7. Change sequence

1. Review and approve this topology and the cost/availability choices.
2. Verify the exact VPC, subnet, route, egress, AMI and image-registry inputs.
3. Submit a separate infrastructure-as-code PR with parameter validation, least-privilege IAM, security-group assertions and template tests.
4. Independently review and merge that PR only after exact-head CI passes.
5. Provision only after explicit approval of the exact resource plan and estimated recurring cost.
6. Run the fixed SSM qualification document and close every host-level evidence gap.
7. Qualify provider configuration using the approved partner evidence and test procedure.
8. Resolve the production no-persistence release policy through a separately reviewed design and change; do not silently remove the 503 gate.
9. Obtain security, privacy, legal, provider and operations sign-off.
10. Request explicit approval for the exact production activation, country routes and traffic scope.

## 8. Explicit non-goals

The VPC foundation recorded in section 10 has been created. This proposal does not provision compute, modify IAM, read secret values, create or update Cloudflare tunnels/DNS, change application runtime policy, activate Smile ID, enable customer callbacks, persist identity data, or send production verification traffic.


## 9. Read-only AWS network findings (eu-north-1)

A targeted EC2 inventory was completed after this proposal was opened. These facts materially narrow the deployment decision:

- The only identified MTS VPC is `vpc-07d8cf9f4f9a6ea1f`, CIDR `10.80.0.0/16`, tagged `Environment=non-production` and `CostLimit=USD-5-monthly`.
- Its only identified MTS subnet is `subnet-00cd6eedd1ae2dcbe` in `eu-north-1a`, tagged non-production, with `MapPublicIpOnLaunch=false`. Its associated route table `rtb-01a9f024579c3c363` nevertheless has a default route to Internet Gateway `igw-0a56dd0d4f55355d2`.
- The running MTS non-production instance `i-0ecdbd413082e2c08` is a `t3.small` in that subnet and currently has public IPv4 `13.60.48.144`. Its attached security group is `sg-0cd149c7d254fdb7f`.
- That attached MTS security group has no ingress rules. Its egress allows Cloudflare Tunnel TCP/UDP 7844 to the two configured Cloudflare IPv4 ranges, plus TCP 443 to `0.0.0.0/0` for SSM/maintenance. The latter is broad HTTPS egress, not an FQDN allowlist.
- The MTS VPC has no VPC endpoints in the inspected inventory. Its subnet uses the default network ACL, which permits all inbound and outbound IPv4 traffic.
- A separate, currently unattached security group `sg-073d2c835e311926a` in the same VPC allows TCP 22 from `0.0.0.0/0`. It is not attached to the identified running MTS instance, but it is an unsafe reusable configuration and must not be selected for production.
- The VPC has an attached Internet Gateway. No NAT gateway or production private-egress design was established by this targeted inspection.

**Decision:** do not promote or relabel this VPC, subnet, instance, security group or instance profile as production. Build a separately approved production network boundary, or obtain explicit architecture approval for a new isolated production VPC with private subnets and reviewed egress controls. The existing non-production subnet is not a private production subnet merely because automatic public-IP assignment is disabled.

The inventory also identified recent Amazon Linux 2023 x86_64 AMI candidates, but no AMI is selected here. An AMI must be pinned only after its kernel line, patch baseline, SSM agent, hardening and application compatibility are validated. Likewise, `t3.small` is a non-production observation, not a production sizing recommendation.

These findings are scoped to `eu-north-1`; they do not establish the state of regions unavailable to the inspection role.


## 10. Production VPC foundation — created and read-back verified

The following zero-hourly-cost network foundation was created in AWS account `661406600284`, region `eu-north-1`. It is separate from the existing non-production MTS VPC.

| Resource | ID / configuration |
| --- | --- |
| VPC | `vpc-001e54d388e980760`, `10.81.0.0/16` |
| IPv6 allocation | Amazon-provided `2a05:d016:f85:f600::/56` |
| Subnet A | `subnet-021937fc2abbf6746`, `10.81.0.0/20`, `2a05:d016:f85:f600::/64`, eu-north-1a |
| Subnet B | `subnet-0f36b688f2be08ad7`, `10.81.16.0/20`, `2a05:d016:f85:f601::/64`, eu-north-1b |
| Egress-only Internet Gateway | `eigw-002742bf971bb5d65` |
| Security group | `sg-08cb9539138a80869` |
| Route tables | `rtb-07ee6bef17666a3f1` and `rtb-01ef8bf5ed54953b0` |

Both subnet route tables have only the VPC-local routes plus IPv6 `::/0` through the egress-only Internet Gateway. There is no IPv4 default route. Public IPv4 auto-assignment and automatic IPv6 assignment are disabled. No Internet Gateway, NAT gateway, interface/gateway endpoint, EC2 instance, load balancer or public IPv4 address was created.

The security group has no ingress rules. Its only egress is TCP and UDP port 7844 to the two Cloudflare Tunnel IPv6 endpoint ranges `2606:4700:a0::/124` and `2606:4700:a8::/124`. It has no IPv4 egress and no port 443 egress. This is the documented Cloudflare Tunnel transport path; the endpoint ranges and ports are sourced from Cloudflare's [Tunnel firewall documentation](https://developers.cloudflare.com/tunnel/configuration/). Cloudflare documents TCP/UDP 7844 as required for Tunnel operation and port 443 as optional for update checks and Access JWT validation.

**Cost boundary:** the VPC, subnets, route tables, security group, Amazon-provided IPv6 allocation and egress-only Internet Gateway do not add hourly resource charges. Data transfer charges may apply if a workload sends traffic; this is not a guarantee of zero total AWS bill. No workload has been attached, so no traffic or data-transfer charge has been initiated by this setup.

**Remaining constraints:** the security group intentionally does not yet permit SSM, ECR/image pulls, Secrets Manager/KMS or Smile ID. Do not broaden egress to `0.0.0.0/0` or `::/0`. Before compute is launched, design a zero-recurring-cost-compatible and auditable SSM/image delivery path, confirm whether IPv6-only operation is supported by the selected AMI and all required AWS/provider endpoints, and obtain explicit approval for any unavoidable compute, storage, logging or data-transfer charges. No production host is running in this VPC yet.


## 11. IPv6-only control-plane and image-delivery qualification

A documentation review of current AWS service endpoint support establishes that several required services have IPv6-capable public endpoints:

- **Systems Manager:** AWS documents IPv6-only outbound endpoints as `ssm.${region}.api.aws`, `ssmmessages.${region}.api.aws` and `ec2messages.${region}.api.aws`. SSM Agent initiates these connections; no inbound instance rule is required. In eu-north-1, the required operational path must at minimum cover SSM and ssmmessages; ec2messages applicability depends on the agent/region behavior. See [AWS SSM VPC connectivity guidance](https://docs.aws.amazon.com/systems-manager/latest/userguide/setup-create-vpc.html) and [message API behavior](https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-setting-up-messageAPIs.html).
- **Private ECR image pulls:** AWS documents IPv6 dual-stack API endpoint `ecr.eu-north-1.api.aws` and OCI/Docker registry endpoint `<registry-id>.dkr-ecr.eu-north-1.on.aws`. AWS states that ECR access over IPv6 has no additional IPv6 access charge. See [ECR IPv6 request guidance](https://docs.aws.amazon.com/AmazonECR/latest/userguide/ecr-requests.html) and [regional endpoint list](https://docs.aws.amazon.com/general/latest/gr/ecr.html).
- **S3:** AWS documents dual-stack S3 endpoints for IPv6 requests, which may be relevant to agent updates or image/layer delivery dependencies. See [S3 IPv6 access](https://docs.aws.amazon.com/AmazonS3/latest/developerguide/ipv6-access.html).
- **Secrets Manager:** AWS documents dual-stack public endpoints supporting IPv4 and IPv6, including the regional endpoint naming pattern used by Secrets Manager. See [Secrets Manager access](https://docs.aws.amazon.com/secretsmanager/latest/userguide/asm_access.html).

**This is service capability evidence, not a tested host connectivity result.** No production host exists in this VPC, and no live endpoint reachability test has been run from its subnets.

### Security-group constraint and decision

The current production security group deliberately allows only Cloudflare Tunnel TCP/UDP 7844. The documented AWS service endpoints require HTTPS/TCP 443. Security groups accept IP/CIDR destinations, not hostname-based allowlists; adding broad `::/0` TCP 443 would defeat the current egress boundary. AWS endpoint IPv6 address sets can change, so hard-coding a few DNS answers is not an acceptable durable allowlist.

The following options are therefore **not approved or implemented**:

1. Broad IPv6 TCP 443 egress.
2. Paid interface VPC endpoints or NAT/network firewall resources, because they introduce recurring charges and conflict with the zero-recurring-cost constraint.
3. A host-based proxy as a presumed solution: it still needs a separately reviewed, enforceable network path and cannot be treated as a secure boundary merely because it applies hostname rules.
4. Adding AWS service CIDRs or DNS-resolved addresses to the security group without an update/rotation mechanism and explicit security review.

### Current qualification result

| Capability | Documentation status | Production VPC status |
| --- | --- | --- |
| Cloudflare Tunnel transport | IPv6 endpoint ranges and TCP/UDP 7844 documented | Narrow egress configured; no workload test |
| SSM Session Manager | IPv6-only service endpoints documented | Blocked by current SG egress policy; not tested |
| Private ECR pulls | IPv6 dual-stack API and OCI endpoints documented | Blocked by current SG egress policy; not tested |
| S3 dependencies | IPv6 dual-stack endpoints documented | Blocked by current SG egress policy; not tested |
| Secrets Manager | IPv6-capable dual-stack endpoint documented | Blocked by current SG egress policy; not tested |
| KMS | Exact production call path and IPv6 policy not qualified | Not allowed; not tested |
| Smile ID production API | Partner endpoint IPv6 capability not evidenced | Not allowed; not tested |

**Decision:** there is not yet a qualified zero-recurring-cost path for SSM administration, private image pulls and production secret retrieval that preserves the current deny-by-default egress boundary. Do not launch an EC2 host into this VPC on the assumption that IPv6 support alone solves network access. First obtain an approved design that provides narrowly enforceable HTTPS egress without broad CIDR access, or revise the budget constraint explicitly. Smile ID endpoint IPv6 support must be verified against partner documentation or a partner-approved endpoint test before it is included in any network policy.


## 12. Account-level AWS-managed prefix-list inspection

A read-only inspection of AWS-managed prefix lists in account `661406600284`, region `eu-north-1`, was completed after section 11. This narrows which service destinations can be referenced in security-group rules without maintaining raw IP ranges manually.

| AWS-managed prefix list | Address family | Account observation | Relevance |
| --- | --- | --- | --- |
| `com.amazonaws.eu-north-1.ipv6.s3` | IPv6 | Present; one entry: `2a05:d030:6000::/40` | Candidate for narrowly scoped S3 IPv6 egress |
| `com.amazonaws.eu-north-1.ipv6.ec2-instance-connect` | IPv6 | Present | EC2 Instance Connect service only; not a substitute for SSM Session Manager |
| `com.amazonaws.global.ipv6.cloudfront.origin-facing` | IPv6 | Present | CloudFront origin-facing traffic; not an SSM/ECR endpoint allowlist |
| `com.amazonaws.eu-north-1.secretsmanager-managed-external-secrets` | IPv4 | Present | External-secrets managed integration; not a general IPv6 Secrets Manager prefix list |

No AWS-managed IPv6 prefix list for SSM, ssmmessages, ec2messages, ECR API or ECR OCI registry was returned by the regional inventory. No matching IPv6 AWS-managed prefix list was identified for KMS. This does not mean the public dual-stack endpoints are unavailable; it means there is no matching AWS-managed IPv6 prefix-list object available in this account/region inventory to reference directly in the security group.

The IPv6 S3 prefix-list entry is AWS-managed and can be referenced by security-group rules. AWS also documents IPv6 support for S3 gateway endpoints in commercial regions. A gateway endpoint is a distinct option from a billed interface endpoint; AWS gateway endpoints have no hourly or data-processing charge, although ordinary S3 request/storage/transfer charges and applicable data transfer still need review. Sources: [AWS-managed prefix lists](https://docs.aws.amazon.com/vpc/latest/userguide/working-with-aws-managed-prefix-lists.html), [S3 gateway endpoint IPv6 announcement](https://aws.amazon.com/about-aws/whats-new/2025/11/ipv6-amazon-s3-gateway-interface-vpc-endpoints/), [gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html).

**Potential zero-hourly-cost improvement, not yet implemented:** an IPv6 S3 gateway endpoint associated with both production route tables, paired with the AWS-managed IPv6 S3 prefix list for TCP 443, may provide a narrow path for S3-hosted artifacts or ECR image layers. This does not solve ECR authentication/manifest access, SSM control channels, Secrets Manager or KMS. It is not a complete production bootstrap or operator-access path.

**No AWS resource was changed during this inspection.** The production VPC route tables and security group remain exactly as documented in section 10. Any S3 endpoint creation or SG rule addition requires a separate reviewed change and explicit authorization.
