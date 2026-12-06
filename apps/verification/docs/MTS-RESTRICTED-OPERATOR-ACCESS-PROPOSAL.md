# MTS Restricted Operator Access — Proposal (Not Deployed)

**Status: DESIGN ONLY.** This document proposes the minimum non-production operator boundary for the MTS qualification host. It does not create IAM resources, grant access, execute SSM commands, or authorize production use.

**Account/region:** `661406600284` / `eu-north-1`  
**Target:** `i-0ecdbd413082e2c08` (dedicated non-production MTS host)  
**Only permitted command document:** `MTS-ReadOnly-Qualification-Document` (version 1, currently Active)

## Fresh read-only observations — 2026-12-06

- The host is online in Systems Manager; agent `3.3.5828.0`.
- The fixed document `MTS-ReadOnly-Qualification-Document` exists, is Active at version 1, and has no arbitrary parameters. Its commands inspect service/container metadata, mount metadata, credential-file metadata only, log-driver configuration, optional log-forwarder service status and package count. It does not print credential contents or request data.
- The EC2 instance role is EC2-trusted only, with `AmazonSSMManagedInstanceCore` and narrowly scoped sandbox-secret/tunnel-token read policies. This is not the human operator role.
- The human/tool connector still uses `AccountFullAccessRole` with `AdministratorAccess`. Do not use it to execute host commands.
- No customer-created CloudTrail trail was found in this Region. CloudTrail Event History is nevertheless available: a read-only SSM management event was returned by `LookupEvents`. Absence of a trail must not be described as absence of all CloudTrail audit history.
- The host has no security-group ingress rules, but it has an assigned public IPv4 and its subnet has a default route to an Internet Gateway. It is not accurate to describe its VPC path as private-only or fully egress-isolated. The existing SG permits outbound TCP 443 to `0.0.0.0/0` plus Cloudflare Tunnel TCP/UDP 7844 ranges. Reassess public addressing and egress before production.
- The connector's SSM preferences operation was unavailable in this inspection interface; no conclusion about current Session Manager preferences is made from that failed call. The prior evidence record says the preferences were not configured at its last successful inspection.

## Proposed permission policy

Use a dedicated, named, human operator role with:
1. A trust policy that names the exact approved human/identity-provider principal (do not use an account-root wildcard), requires MFA where supported, and limits session duration.
2. This permissions policy as the only attached permission policy.
3. An equivalent permissions boundary, plus an organization SCP that prevents privilege escalation where feasible.
4. No administrator, power-user, IAM, KMS, Secrets Manager, S3, EC2 mutation, CloudFormation, or production account permissions.
5. No interactive Session Manager permissions. Qualification should use the fixed, parameterless read-only command document only.

