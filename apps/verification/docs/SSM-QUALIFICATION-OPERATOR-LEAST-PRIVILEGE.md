# MTS Qualification Operator — Least-Privilege Design (Proposal)

**Status:** proposal only; not deployed  
**Scope:** dedicated non-production MTS host in `eu-north-1`  
**Related qualification items:** MTS-HQ-038, MTS-HQ-039, MTS-HQ-040

## Current finding

The AWS connector principal used during the 2026-12-03 qualification was the assumed role `AccountFullAccessRole`, with the AWS-managed `AdministratorAccess` policy and no permissions boundary. That principal is broader than the MTS qualification scope.

The EC2 instance role is separately constrained to `AmazonSSMManagedInstanceCore` and an inline policy that grants `secretsmanager:GetSecretValue` only on the Smile ID sandbox secret. This does not constrain the human/tool operator role.

No IAM policy, role, trust relationship or SSM document was changed as part of this proposal.

## Required target state

1. Create a dedicated operator role assumed only by explicitly named human operator principals.
2. Attach a narrowly scoped identity policy and a permissions boundary. Do not attach `AdministratorAccess`.
3. Permit Run Command only against the dedicated MTS non-production EC2 instance and a custom SSM document named `MTS-ReadOnly-Qualification-Document`.
4. The custom document must contain a fixed, reviewed, read-only command set with no arbitrary shell command parameter, no user-supplied script parameter and no ability to read `/run/metadusk-mts-secrets/smile-id.json`.
5. Do not grant `ssm:StartSession`, `ssm:ResumeSession`, `ssm:StartAutomationExecution`, `secretsmanager:GetSecretValue`, S3 object access, RDS data access, IAM administration, EC2 creation or CloudFormation deployment to the operator.
6. Keep the EC2 instance role as the only principal that reads the sandbox secret. Keep the secret out of operator command parameters and command output.
7. Use CI/CD for image build and deployment after separate approval. The qualification operator role is not a deployment role.
8. Require the AWS connector to use the new restricted role before further host inspection. Merely attaching a narrow policy to the existing AdministratorAccess role does not reduce its effective permissions.

## Proposed operator identity policy skeleton

