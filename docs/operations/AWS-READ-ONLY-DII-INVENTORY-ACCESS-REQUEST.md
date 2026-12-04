# AWS read-only access request for DII infrastructure and recovery inventory

**Purpose:** unblock the first-party Metadusk Digital Identity Infrastructure (DII) launch-readiness inventory. This request is read-only. It does not authorize provisioning, configuration changes, secret access, database connections, backup creation, restore, deletion or production deployment.

## Observed access failure

On 2026-12-04, the connected AWS role `AccountFullAccessRole` successfully returned its caller identity but received explicit AWS Organizations SCP denials for EC2 instance discovery, SSM managed-instance/document discovery, CloudWatch alarm inventory, Secrets Manager secret-name inventory, RDS and AWS Backup inventory APIs across enabled regions. The denial identifies SCP `p-9fpjy8ls` in organization `o-0z3mtojjc4`. An identity policy attached to the role cannot override an explicit SCP deny.

The account currently observed by the connection is `661406600284`. The DII database account/region has not yet been authoritatively confirmed. Do not infer it from TradeMate resources or historical deployment notes.

## Requested least-privilege read-only actions

Grant only the following inventory actions, in the confirmed DII account and enabled deployment regions:

### EC2, Systems Manager, CloudWatch and secret metadata (names only)\n- `ec2:DescribeInstances`\n- `ssm:DescribeInstanceInformation`\n- `ssm:ListDocuments`\n- `cloudwatch:DescribeAlarms`\n- `secretsmanager:ListSecrets` (metadata/names only; never secret values)\n\n### Amazon RDS
- `rds:DescribeDBInstances`
- `rds:DescribeDBClusters`
- `rds:DescribeDBSnapshots`
- `rds:DescribeDBClusterSnapshots`

### AWS Backup
- `backup:ListBackupPlans`
- `backup:ListBackupVaults`
- `backup:ListProtectedResources`
- `backup:ListBackupSelections`
- `backup:GetBackupPlan`
- `backup:GetBackupSelection`
- `backup:DescribeBackupVault`
- `backup:ListRecoveryPointsByBackupVault`
- `backup:DescribeRecoveryPoint`

Where an AWS API requires `Resource: "*"`, constrain access through the account/role boundary and `aws:RequestedRegion` to the confirmed DII regions. Do not grant wildcard write permissions, secret-value access or database data-plane access. In particular, do not grant `secretsmanager:GetSecretValue`, `ssm:SendCommand`, `ssm:StartSession`, `kms:Decrypt`, or any database connection permission. Do not grant any of the following: `rds:Create*`, `rds:Modify*`, `rds:Delete*`, `backup:Create*`, `backup:Start*`, `backup:Delete*`, `kms:Decrypt`, `secretsmanager:GetSecretValue`, or database data-plane access.

## Preferred delivery

1. Have the AWS Organizations administrator review SCP `p-9fpjy8ls` and add a narrowly scoped exception for the approved read-only inventory role/session, or provide an organization-approved read-only role session with these exact permissions.
2. Keep the existing sole human operator model. Do not create a new IAM user.
3. Confirm the authoritative DII AWS account, region(s), database identifier and service owner independently of TradeMate.
4. Provide the role/session through the existing approved connection mechanism; do not send access keys or secrets in email, chat or repository files.

## Evidence to collect after access is granted

- DII RDS instance/cluster identifier, engine/version, region, status, encryption/KMS key identifier, subnet/security-group references and backup retention/PITR configuration.
- Automated snapshots and manual snapshots with creation time, status, encryption and retention.
- AWS Backup plans, selections, protected resources, vaults, vault lock, lifecycle, copy destinations and recovery points.
- Mapping from each database to its backup plan and accountable owner.
- A separate isolated non-production restore exercise, authorized independently, with integrity checks and measured recovery time/recovery point age.

## Safety and acceptance

- Read-only inventory only. No infrastructure or policy mutation is requested from this task.
- A denied API means the corresponding resource state is **unknown**, not absent.
- Do not use any TradeMate database, credentials, host or backup as DII infrastructure.
- Do not enable Cloudflare R2 solely to satisfy this inventory; select and approve the backup architecture first.
- Do not perform a production restore or enable destructive account finalization as part of inventory.