The policy below is a **template**. Confirm the exact AWS authorization behavior with IAM policy simulation and a controlled negative-access review before attaching it. Do not copy it into AWS without filling the named principal/trust design and validating all actions/resources against current AWS service authorization documentation.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SendOnlyFixedReadOnlyQualificationDocumentToExactHost",
      "Effect": "Allow",
      "Action": "ssm:SendCommand",
      "Resource": [
        "arn:aws:ssm:eu-north-1:661406600284:document/MTS-ReadOnly-Qualification-Document",
        "arn:aws:ec2:eu-north-1:661406600284:instance/i-0ecdbd413082e2c08"
      ]
    },
    {
      "Sid": "ReadCommandExecutionStatusAndOutput",
      "Effect": "Allow",
      "Action": [
        "ssm:GetCommandInvocation",
        "ssm:ListCommandInvocations",
        "ssm:ListCommands"
      ],
      "Resource": "*"
    },
    {
      "Sid": "ReadOnlyManagedNodeAndDocumentMetadata",
      "Effect": "Allow",
      "Action": [
        "ssm:DescribeInstanceInformation",
        "ssm:DescribeInstanceProperties",
        "ssm:DescribeDocument",
        "ssm:ListDocuments",
        "ssm:ListDocumentVersions"
      ],
      "Resource": "*"
    },
    {
      "Sid": "DenyInteractiveSessionsAndAutomation",
      "Effect": "Deny",
      "Action": [
        "ssm:StartSession",
        "ssm:ResumeSession",
        "ssm:TerminateSession",
        "ssm:StartAutomationExecution",
        "ssm:SendAutomationSignal",
        "ssm:StartChangeRequestExecution"
      ],
      "Resource": "*"
    },
    {
      "Sid": "DenyCommandAndDocumentMutation",
      "Effect": "Deny",
      "Action": [
        "ssm:CancelCommand",
        "ssm:UpdateDocument",
        "ssm:UpdateDocumentDefaultVersion",
        "ssm:DeleteDocument",
        "ssm:CreateAssociation",
        "ssm:UpdateAssociation",
        "ssm:DeleteAssociation"
      ],
      "Resource": "*"
    },
    {
      "Sid": "DenyPrivilegeAndInfrastructureMutation",
      "Effect": "Deny",
      "Action": [
        "iam:*",
        "organizations:*",
        "ec2:RunInstances",
        "ec2:TerminateInstances",
        "ec2:ModifyInstanceAttribute",
        "ec2:AuthorizeSecurityGroupIngress",
        "ec2:AuthorizeSecurityGroupEgress",
        "ec2:RevokeSecurityGroupIngress",
        "ec2:RevokeSecurityGroupEgress",
        "cloudformation:*",
        "kms:PutKeyPolicy",
        "secretsmanager:PutSecretValue",
        "secretsmanager:UpdateSecret",
        "secretsmanager:DeleteSecret",
        "s3:PutObject",
        "s3:DeleteObject"
      ],
      "Resource": "*"
    }
  ]
}
```

### Important output-access limitation

The command-result read actions above use `Resource: "*"` because SSM command invocation/output retrieval is not safely scoped to the target instance by this policy template. This can expose command output from other SSM commands in the account to anyone assuming this role. The fixed document itself emits only non-sensitive inventory metadata, but the wildcard result-read permission is still a material residual risk.

**Preferred resolution:** validate whether the account's supported SSM authorization condition keys and command resource scoping can constrain result reads to the intended command/target. If not, do not deploy this role as-is. Use a separate narrowly controlled operator/automation boundary or an approved output-delivery mechanism that does not create a new persistent store for MTS. Never send secrets or identity data as command parameters or stdout.

## Required pre-deployment validation

Run IAM simulation and obtain an independent reviewer sign-off before any role is created:

| Test | Expected result |
|---|---|
| Send fixed document to exact MTS instance | Allow |
| Send any other SSM document | Deny |
| Send fixed document to another instance | Deny |
| Start/Resume/Terminate Session Manager session | Deny |
| Start SSM Automation or create/update association | Deny |
| Read the fixed document metadata | Allow |
| Read command status/output | Allow only if the wildcard output-access risk is accepted and documented |
| Read Secrets Manager values, including Smile ID sandbox secret | Deny |
| Read/write S3 evidence or customer data | Deny |
| Read/modify KMS keys or policies | Deny |
| Create/modify IAM roles or policies | Deny |
| Mutate EC2, security groups, routes, CloudFormation or production resources | Deny |
| Assume role without approved identity/MFA condition | Deny |

The exact target ARN and document ARN must be used in the simulator. Test both allowed and denied paths using the effective permissions boundary and any SCPs; policy simulation alone does not prove the actual trust chain or external organization controls.

## SSM output and retention decision

- Do not enable interactive Session Manager as a workaround.
- Do not create an MTS log bucket, MTS log group, or durable MTS telemetry store. MTS remains stateless/database-free.
- SSM Run Command history/output is an AWS-managed retention/access surface (the project evidence records up to 30 days for Run Command history). Restrict who can retrieve command results, keep the fixed document's output non-sensitive, and record the approved external retention boundary.
- CloudTrail Event History provides a separate management-event audit surface (the project evidence records 90 days by default). A customer-created trail is a distinct control and is currently absent in this Region.
- Do not claim that this proposal configures SSM session logging or retention. It does not.

## Network hardening questions before production

1. Remove the public IPv4 and direct Internet Gateway path if the host can be operated using private SSM endpoints and approved private egress without exceeding the approved cost boundary.
2. If public egress remains necessary for non-production qualification, document exact destinations and enforce an egress proxy/firewall or narrower destination allowlist rather than broad TCP 443 to `0.0.0.0/0`.
3. Recheck Cloudflare Tunnel routing and ensure no production ingress or provider egress is enabled by this host.
4. Keep the parser sidecar's `network_mode: none` and the API's internal-only container network unchanged.

## Acceptance gates

- [ ] Named operator identity and exact trust principal approved.
- [ ] Permissions policy and permissions boundary independently reviewed.
- [ ] IAM simulation proves every allow/deny case above.
- [ ] SSM output-read wildcard risk eliminated or explicitly accepted by the security reviewer.
- [ ] SSM preferences/retention state verified through a supported AWS API/console path.
- [ ] CloudTrail Event History and any customer-created trail requirements documented.
- [ ] Public-IP/Internet-Gateway and outbound-HTTPS design reviewed.
- [ ] Role deployed only after separate explicit authorization; no broad connector principal used for host execution.
- [ ] Negative-access tests run using the actual restricted principal.
- [ ] Only after all above: execute the fixed read-only document against the exact non-production host and capture sanitized evidence.

**This proposal does not close MTS-HQ-038, MTS-HQ-039 or MTS-HQ-040. It does not authorize production deployment, provider activation, country activation, or any host command execution.**


## Verified IAM simulation and AWS authorization result — 2026-12-06

A non-mutating IAM `SimulateCustomPolicy` run was completed against the policy template above. The simulation evaluated the exact target instance ARN, a different EC2 instance ARN, the fixed document ARN, a different SSM document ARN, and wildcard-only SSM read actions.

Observed decisions:
- `ssm:SendCommand` evaluated **allowed** against the exact target instance and the fixed document; it evaluated **implicitDeny** against the different instance and different document. These were separate resource evaluations; they do not replace an end-to-end live authorization test for the request's combined resource set.
- `ssm:GetCommandInvocation`, `ssm:ListCommandInvocations`, and `ssm:ListCommands` evaluated **allowed** under the wildcard statement.
- SSM instance/document metadata reads evaluated **allowed**.
- Session Manager, Automation, command/document mutation, IAM creation, KMS key-policy mutation and S3 write probes evaluated **explicitDeny** where covered by explicit deny statements. Secrets Manager read evaluated **implicitDeny**.
- This was a custom-policy simulation only. It did not simulate the actual role trust policy, an attached permissions boundary, an SCP, or a real assumed principal. It does not prove deployed effective access.

AWS's current Systems Manager Service Authorization Reference lists no resource type or action-specific condition key for `GetCommandInvocation`, `ListCommandInvocations`, or `ListCommands`. The reference explains that actions with no resource type do not support resource-level permissions and require `Resource: "*"`. Therefore the output/status wildcard is not removable by replacing it with the target instance ARN or an SSM document ARN. This confirms the wildcard is a structural AWS authorization limitation, not merely an untested template detail.

References:
- https://docs.aws.amazon.com/service-authorization/latest/reference/list_ssm.html
- https://docs.aws.amazon.com/service-authorization/latest/reference/reference_policies_actions-resources-contextkeys.html

### Revised decision on command-output access

Do **not** deploy the human operator role with wildcard command-output permissions in a shared account. Keep the role proposal blocked until one of these designs is approved:
1. **Account isolation:** place the MTS non-production qualification host and its SSM command history in a dedicated AWS account with no unrelated command output to expose. Then re-run effective-policy and trust-chain review in that account.
2. **Controlled command broker:** a separately reviewed, tightly scoped broker assumes the command-execution responsibility and returns only a sanitized, schema-limited qualification result to the operator. Its role still needs SSM output-read permissions, so its trust, code, invocation path, logging, and output filtering must be independently reviewed. This is a new component and must receive separate cost/architecture approval; do not create it as part of this proposal.

Neither option is implemented or approved by this document. Do not create resources, change IAM, execute SSM commands, or claim this blocker is closed until the design is selected, independently reviewed, and separately authorized.


### Account-isolation check

A fresh read-only EC2 inventory in `eu-north-1` found at least two running instances in this AWS account: the MTS non-production qualification host and `trademate-staging-backend` in a separate VPC. This confirms the account is not dedicated exclusively to MTS. Because the three SSM command-result actions require wildcard resource scope, granting them to a human MTS operator in this account would cross the intended project boundary and could expose unrelated command execution metadata/output. This makes the shared-account wildcard risk unacceptable as the default design. The SSM `ListCommands` inventory request was paginated and only its first page was inspected; no claim is made that the account has no prior SSM commands.


### AWS organization visibility and account-isolation feasibility

The current AWS connector principal is an assumed `AccountFullAccessRole` session in account `661406600284`. A read-only Organizations `ListAccounts` request returned `AccessDeniedException`. Therefore the current evidence does **not** establish whether an existing dedicated MTS account is available, whether this account belongs to an AWS Organization, or whether a new account can be provisioned under the organization's governance. Do not interpret the denied call as proof that no organization or additional accounts exist.

The MTS host is in VPC `vpc-07d8cf9f4f9a6ea1f`, subnet `subnet-00cd6eedd1ae2dcbe`, and has a public IPv4 address assigned. The account also contains the TradeMate staging environment in another VPC. VPC separation does not scope SSM command-output read permissions, so it does not resolve the wildcard exposure.

**Preferred next design:** evaluate a dedicated AWS account for MTS non-production (and later production as a separately governed account/environment), with account-level identity boundaries and isolated SSM command history. Before provisioning, obtain organization-level account inventory and policy from an authorized organization administrator, confirm the account vending/guardrail model, cross-account support requirements, audit/log archive destination, region controls, and estimated recurring cost. No account creation, Organizations changes, or infrastructure provisioning is authorized by this proposal.