The following is a design skeleton, not an apply-ready policy. Replace the account placeholder only after the approved account and operator principals are confirmed. The custom SSM document must be created, reviewed and protected before this policy can be attached.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SendOnlyApprovedQualificationDocument",
      "Effect": "Allow",
      "Action": "ssm:SendCommand",
      "Resource": "arn:aws:ssm:eu-north-1:${AWS_ACCOUNT_ID}:document/MTS-ReadOnly-Qualification-Document"
    },
    {
      "Sid": "SendOnlyToTaggedMTSNonProductionHost",
      "Effect": "Allow",
      "Action": "ssm:SendCommand",
      "Resource": "arn:aws:ec2:eu-north-1:${AWS_ACCOUNT_ID}:instance/i-0ecdbd413082e2c08",
      "Condition": {
        "StringEquals": {
          "ssm:resourceTag/Project": "Metadusk Identity",
          "ssm:resourceTag/Workload": "MTS",
          "ssm:resourceTag/Environment": "non-production"
        }
      }
    },
    {
      "Sid": "ReadQualificationCommandResults",
      "Effect": "Allow",
      "Action": [
        "ssm:GetCommandInvocation",
        "ssm:ListCommands",
        "ssm:ListCommandInvocations",
        "ssm:DescribeInstanceInformation",
        "ssm:GetDocument",
        "ec2:DescribeInstances"
      ],
      "Resource": "*"
    },
    {
      "Sid": "DenyInteractiveSessionsAndSensitiveDataAccess",
      "Effect": "Deny",
      "Action": [
        "ssm:StartSession",
        "ssm:ResumeSession",
        "ssm:StartAutomationExecution",
        "secretsmanager:GetSecretValue",
        "s3:GetObject",
        "rds:*",
        "iam:*",
        "ec2:RunInstances",
        "cloudformation:*"
      ],
      "Resource": "*"
    }
  ]
}
```

This skeleton must be validated with IAM policy simulation and a negative-access test before use. The operator trust policy must name the approved principal ARNs; no wildcard principal or account-wide trust is acceptable. A permissions boundary should preserve the explicit denies even if additional identity policies are attached later.

## Command-output and retention boundary

AWS Systems Manager Run Command history is available for up to 30 days. CloudTrail Event History provides 90 days of management events by default. The operator policy must therefore avoid sending credentials, identity data, document content or provider payloads in command parameters or output. Command output must contain only operational status and sanitized metadata.

No SSM Session Manager interactive-session preference document is currently configured. Do not enable interactive sessions as a workaround. If interactive sessions are later required, they need an approved logging, encryption, retention and access policy first.

## Approval and closure criteria

MTS-HQ-038 and MTS-HQ-040 remain open until:
- named operator principals and role trust are explicitly approved;
- the custom fixed-command SSM document and least-privilege role are reviewed;
- IAM simulation confirms the role can send only the approved document to the tagged MTS host;
- negative tests prove the operator cannot start an interactive session, read Secrets Manager values, access S3 evidence, access RDS data or administer IAM/EC2/CloudFormation;
- the AWS connector is switched away from `AccountFullAccessRole` to the restricted role.

MTS-HQ-039 remains open until the 30-day Run Command history and 90-day CloudTrail Event History boundary is formally accepted and the command-output access/retention policy is approved.

**IAM changes described in this proposal have not been applied.** The fixed SSM command document is deployed as recorded above; no operator role, trust relationship, permissions boundary or IAM policy has been created or attached.


## Read-only IAM policy simulation — 2026-12-03

The proposed policy statements were tested with IAM `SimulateCustomPolicy`; no role or policy was created or attached.

| Test | Simulator result |
|---|---|
| `ssm:SendCommand` on the exact custom document ARN | Allowed |
| `ssm:SendCommand` on the exact MTS EC2 instance with all three expected tags | Allowed |
| `ssm:SendCommand` using `AWS-RunShellScript` | Implicit deny |
| `ssm:SendCommand` to the same instance with `Environment=production` | Implicit deny |
| `ssm:GetCommandInvocation` | Allowed |
| `ssm:StartSession` | Explicit deny |
| `secretsmanager:GetSecretValue` on the Smile ID sandbox secret | Explicit deny |
| `s3:GetObject` | Explicit deny |
| `rds:DescribeDBInstances` | Explicit deny |
| `iam:CreateRole` | Explicit deny |
| `ec2:RunInstances` | Explicit deny |

This validates the core resource/tag allow conditions and sensitive-action denies in the policy skeleton. It does **not** validate a deployed role, trust policy, permissions boundary, organization SCP, actual SSM document content or the effective permissions of the current `AccountFullAccessRole`. MTS-HQ-038 and MTS-HQ-040 remain open until the dedicated role is created under explicit approval, the connector is switched to it, and live negative-access tests pass.


## Fixed SSM document template

A fixed read-only document exists at `apps/verification/deploy/ssm/MTS-ReadOnly-Qualification-Document.json`. It has no parameters and runs only a fixed list of service/container/mount/architecture/credential-file-metadata/package-count inspections. It never reads credential file contents, accepts no arbitrary shell string, makes no network request and performs no package or service mutation. Docker inspection output is parsed from JSON with Python; Go-template braces are intentionally absent because AWS SSM interprets them as document parameters.

A Node test at `apps/verification/src/ssm-qualification-document.test.ts` validates the no-parameter shape, the expected read-only inventory commands, absence of SSM template delimiters and forbidden command fragments. The document is deployed in `eu-north-1` as `MTS-ReadOnly-Qualification-Document`, version 1, status Active, SHA-256 `2e1541de049fc0fcf03c337f93b00cf80c0360d9598a41ecc3a0ad739d5af609`; a read-only AWS `GetDocument` comparison confirmed the deployed content exactly matches the repository source. It has not been executed on the host because the active connector principal remains broad administrator access and no named restricted operator principal is available.


## Human operator identity prerequisite — 2026-12-04

A read-only IAM inventory found 19 roles, zero IAM users, zero IAM groups and no `AWSReservedSSO_*` Identity Center roles. The only account-wide administrator role in the inventory, `AccountFullAccessRole`, trusts an AWS service principal rather than a named human principal. It is attached to `AdministratorAccess` and is not an acceptable human operator trust target.

Therefore a least-privilege operator role cannot yet be safely created with a human trust policy. First establish or identify the intended named AWS IAM Identity Center permission-set role (preferred) or another dedicated operator role ARN. Do not trust the AWS service principal from `AccountFullAccessRole`, do not trust the account root broadly, and do not reuse TradeMate deployment/diagnostic roles for MTS. Once the named principal ARN is available, the proposed trust policy can be restricted to that exact principal and the role can be tested before the AWS connector is switched.


## Exact-document IAM policy re-simulation — 2026-12-04

After deploying `MTS-ReadOnly-Qualification-Document`, the proposed least-privilege identity policy was re-simulated against the exact document ARN and MTS host ARN, including the three required instance-tag context values. All eight expected decisions matched:

| Test | IAM simulator decision |
|---|---|
| SendCommand to exact MTS read-only document | Allowed |
| SendCommand to exact MTS non-production instance with Project/Workload/Environment tags | Allowed |
| SendCommand using AWS-RunShellScript | Implicit deny |
| StartSession | Explicit deny |
| Read Smile ID sandbox secret | Explicit deny |
| Read S3 evidence object | Explicit deny |
| Create IAM role | Explicit deny |
| Launch EC2 instance | Explicit deny |

This is policy-simulation evidence only. It does not prove a deployed role, trust relationship, permissions boundary, SCP interaction, connector switch or live negative-access result. The current connector principal remains `AccountFullAccessRole` with `AdministratorAccess`; the named human operator identity prerequisite is still unresolved. Do not execute the SSM document through that broad principal.
